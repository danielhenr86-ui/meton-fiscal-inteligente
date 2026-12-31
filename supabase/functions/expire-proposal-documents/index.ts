import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.119.2";

const BUCKET = "proposal-pdfs";
const BATCH_SIZE = 100;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return json({ error: "Serviço indisponível." }, 500);

  const candidate = req.headers.get("x-retention-secret");
  if (!candidate || candidate.length < 32) {
    return json({ error: "Não autorizado." }, 401);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: authorized, error: authError } = await admin.rpc(
    "verify_pdf_retention_secret",
    { candidate },
  );
  if (authError || authorized !== true) {
    console.warn("expire-proposal-documents: tentativa sem segredo válido");
    return json({ error: "Não autorizado." }, 401);
  }

  const now = new Date().toISOString();
  const { data: rows, error } = await admin
    .from("proposal_documents")
    .select("id,storage_path")
    .lt("expires_at", now)
    .neq("extraction_status", "expired")
    .order("expires_at", { ascending: true })
    .limit(BATCH_SIZE);

  if (error) {
    console.error("expire-proposal-documents: falha ao listar documentos", error.message);
    return json({ error: "Não foi possível consultar documentos vencidos." }, 500);
  }

  let expired = 0;
  let failed = 0;
  for (const row of rows ?? []) {
    const { error: storageError } = await admin.storage.from(BUCKET).remove([row.storage_path]);
    if (storageError) {
      failed++;
      console.error("expire-proposal-documents: falha ao remover arquivo", {
        documentId: row.id,
        message: storageError.message,
      });
      continue;
    }

    const { error: metadataError } = await admin
      .from("proposal_documents")
      .update({ extraction_status: "expired" })
      .eq("id", row.id);
    if (metadataError) {
      failed++;
      console.error("expire-proposal-documents: arquivo removido, metadados não atualizados", {
        documentId: row.id,
        message: metadataError.message,
      });
      continue;
    }
    expired++;
  }

  return json({
    processed: rows?.length ?? 0,
    expired,
    failed,
    hasMore: (rows?.length ?? 0) === BATCH_SIZE,
    executedAt: now,
  });
});
