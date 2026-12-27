import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.119.2";
import * as pdfjs from "npm:pdfjs-dist@4.10.38/legacy/build/pdf.mjs";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const BUCKET = "proposal-pdfs";
const MAX_BYTES = 10 * 1024 * 1024;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

function normalizeCnpj(value: string) {
  return String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}
function validCnpj(value: string) {
  const code = normalizeCnpj(value);
  if (!/^[A-Z0-9]{12}\d{2}$/.test(code) || /^([A-Z0-9])\1{13}$/.test(code)) return false;
  const calc = (base: string) => {
    const weights = base.length === 12
      ? [5,4,3,2,9,8,7,6,5,4,3,2]
      : [6,5,4,3,2,9,8,7,6,5,4,3,2];
    const sum = [...base].reduce((total, char, i) => total + (char.charCodeAt(0) - 48) * weights[i], 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(code.slice(0, 12)) === Number(code[12]) && calc(code.slice(0, 13)) === Number(code[13]);
}
function extractCnpjs(text: string) {
  const matches = text.match(/\b[A-Z0-9]{2}[.\s]?[A-Z0-9]{3}[.\s]?[A-Z0-9]{3}[\/\s]?[A-Z0-9]{4}[-\s]?\d{2}\b/gi) || [];
  return [...new Set(matches.map(normalizeCnpj).filter((value) => value.length === 14))];
}
async function readPdf(bytes: Uint8Array) {
  pdfjs.GlobalWorkerOptions.workerSrc = import.meta.resolve("npm:pdfjs-dist@4.10.38/legacy/build/pdf.worker.mjs");
  const task = pdfjs.getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: true, stopAtErrors: true });
  const pdf = await task.promise;
  if (pdf.numPages > 200) throw new Error("PDF_PAGE_LIMIT");
  const pages: string[] = [];
  for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
    const page = await pdf.getPage(pageNo);
    const content = await page.getTextContent();
    pages.push(content.items.map((item: any) => typeof item.str === "string" ? item.str : "").join(" "));
  }
  return { text: pages.join("\n"), pages: pdf.numPages };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  let proposalId: string | null = null;
  let createdProposal = false;
  let storagePath: string | null = null;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!serviceKey || !supabaseUrl || !anonKey) return json({ error: "Configuração do serviço incompleta." }, 500);

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token || token === authHeader) return json({ error: "Autenticação obrigatória." }, 401);

    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authHeader } },
    });
    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Sessão inválida ou expirada." }, 401);
    const userId = authData.user.id;

    const form = await req.formData();
    const file = form.get("file");
    const orgId = String(form.get("org_id") || "");
    const companyId = String(form.get("company_id") || "");
    const pricingTableId = String(form.get("pricing_table_id") || "");
    const requestedProposalId = String(form.get("proposal_id") || "");
    const ocrText = String(form.get("ocr_text") || "");
    if (ocrText.length > 250_000) return json({ error: "O texto OCR excede o limite permitido. Divida o documento." }, 413);
    if (!(file instanceof File)) return json({ error: "Arquivo PDF obrigatório." }, 400);
    if (!orgId || !companyId) return json({ error: "Empresa e organização são obrigatórias." }, 400);

    // Bloco 1: só admin/analista aprovado (can_write) envia PDF de proposta.
    // Antes, revisor somente leitura anexava PDF a proposta existente via service_role.
    const { data: writer, error: writerError } = await admin
      .from("memberships").select("id").eq("org_id", orgId).eq("user_id", userId)
      .eq("approved", true).in("role", ["admin", "analista"]).maybeSingle();
    if (writerError || !writer) return json({ error: "Seu perfil não pode enviar PDF de proposta neste escritório." }, 403);
    if (file.size <= 0 || file.size > MAX_BYTES) return json({ error: "O PDF deve possuir até 10 MB e não pode estar vazio." }, 413);
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return json({ error: "Envie um arquivo PDF." }, 415);

    const bytes = new Uint8Array(await file.arrayBuffer());
    const signature = new TextDecoder().decode(bytes.slice(0, 5));
    if (signature !== "%PDF-") return json({ error: "O arquivo não possui assinatura PDF válida." }, 415);

    const { data: company, error: companyError } = await userClient
      .from("companies").select("id,cnpj").eq("id", companyId).eq("org_id", orgId).single();
    if (companyError || !company) return json({ error: "Empresa não encontrada ou sem acesso." }, 403);

    const parsed = await readPdf(bytes);
    // Bloco 1: ocr_text vem do navegador do cliente e NÃO vale como prova de CNPJ.
    // O campo continua aceito (compatibilidade), mas a conferência usa só o texto
    // extraído pelo servidor. PDF escaneado sem texto selecionável é bloqueado com
    // orientação clara, em vez de passar com texto forjável.
    void ocrText;
    const validationText = parsed.text;
    if (!validationText.trim()) return json({ error: "PDF sem texto selecionável. Envie o PDF original com texto (não escaneado/foto) para conferir o CNPJ. Importação bloqueada." }, 422);
    const cnpjs = extractCnpjs(validationText);
    if (cnpjs.length === 0) return json({ error: "Nenhum CNPJ foi identificado no PDF. Importação bloqueada." }, 422);
    if (cnpjs.length > 1) return json({ error: "O PDF contém mais de um CNPJ. Importação bloqueada.", cnpjs }, 422);
    if (!validCnpj(cnpjs[0])) return json({ error: "O CNPJ identificado no PDF é inválido. Importação bloqueada." }, 422);
    const registered = normalizeCnpj(company.cnpj);
    if (!registered || !validCnpj(registered)) return json({ error: "O CNPJ cadastrado para a empresa está ausente ou inválido." }, 422);
    if (cnpjs[0] !== registered) return json({ error: "CNPJ divergente da empresa selecionada. Importação bloqueada." }, 422);

    if (requestedProposalId) {
      const { data: existing, error: existingError } = await userClient
        .from("proposals").select("id,company_id,status").eq("id", requestedProposalId).eq("org_id", orgId).single();
      if (existingError || !existing || existing.company_id !== companyId || !["draft", "review"].includes(existing.status)) {
        return json({ error: "Rascunho não encontrado, não autorizado ou não editável." }, 403);
      }
      proposalId = existing.id;
    } else {
      if (!pricingTableId) return json({ error: "Tabela de preços obrigatória." }, 400);
      const { data: table, error: tableError } = await userClient
        .from("pricing_tables").select("id").eq("id", pricingTableId).eq("org_id", orgId).eq("status", "active").single();
      if (tableError || !table) return json({ error: "Tabela de preços vigente não encontrada." }, 403);
      const { data: proposal, error: proposalError } = await admin.from("proposals").insert({
        org_id: orgId, company_id: companyId, pricing_table_id: pricingTableId,
        created_by: userId, urgency_applied: false, urgency_fee: 0,
      }).select("*").single();
      if (proposalError || !proposal) throw new Error("PROPOSAL_CREATE_FAILED");
      proposalId = proposal.id;
      createdProposal = true;
    }

    storagePath = orgId + "/" + proposalId + "/" + crypto.randomUUID() + ".pdf";
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const sha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");

    // Persist the retention metadata before uploading. If the request is
    // interrupted after the upload, the retention job still has a durable
    // record to retry deletion. A failed upload is compensated in the catch.
    const { data: document, error: documentError } = await admin.from("proposal_documents").insert({
      org_id: orgId, proposal_id: proposalId, storage_path: storagePath,
      file_sha256: sha256, file_size_bytes: bytes.byteLength, mime_type: "application/pdf",
      extraction_status: "needs_review", expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      uploaded_by: userId,
    }).select("*").single();
    if (documentError || !document) throw new Error("DOCUMENT_METADATA_FAILED");

    const { error: uploadError } = await admin.storage.from(BUCKET).upload(storagePath, bytes, {
      contentType: "application/pdf", upsert: false, cacheControl: "3600",
    });
    if (uploadError) throw new Error("STORAGE_UPLOAD_FAILED");

    const { data: proposalResult, error: proposalReadError } = await admin
      .from("proposals").select("*").eq("id", proposalId).single();
    if (proposalReadError || !proposalResult) throw new Error("PROPOSAL_READ_FAILED");

    return json({
      proposal: proposalResult,
      document,
      validation: { cnpj: cnpjs[0], pages: parsed.pages, textLength: validationText.length, ocr_used: false },
    });
  } catch (error) {
    const cleanupFailures: string[] = [];
    if (storagePath) {
      // Remove the object first. If Storage is temporarily unavailable, keep
      // the metadata row so the scheduled retention job can retry later.
      try {
        await adminCleanupStorage(storagePath);
      } catch {
        cleanupFailures.push("storage_object");
      }
      if (!cleanupFailures.includes("storage_object")) {
        try { await adminCleanupDocument(storagePath); } catch { cleanupFailures.push("document_metadata"); }
      }
    }
    // Never delete a new proposal while its document cleanup is incomplete.
    if (createdProposal && proposalId && cleanupFailures.length === 0) {
      try { await adminCleanupProposal(proposalId); } catch { cleanupFailures.push("proposal"); }
    }
    const message = error instanceof Error ? error.message : "UNKNOWN";
    console.error("validate-and-upload-proposal-pdf failed:", message);
    if (cleanupFailures.length) console.error("validate-and-upload-proposal-pdf cleanup incomplete:", cleanupFailures.join(","));
    if (message === "PDF_PAGE_LIMIT") return json({ error: "O PDF possui mais de 200 páginas. Divida o documento." }, 422);
    return json({ error: "Não foi possível validar e armazenar o PDF. Nenhuma importação foi concluída." }, 500);
  }

  async function adminCleanupDocument(path: string) {
    const client = createClient(supabaseUrl!, serviceKey!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await client.from("proposal_documents").delete().eq("storage_path", path);
    if (error) throw error;
  }
  async function adminCleanupStorage(path: string) {
    const client = createClient(supabaseUrl!, serviceKey!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await client.storage.from(BUCKET).remove([path]);
    if (error) throw error;
  }
  async function adminCleanupProposal(id: string) {
    const client = createClient(supabaseUrl!, serviceKey!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await client.from("proposals").delete().eq("id", id);
    if (error) throw error;
  }
});
