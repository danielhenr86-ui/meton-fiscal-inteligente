import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.119.2";

// Bloco 6 — webhook do gateway (Asaas): baixa automática ao confirmar
// pagamento. PREPARADA, NÃO PUBLICADA nesta etapa. Publicar com
// verify_jwt = false (quem chama é o gateway, sem login) SOMENTE com o
// secret ASAAS_WEBHOOK_TOKEN definido e o mesmo token configurado no
// painel do Asaas (header asaas-access-token). Sem o secret, responde 501
// e nada é baixado.
//
// Idempotente: só baixa cobrança ainda pendente; evento repetido do
// gateway não altera cobrança já paga/cancelada. O casamento é pelo
// gateway_charge_id ou pelo externalReference (id da fee_charge).

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply({ error: "Método não permitido." }, 405);

  const expectedToken = Deno.env.get("ASAAS_WEBHOOK_TOKEN");
  if (!expectedToken) {
    return reply({ error: "Webhook não configurado: falta ASAAS_WEBHOOK_TOKEN." }, 501);
  }
  if (req.headers.get("asaas-access-token") !== expectedToken) {
    return reply({ error: "Token inválido." }, 401);
  }

  const body = await req.json().catch(() => null);
  const event = String(body?.event || "");
  const payment = body?.payment || {};
  if (!["PAYMENT_RECEIVED", "PAYMENT_CONFIRMED"].includes(event)) {
    return reply({ ok: true, ignored: event || "sem evento" });
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  let query = admin.from("fee_charges").select("id, status").eq("status", "pendente");
  if (payment.id) query = query.eq("gateway_charge_id", String(payment.id));
  else if (UUID_RE.test(String(payment.externalReference || ""))) {
    query = query.eq("id", String(payment.externalReference));
  } else {
    return reply({ ok: true, ignored: "sem identificador da cobrança" });
  }
  const { data: charge } = await query.maybeSingle();
  if (!charge) return reply({ ok: true, ignored: "cobrança não pendente ou não encontrada" });

  const forma =
    payment.billingType === "PIX"
      ? "pix"
      : payment.billingType === "BOLETO"
        ? "boleto"
        : payment.billingType === "CREDIT_CARD"
          ? "cartao"
          : "outro";
  const pagoEm = String(payment.paymentDate || payment.confirmedDate || "")
    .slice(0, 10) || new Date().toISOString().slice(0, 10);

  const { error } = await admin
    .from("fee_charges")
    .update({
      status: "pago",
      pago_em: pagoEm,
      valor_pago: Number(payment.value) || null,
      forma_pagamento: forma,
      updated_at: new Date().toISOString(),
    })
    .eq("id", charge.id)
    .eq("status", "pendente");
  if (error) return reply({ error: "Falha ao registrar a baixa." }, 500);
  return reply({ ok: true, charge_id: charge.id });
});
