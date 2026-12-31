import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.119.2";

// Bloco 5 — coleta de documentos pelo link público (/coleta/<token>).
// PREPARADA, NÃO PUBLICADA nesta etapa. Publicar com verify_jwt = false
// (o cliente não tem login) SOMENTE depois de aplicar a migration
// 20261227050000_bloco5_contatos_coleta.sql.
//
// Quem autentica é o token do link: o cliente apresenta o token puro, a
// função calcula o SHA-256 e busca document_requests.token_hash. O token
// puro nunca é gravado nem registrado em log. Todo o acesso é service_role;
// não há policy anon nas tabelas. Arquivo recebido entra em documents como
// pendente de conferência (origem cliente_link), nunca como conferido.

const BUCKET = "documentos";
const MAX_BYTES = 12 * 1024 * 1024;
// Folga para os campos do multipart além do arquivo em si.
const MAX_BODY_BYTES = MAX_BYTES + 1024 * 1024;
const FORMATOS = [
  "pdf",
  "csv",
  "xlsx",
  "xls",
  "ofx",
  "jpg",
  "jpeg",
  "png",
  "txt",
  "docx",
  "xml",
];
// MIME por extensão (nunca o content-type declarado pelo cliente), todos
// dentro da allowlist atual do bucket documentos.
const MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf",
  csv: "text/csv",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  ofx: "application/x-ofx",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  txt: "text/plain",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xml: "application/xml",
};
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info",
  "Access-Control-Max-Age": "86400",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });

const erroGenerico = () =>
  json({ error: "Não foi possível concluir. Tente novamente em instantes." }, 500);

type Admin = ReturnType<typeof createClient>;

interface RequestRow {
  id: string;
  org_id: string;
  company_id: string;
  titulo: string;
  instrucoes: string | null;
  competencia: string | null;
  prazo: string | null;
  status: string;
  expires_at: string | null;
  max_uploads: number;
  uploads_count: number;
  revoked_at: string | null;
  completed_at: string | null;
}

interface ItemRow {
  id: string;
  rotulo: string;
  tipo_esperado: string | null;
  obrigatorio: boolean;
  status: string;
}

const itemPublico = (item: ItemRow) => ({
  id: item.id,
  rotulo: item.rotulo,
  tipo_esperado: item.tipo_esperado,
  obrigatorio: item.obrigatorio,
  status: item.status,
});

async function sha256Hex(texto: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(texto),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Resolve o token para a solicitação ou devolve a resposta de erro pronta.
// Token curto/ausente/desconhecido: 404 genérico, sem dizer o que falhou.
// Link que existiu mas não vale mais: 410 com o motivo em linguagem clara.
async function resolverSolicitacao(
  admin: Admin,
  tokenBruto: unknown,
): Promise<{ request: RequestRow } | { response: Response }> {
  const token = typeof tokenBruto === "string" ? tokenBruto.trim() : "";
  if (token.length < 32 || token.length > 512) {
    return { response: json({ error: "Link inválido ou expirado." }, 404) };
  }

  const tokenHash = await sha256Hex(token);
  const { data, error } = await admin
    .from("document_requests")
    .select(
      "id,org_id,company_id,titulo,instrucoes,competencia,prazo,status," +
        "expires_at,max_uploads,uploads_count,revoked_at,completed_at",
    )
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (error) {
    console.error("coleta-documentos: falha ao buscar solicitação", error.message);
    return { response: erroGenerico() };
  }
  if (!data) {
    return { response: json({ error: "Link inválido ou expirado." }, 404) };
  }

  const request = data as unknown as RequestRow;
  if (request.revoked_at || request.status === "cancelada") {
    return {
      response: json(
        {
          error:
            "Este link foi cancelado pelo escritório. Peça um link novo pelo canal de sempre.",
        },
        410,
      ),
    };
  }
  if (request.status === "recebida") {
    return {
      response: json(
        {
          error:
            "Todos os documentos desta solicitação já foram recebidos. Se precisar enviar algo a mais, peça um link novo ao escritório.",
        },
        410,
      ),
    };
  }
  if (request.expires_at && new Date(request.expires_at).getTime() <= Date.now()) {
    return {
      response: json(
        {
          error:
            "Este link expirou. Peça um link novo ao escritório para enviar os documentos.",
        },
        410,
      ),
    };
  }
  if (request.uploads_count >= request.max_uploads) {
    return {
      response: json(
        {
          error:
            "O limite de arquivos deste link foi atingido. Avise o escritório para liberar um novo envio.",
        },
        429,
      ),
    };
  }
  return { request };
}

async function listarItens(
  admin: Admin,
  requestId: string,
): Promise<ItemRow[] | null> {
  const { data, error } = await admin
    .from("document_request_items")
    .select("id,rotulo,tipo_esperado,obrigatorio,status")
    .eq("request_id", requestId)
    .order("created_at", { ascending: true });
  if (error) {
    console.error("coleta-documentos: falha ao listar itens", error.message);
    return null;
  }
  return (data ?? []) as unknown as ItemRow[];
}

async function responderInfo(admin: Admin, token: unknown): Promise<Response> {
  const resolvido = await resolverSolicitacao(admin, token);
  if ("response" in resolvido) return resolvido.response;
  const { request } = resolvido;

  const { data: empresa, error: empresaError } = await admin
    .from("companies")
    .select("nome_fantasia,razao_social")
    .eq("id", request.company_id)
    .eq("org_id", request.org_id)
    .maybeSingle();
  if (empresaError || !empresa) {
    console.error(
      "coleta-documentos: empresa da solicitação não localizada",
      empresaError?.message ?? "sem linha",
    );
    return erroGenerico();
  }

  const itens = await listarItens(admin, request.id);
  if (!itens) return erroGenerico();

  // Sem org_id/company_id/token_hash: a página só recebe o que o cliente
  // precisa ver para enviar os documentos da própria empresa.
  return json({
    empresa: empresa.nome_fantasia || empresa.razao_social,
    titulo: request.titulo,
    instrucoes: request.instrucoes,
    competencia: request.competencia,
    prazo: request.prazo,
    expires_at: request.expires_at,
    itens: itens.map(itemPublico),
    max_uploads: request.max_uploads,
    uploads_count: request.uploads_count,
    limite_mb: 12,
    formatos: FORMATOS,
  });
}

function extensaoDe(nome: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(nome.trim());
  return match ? match[1].toLowerCase() : "";
}

// Nome seguro para o caminho no Storage: sem acento, sem espaço, sem barra,
// tamanho contido, extensão preservada. O nome original fica em
// documents.nome_original.
function nomeSanitizado(nomeOriginal: string, ext: string): string {
  const semExtensao = nomeOriginal.replace(/\.[^.]*$/, "");
  const base = semExtensao
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 80)
    .replace(/[.-]+$/, "");
  return `${base || "documento"}.${ext}`;
}

// Reserva uma vaga de upload antes de subir o arquivo, com update
// condicional no contador: dois envios simultâneos não estouram o limite
// nem perdem a contagem. Devolve o novo uploads_count ou null se o limite
// foi atingido / a solicitação fechou no meio do caminho.
async function reservarUpload(
  admin: Admin,
  request: RequestRow,
): Promise<number | null> {
  let atual = request.uploads_count;
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const { data, error } = await admin
      .from("document_requests")
      .update({ uploads_count: atual + 1 })
      .eq("id", request.id)
      .eq("uploads_count", atual)
      .lt("uploads_count", request.max_uploads)
      .in("status", ["pendente", "parcial"])
      .is("revoked_at", null)
      .select("uploads_count")
      .maybeSingle();
    if (error) {
      console.error("coleta-documentos: falha ao reservar upload", error.message);
      return null;
    }
    if (data) return (data as { uploads_count: number }).uploads_count;

    const { data: relido, error: relerError } = await admin
      .from("document_requests")
      .select("uploads_count,status,revoked_at")
      .eq("id", request.id)
      .maybeSingle();
    if (relerError || !relido) return null;
    const linha = relido as {
      uploads_count: number;
      status: string;
      revoked_at: string | null;
    };
    if (
      linha.revoked_at ||
      !["pendente", "parcial"].includes(linha.status) ||
      linha.uploads_count >= request.max_uploads
    ) {
      return null;
    }
    atual = linha.uploads_count;
  }
  return null;
}

// Devolve a vaga reservada quando o envio falha depois da reserva.
async function liberarUpload(admin: Admin, requestId: string): Promise<void> {
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const { data, error } = await admin
      .from("document_requests")
      .select("uploads_count")
      .eq("id", requestId)
      .maybeSingle();
    if (error || !data) return;
    const atual = (data as { uploads_count: number }).uploads_count;
    if (atual <= 0) return;
    const { data: atualizado } = await admin
      .from("document_requests")
      .update({ uploads_count: atual - 1 })
      .eq("id", requestId)
      .eq("uploads_count", atual)
      .select("uploads_count")
      .maybeSingle();
    if (atualizado) return;
  }
  console.error("coleta-documentos: vaga de upload não liberada após falha");
}

// Recalcula o status da solicitação a partir dos itens. Recebida só quando
// há item obrigatório e todos estão recebido/dispensado (sem obrigatório,
// o link continua aberto para os opcionais até expirar ou atingir o
// limite). Não sobrescreve cancelada/revogada feita pela equipe no meio
// do envio.
async function recalcularStatus(
  admin: Admin,
  request: RequestRow,
  itens: ItemRow[],
): Promise<string> {
  const obrigatorios = itens.filter((item) => item.obrigatorio);
  const completo = obrigatorios.length > 0 &&
    obrigatorios.every((item) => item.status !== "pendente");
  const algumRecebido = itens.some((item) => item.status === "recebido");
  const novoStatus = completo ? "recebida" : algumRecebido ? "parcial" : "pendente";

  const { data, error } = await admin
    .from("document_requests")
    .update({
      status: novoStatus,
      completed_at: completo
        ? request.completed_at ?? new Date().toISOString()
        : null,
    })
    .eq("id", request.id)
    .in("status", ["pendente", "parcial"])
    .is("revoked_at", null)
    .select("status")
    .maybeSingle();
  if (error) {
    console.error("coleta-documentos: falha ao atualizar status", error.message);
    return novoStatus;
  }
  if (data) return (data as { status: string }).status;

  // A equipe cancelou/revogou durante o envio: devolve o status real.
  const { data: relido } = await admin
    .from("document_requests")
    .select("status")
    .eq("id", request.id)
    .maybeSingle();
  return (relido as { status: string } | null)?.status ?? novoStatus;
}

async function responderUpload(
  admin: Admin,
  form: FormData,
): Promise<Response> {
  const resolvido = await resolverSolicitacao(admin, form.get("token"));
  if ("response" in resolvido) return resolvido.response;
  const { request } = resolvido;

  const itens = await listarItens(admin, request.id);
  if (!itens) return erroGenerico();

  const itemIdBruto = form.get("item_id");
  let item: ItemRow | null = null;
  if (typeof itemIdBruto === "string" && itemIdBruto.trim() !== "") {
    const itemId = itemIdBruto.trim();
    if (!UUID_RE.test(itemId)) {
      return json({ error: "Item inválido. Atualize a página e tente de novo." }, 400);
    }
    item = itens.find((candidato) => candidato.id === itemId) ?? null;
    if (!item) {
      return json(
        { error: "Este item não pertence a esta solicitação. Atualize a página." },
        400,
      );
    }
    if (item.status === "dispensado") {
      return json(
        { error: "Este item foi dispensado pelo escritório e não precisa de envio." },
        409,
      );
    }
    // Item já recebido aceita arquivo complementar (ex.: segunda página);
    // todos ficam vinculados em documents.request_item_id.
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return json({ error: "Selecione um arquivo para enviar." }, 400);
  }
  if (file.size < 1) {
    return json({ error: "O arquivo está vazio. Selecione outro arquivo." }, 400);
  }
  if (file.size > MAX_BYTES) {
    return json(
      { error: "O arquivo passa de 12 MB. Divida ou compacte antes de enviar." },
      413,
    );
  }
  const ext = extensaoDe(file.name);
  const mime = MIME_BY_EXT[ext];
  if (!mime) {
    return json(
      {
        error:
          "Formato não aceito. Envie PDF, CSV, XLSX, XLS, OFX, JPG, PNG, TXT, DOCX ou XML. Nunca envie certificado digital nem senha por aqui.",
      },
      415,
    );
  }

  const uploadsCount = await reservarUpload(admin, request);
  if (uploadsCount === null) {
    return json(
      {
        error:
          "O limite de arquivos deste link foi atingido ou o link foi encerrado. Avise o escritório para liberar um novo envio.",
      },
      429,
    );
  }

  const nomeOriginal = file.name.slice(0, 255);
  const storagePath =
    `${request.org_id}/${request.company_id}/coleta/${request.id}/` +
    `${crypto.randomUUID()}-${nomeSanitizado(file.name, ext)}`;

  const { error: uploadError } = await admin.storage
    .from(BUCKET)
    .upload(storagePath, file, {
      contentType: mime,
      cacheControl: "0",
      upsert: false,
    });
  if (uploadError) {
    console.error("coleta-documentos: falha no upload ao Storage", uploadError.message);
    await liberarUpload(admin, request.id);
    return erroGenerico();
  }

  const { data: documento, error: insertError } = await admin
    .from("documents")
    .insert({
      org_id: request.org_id,
      is_demo: false,
      company_id: request.company_id,
      titulo: item ? item.rotulo : nomeOriginal,
      tipo: item?.tipo_esperado || "outro",
      competencia: request.competencia,
      storage_path: storagePath,
      observacoes:
        "[CONFERÊNCIA PENDENTE] Enviado pelo cliente via link de coleta. " +
        "Confira titular, competência e conteúdo antes de usar.",
      conferencia_status: "pendente",
      conferencia_motivos:
        "Enviado pelo cliente via link de coleta; sem conferência automática de titular, competência ou conteúdo.",
      origem: "cliente_link",
      request_id: request.id,
      request_item_id: item?.id ?? null,
      nome_original: nomeOriginal,
      tamanho_bytes: file.size,
      mime_type: mime,
      enviado_por: null,
    })
    .select("id")
    .single();

  if (insertError || !documento) {
    console.error(
      "coleta-documentos: falha ao registrar documento",
      insertError?.message ?? "sem linha",
    );
    const { error: removeError } = await admin.storage
      .from(BUCKET)
      .remove([storagePath]);
    if (removeError) {
      console.error(
        "coleta-documentos: objeto órfão não removido do Storage",
        removeError.message,
      );
    }
    await liberarUpload(admin, request.id);
    return erroGenerico();
  }

  const documentoId = (documento as { id: string }).id;
  if (item) {
    const { error: itemError } = await admin
      .from("document_request_items")
      .update({
        status: "recebido",
        document_id: documentoId,
        received_at: new Date().toISOString(),
      })
      .eq("id", item.id)
      .eq("request_id", request.id)
      .neq("status", "dispensado");
    if (itemError) {
      // O documento já está arquivado e vinculado à solicitação; não
      // derrubar o envio por isso, mas registrar para a equipe conferir.
      console.error(
        "coleta-documentos: documento salvo, item não atualizado",
        itemError.message,
      );
    } else {
      item.status = "recebido";
    }
  }

  const status = await recalcularStatus(admin, request, itens);
  return json({
    ok: true,
    itens: itens.map(itemPublico),
    status,
    uploads_count: uploadsCount,
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: { ...CORS_HEADERS, "Cache-Control": "no-store" },
    });
  }
  if (req.method !== "POST") {
    return json({ error: "Método não permitido." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    console.error("coleta-documentos: ambiente sem SUPABASE_URL/SERVICE_ROLE_KEY");
    return json({ error: "Serviço indisponível no momento." }, 500);
  }
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const contentType = req.headers.get("content-type") ?? "";
    if (contentType.includes("multipart/form-data")) {
      const contentLength = Number(req.headers.get("content-length") ?? "0");
      if (contentLength > MAX_BODY_BYTES) {
        return json(
          { error: "O arquivo passa de 12 MB. Divida ou compacte antes de enviar." },
          413,
        );
      }
      let form: FormData;
      try {
        form = await req.formData();
      } catch {
        return json({ error: "Envio inválido. Atualize a página e tente de novo." }, 400);
      }
      return await responderUpload(admin, form);
    }

    if (contentType.includes("application/json")) {
      let body: { action?: unknown; token?: unknown };
      try {
        body = await req.json();
      } catch {
        return json({ error: "Requisição inválida." }, 400);
      }
      if (body?.action !== "info") {
        return json({ error: "Ação não suportada." }, 400);
      }
      return await responderInfo(admin, body.token);
    }

    return json({ error: "Formato de requisição não suportado." }, 415);
  } catch (error) {
    // Log sem token, sem nome de arquivo e sem conteúdo: só a mensagem.
    console.error(
      "coleta-documentos: erro interno",
      error instanceof Error ? error.message : "desconhecido",
    );
    return erroGenerico();
  }
});
