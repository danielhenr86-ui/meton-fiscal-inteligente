import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.119.2";

// Bloco 6 — emissão de boleto/PIX via gateway (Asaas).
// PREPARADA, NÃO PUBLICADA nesta etapa. Publicar com verify_jwt = true
// SOMENTE depois da migration 20261227060000_bloco6_honorarios.sql e de
// Daniel contratar o gateway e guardar a chave como secret da função
// (ASAAS_API_KEY; ASAAS_API_URL opcional para sandbox). Sem o secret, a
// função responde 501 e nada é emitido nem cobrado. A credencial nunca
// passa pelo front nem fica em tabela.
//
// Fluxo: usuário aprovado com escrita no escritório pede a emissão de uma
// fee_charge pendente; a função cria/localiza o cliente no Asaas pelo
// CNPJ, cria a cobrança (BOLETO ou PIX) com externalReference = id da
// cobrança e grava gateway_charge_id/link_boleto/pix_copia_cola de volta.
// A baixa automática vem pelo billing-webhook; sem webhook, a baixa é a
// semi-automática/manual da tela de Honorários.

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Método não permitido." }, 405);

  const apiKey = Deno.env.get("ASAAS_API_KEY");
  if (!apiKey) {
    return reply(
      { error: "Gateway não configurado: falta o secret ASAAS_API_KEY na função. Nenhuma cobrança foi emitida." },
      501,
    );
  }
  const apiUrl = (Deno.env.get("ASAAS_API_URL") || "https://api.asaas.com/v3").replace(/\/$/, "");

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return reply({ error: "Sessão não identificada." }, 401);
    const token = authorization.slice(7);
    const caller = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false },
    });
    const { data: authData, error: authError } = await caller.auth.getUser(token);
    if (authError || !authData.user) return reply({ error: "Sessão inválida ou expirada." }, 401);

    const body = await req.json().catch(() => ({}));
    const chargeId = String(body.charge_id || "");
    const billingType = String(body.billing_type || "BOLETO").toUpperCase();
    if (!UUID_RE.test(chargeId)) return reply({ error: "Cobrança inválida." }, 400);
    if (!["BOLETO", "PIX"].includes(billingType)) {
      return reply({ error: "Tipo de cobrança inválido (BOLETO ou PIX)." }, 400);
    }

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: charge, error: chargeError } = await admin
      .from("fee_charges")
      .select("id, org_id, company_id, descricao, valor, vencimento, status, gateway_charge_id")
      .eq("id", chargeId)
      .maybeSingle();
    if (chargeError || !charge) return reply({ error: "Cobrança não encontrada." }, 404);
    if (charge.status !== "pendente") return reply({ error: "Só cobrança pendente pode ser emitida." }, 409);
    if (charge.gateway_charge_id) {
      return reply({ error: "Esta cobrança já foi emitida no gateway." }, 409);
    }

    const { data: membership } = await admin
      .from("memberships")
      .select("id, role")
      .eq("org_id", charge.org_id)
      .eq("user_id", authData.user.id)
      .eq("approved", true)
      .maybeSingle();
    if (!membership || !["admin", "analista"].includes(membership.role)) {
      return reply({ error: "Sem permissão de escrita neste escritório." }, 403);
    }

    const { data: settings } = await admin
      .from("billing_settings")
      .select("gateway_provedor, gateway_ativo")
      .eq("org_id", charge.org_id)
      .maybeSingle();
    if (!settings?.gateway_ativo || settings.gateway_provedor !== "asaas") {
      return reply({ error: "Gateway Asaas não está ativo na configuração de cobrança." }, 409);
    }

    const { data: company } = await admin
      .from("companies")
      .select("razao_social, cnpj, email_cadastral")
      .eq("id", charge.company_id)
      .maybeSingle();
    const cpfCnpj = String(company?.cnpj || "").replace(/\D/g, "");
    if (!company || ![11, 14].includes(cpfCnpj.length)) {
      return reply({ error: "Empresa sem CPF/CNPJ válido para o gateway." }, 422);
    }

    const asaas = async (path: string, init: RequestInit = {}) => {
      const res = await fetch(apiUrl + path, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          access_token: apiKey,
          ...(init.headers || {}),
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const message =
          data?.errors?.[0]?.description || `Gateway respondeu ${res.status}.`;
        throw new Error(message);
      }
      return data;
    };

    // Cliente no gateway pelo documento; cria se não existir.
    let customerId = "";
    const found = await asaas(`/customers?cpfCnpj=${cpfCnpj}`);
    if (found?.data?.length) customerId = found.data[0].id;
    if (!customerId) {
      const created = await asaas("/customers", {
        method: "POST",
        body: JSON.stringify({
          name: company.razao_social,
          cpfCnpj,
          email: company.email_cadastral || undefined,
          externalReference: charge.company_id,
        }),
      });
      customerId = created.id;
    }

    const payment = await asaas("/payments", {
      method: "POST",
      body: JSON.stringify({
        customer: customerId,
        billingType,
        value: Number(charge.valor),
        dueDate: charge.vencimento,
        description: charge.descricao,
        externalReference: charge.id,
      }),
    });

    let pixCopiaCola: string | null = null;
    if (billingType === "PIX") {
      const qr = await asaas(`/payments/${payment.id}/pixQrCode`).catch(() => null);
      pixCopiaCola = qr?.payload || null;
    }

    const { error: updateError } = await admin
      .from("fee_charges")
      .update({
        gateway_provedor: "asaas",
        gateway_charge_id: payment.id,
        link_boleto: payment.bankSlipUrl || payment.invoiceUrl || null,
        pix_copia_cola: pixCopiaCola,
        origem: "gateway",
        updated_at: new Date().toISOString(),
      })
      .eq("id", charge.id)
      .eq("status", "pendente");
    if (updateError) {
      return reply(
        {
          error:
            "Cobrança criada no gateway, mas não foi possível gravar o vínculo. " +
            `ID no gateway: ${payment.id}. Avise o administrador antes de emitir de novo.`,
        },
        500,
      );
    }

    return reply({
      ok: true,
      gateway_charge_id: payment.id,
      link_boleto: payment.bankSlipUrl || payment.invoiceUrl || null,
      pix_copia_cola: pixCopiaCola,
    });
  } catch (error) {
    return reply(
      { error: error instanceof Error ? error.message : "Falha ao emitir no gateway." },
      502,
    );
  }
});
