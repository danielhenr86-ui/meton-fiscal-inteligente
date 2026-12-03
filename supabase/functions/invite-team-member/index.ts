import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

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

// Escape LIKE metacharacters so an email containing % or _ is matched literally.
const escapeLikePattern = (value: string) =>
  value.replace(/[\\%_]/g, (char) => `\\${char}`);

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

    const { data: existingProfile, error: profileError } = await admin
      .from("profiles").select("id").ilike("email", escapeLikePattern(email)).maybeSingle();
    if (profileError) return reply({ error: "Não foi possível consultar o cadastro do usuário." }, 500);

    if (existingProfile?.id) {
      const { error } = await admin.from("memberships").upsert(
        { org_id: orgId, user_id: existingProfile.id, role, approved: false },
        { onConflict: "org_id,user_id" },
      );
      if (error) return reply({ error: "Não foi possível solicitar acesso: " + error.message }, 500);
      return reply({ ok: true, existing: true });
    }

    const origin = req.headers.get("origin");
    const redirectTo = origin && /^https:\/\//i.test(origin)
      ? origin : "https://meton-fiscal-inteligente.vercel.app";
    const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo, data: { invited_to_org: orgId, invited_by: authData.user.id },
    });
    if (inviteError || !invited.user) {
      return reply({ error: inviteError?.message || "Falha ao gerar convite." }, 400);
    }

    const { error: insertError } = await admin.from("memberships").upsert(
      { org_id: orgId, user_id: invited.user.id, role, approved: false },
      { onConflict: "org_id,user_id" },
    );
    if (insertError) return reply({ error: "Convite criado, mas não foi possível vincular ao escritório: " + insertError.message }, 500);

    const { error: cleanupError } = await admin.from("memberships").delete()
      .eq("user_id", invited.user.id).neq("org_id", orgId);
    if (cleanupError) {
      return reply({ error: "Convite enviado, mas não foi possível restringir o vínculo ao escritório escolhido: " + cleanupError.message }, 500);
    }
    return reply({ ok: true, existing: false });
  } catch (error) {
    return reply({ error: error instanceof Error ? error.message : "Erro interno ao enviar convite." }, 500);
  }
});