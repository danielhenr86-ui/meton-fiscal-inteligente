import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.119.2";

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

// Bloco 1 (auditoria 27/12/2026): o link de convite pousa sempre na origem oficial.
// Antes qualquer Origin HTTPS era aceito e o token ia para essa origem.
// APP_ORIGIN permite trocar por ambiente, mas só origens da allowlist valem.
const ALLOWED_ORIGINS = ["https://meton-fiscal-inteligente.vercel.app"];
const configuredOrigin = Deno.env.get("APP_ORIGIN") || ALLOWED_ORIGINS[0];
const APP_ORIGIN = ALLOWED_ORIGINS.includes(configuredOrigin) ? configuredOrigin : ALLOWED_ORIGINS[0];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Método não permitido." }, 405);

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

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const body = await req.json();
    const orgId = String(body.org_id || "");
    const email = String(body.email || "").trim().toLowerCase();
    const role = String(body.role || "analista");

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orgId)) {
      return reply({ error: "Escritório inválido." }, 400);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: "Informe um e-mail válido." }, 400);
    if (!["analista", "revisor", "admin"].includes(role)) return reply({ error: "Perfil de acesso inválido." }, 400);

    const { data: membership, error: membershipError } = await admin
      .from("memberships").select("id").eq("org_id", orgId)
      .eq("user_id", authData.user.id).eq("approved", true).eq("role", "admin").maybeSingle();
    if (membershipError || !membership) {
      return reply({ error: "Apenas administradores aprovados podem enviar convites." }, 403);
    }

    // Localiza o convidado em auth.users (fonte da verdade), nunca em profiles.email:
    // esse campo é editável pelo dono e sem unique, então um terceiro podia gravar o
    // e-mail do futuro convidado no próprio perfil e capturar o vínculo.
    let existingUser: { id: string; email_confirmed_at?: string | null } | null = null;
    for (let page = 1; page <= 20 && !existingUser; page++) {
      const { data: listed, error: listError } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (listError) return reply({ error: "Não foi possível consultar o cadastro do usuário." }, 500);
      const users = listed?.users || [];
      existingUser = users.find((u) => (u.email || "").trim().toLowerCase() === email) || null;
      if (users.length < 1000) break;
    }

    if (existingUser?.id) {
      const { data: current, error: currentError } = await admin
        .from("memberships").select("role,approved")
        .eq("org_id", orgId).eq("user_id", existingUser.id).maybeSingle();
      if (currentError) return reply({ error: "Não foi possível consultar o vínculo atual." }, 500);

      // Re-convidar quem já é membro aprovado NÃO rebaixa nem desativa ninguém.
      // Mudança de papel é só pela tela de equipe, de forma explícita.
      if (current?.approved) return reply({ ok: true, existing: true, already_member: true });

      if (current) {
        // Pendente: no máximo ajusta o papel pretendido, continua pendente.
        const { error } = await admin.from("memberships")
          .update({ role }).eq("org_id", orgId).eq("user_id", existingUser.id).eq("approved", false);
        if (error) return reply({ error: "Não foi possível solicitar acesso: " + error.message }, 500);
      } else {
        const { error } = await admin.from("memberships").insert(
          { org_id: orgId, user_id: existingUser.id, role, approved: false },
        );
        if (error) return reply({ error: "Não foi possível solicitar acesso: " + error.message }, 500);
      }
      // Convidado que ainda não confirmou o e-mail recebe o convite de novo.
      if (!existingUser.email_confirmed_at) {
        const { error: resendError } = await admin.auth.admin.inviteUserByEmail(email, {
          redirectTo: APP_ORIGIN, data: { invited_to_org: orgId, invited_by: authData.user.id },
        });
        if (resendError) {
          return reply({ ok: true, existing: true, resent: false, warning: "Vínculo pendente registrado, mas o reenvio do convite falhou: " + resendError.message });
        }
        return reply({ ok: true, existing: true, resent: true });
      }
      return reply({ ok: true, existing: true });
    }

    const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: APP_ORIGIN, data: { invited_to_org: orgId, invited_by: authData.user.id },
    });
    if (inviteError || !invited.user) {
      return reply({ error: inviteError?.message || "Falha ao gerar convite." }, 400);
    }

    // ignoreDuplicates: retry ou corrida nunca sobrescreve papel/aprovação existentes.
    const { error: insertError } = await admin.from("memberships").upsert(
      { org_id: orgId, user_id: invited.user.id, role, approved: false },
      { onConflict: "org_id,user_id", ignoreDuplicates: true },
    );
    if (insertError) return reply({ error: "Convite criado, mas não foi possível vincular ao escritório: " + insertError.message }, 500);

    // Sem cleanup de outras organizações: com multi-org liberado, apagar vínculos
    // de outras orgs destruiria acessos legítimos do convidado.
    return reply({ ok: true, existing: false });
  } catch (error) {
    return reply({ error: error instanceof Error ? error.message : "Erro interno ao enviar convite." }, 500);
  }
});
