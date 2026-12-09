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
  if (!supabaseUrl || !serviceKey) {
    console.error("purge-expired-proposal-pdfs: configuração incompleta");
    return json({ error: "Serviço indisponível." }, 500);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const now = new Date().toISOString();
  const { data: expired, error: listError } = await admin
    .from("proposal_documents")
    .select("id,storage_path,expires_at")
    .lte("expires_at", now)
    .order("expires_at", { ascending: true })
    .limit(BATCH_SIZE);

  if (listError) {
    console.error("purge-expired-proposal-pdfs: falha ao listar documentos", listError.message);
    return json({ error: "Não foi possível consultar documentos vencidos." }, 500);
  }

  let deleted = 0;
  let failed = 0;
  for (const document of expired ?? []) {
    // Remove the binary first. Keep metadata if Storage refuses the deletion,
    // so the failure remains visible and can be retried by the next run.
    const { error: storageError } = await admin.storage.from(BUCKET).remove([document.storage_path]);
    if (storageError) {
      failed++;
      console.error("purge-expired-proposal-pdfs: falha ao remover objeto", {
        documentId: document.id,
        message: storageError.message,
      });
      continue;
    }

    const { error: metadataError } = await admin
      .from("proposal_documents")
      .delete()
      .eq("id", document.id);
    if (metadataError) {
      failed++;
      console.error("purge-expired-proposal-pdfs: objeto removido, metadados pendentes", {
        documentId: document.id,
        message: metadataError.message,
      });
      continue;
    }
    deleted++;
  }

  return json({
    processed: expired?.length ?? 0,
    deleted,
    failed,
    hasMore: (expired?.length ?? 0) === BATCH_SIZE,
    executedAt: now,
  });
});
