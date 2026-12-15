import { readFile } from "node:fs/promises";
import { basename } from "node:path";

const required = [
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "M1_TEST_EMAIL",
  "M1_TEST_PASSWORD",
  "M1_TEST_PDF",
  "M1_TEST_ORG_ID",
  "M1_TEST_COMPANY_ID",
];
const missing = required.filter((name) => !process.env[name]);
if (missing.length) {
  console.error("Variáveis obrigatórias ausentes:", missing.join(", "));
  process.exit(2);
}

const baseUrl = process.env.SUPABASE_URL.replace(/\/+$/, "");
const expectedHost = "bnegklmctpyihapennsh.supabase.co";
if (new URL(baseUrl).hostname !== expectedHost) {
  console.error("Bloqueado: este teste só pode apontar para o projeto Supabase staging do M1.");
  process.exit(2);
}

const apiKey = process.env.SUPABASE_PUBLISHABLE_KEY;
const endpoint = baseUrl + "/functions/v1/validate-and-upload-proposal-pdf";
let accessToken;

async function readJson(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text.slice(0, 1000) };
  }
}

try {
  const pdf = await readFile(process.env.M1_TEST_PDF);
  if (pdf.length < 5 || pdf.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("O arquivo informado não possui assinatura PDF.");
  }

  const login = await fetch(baseUrl + "/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { apikey: apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      email: process.env.M1_TEST_EMAIL,
      password: process.env.M1_TEST_PASSWORD,
    }),
  });
  const loginBody = await readJson(login);
  if (!login.ok || !loginBody.access_token) {
    throw new Error("Login de teste falhou (HTTP " + login.status + "): " +
      (loginBody.msg || loginBody.message || loginBody.error_description || "verifique usuário, senha e Auth staging."));
  }
  accessToken = loginBody.access_token;

  const unauthenticated = await fetch(endpoint, {
    method: "POST",
    headers: { apikey: apiKey },
    body: new FormData(),
  });
  if (unauthenticated.status !== 401) {
    throw new Error("Teste negativo falhou: chamada sem JWT retornou HTTP " + unauthenticated.status + ", esperado 401.");
  }
  console.log("PASS: Edge Function rejeitou chamada sem JWT (HTTP 401).");

  const form = new FormData();
  form.set("file", new Blob([pdf], { type: "application/pdf" }), basename(process.env.M1_TEST_PDF));
  form.set("org_id", process.env.M1_TEST_ORG_ID);
  form.set("company_id", process.env.M1_TEST_COMPANY_ID);

  if (process.env.M1_TEST_PROPOSAL_ID) {
    form.set("proposal_id", process.env.M1_TEST_PROPOSAL_ID);
  } else if (process.env.M1_TEST_PRICING_TABLE_ID) {
    form.set("pricing_table_id", process.env.M1_TEST_PRICING_TABLE_ID);
  } else {
    throw new Error("Informe M1_TEST_PROPOSAL_ID (rascunho existente) ou M1_TEST_PRICING_TABLE_ID (criar proposta de teste).");
  }

  if (process.env.M1_TEST_OCR_TEXT) {
    form.set("ocr_text", process.env.M1_TEST_OCR_TEXT);
  }

  const uploaded = await fetch(endpoint, {
    method: "POST",
    headers: { apikey: apiKey, Authorization: "Bearer " + accessToken },
    body: form,
  });
  const result = await readJson(uploaded);
  if (!uploaded.ok || !result.proposal?.id || !result.document?.id) {
    throw new Error("Upload autenticado falhou (HTTP " + uploaded.status + "): " +
      (result.error || JSON.stringify(result).slice(0, 1000)));
  }

  console.log("PASS: upload autenticado e validação concluídos.");
  console.log(JSON.stringify({
    http_status: uploaded.status,
    proposal_id: result.proposal.id,
    document_id: result.document.id,
    storage_path: result.document.storage_path,
    file_size_bytes: result.document.file_size_bytes,
    extraction_status: result.document.extraction_status,
    validation: result.validation,
  }, null, 2));
  console.log("Atenção: o documento de teste foi criado no staging e ficará sujeito à retenção de 7 dias.");
} finally {
  if (accessToken) {
    await fetch(baseUrl + "/auth/v1/logout", {
      method: "POST",
      headers: { apikey: apiKey, Authorization: "Bearer " + accessToken },
    }).catch(() => {});
  }
}
