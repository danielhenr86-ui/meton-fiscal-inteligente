import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.119.2";

// Bloco 7 — aceite simples da proposta pelo link público (/aceite/<token>).
// PREPARADA, NÃO PUBLICADA nesta etapa. Publicar com verify_jwt = false
// (o cliente não tem login) SOMENTE depois de aplicar a migration
// 20261227070000_bloco7_ciclo_comercial.sql.
//
// Quem autentica é o token do link: o cliente apresenta o token puro, a
// função calcula o SHA-256 e busca proposal_acceptance_links.token_hash.
// O token puro nunca é gravado nem registrado em log. Todo o acesso é
// service_role; não há policy anon nas tabelas.
//
// Limite explícito: isto é um aceite simples (quem tinha o link conferiu o
// resumo, informou o nome e confirmou). NÃO é assinatura eletrônica
// qualificada (ICP-Brasil) nem substitui contrato/assinatura formal quando
// o escritório precisar de prova reforçada. O registro guarda nome, data,
// IP e navegador para a trilha do escritório.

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

interface LinkRow {
  id: string;
  org_id: string;
  proposal_id: string;
  contact_id: string | null;
  expires_at: string;
  revoked_at: string | null;
  used_at: string | null;
}

interface ProposalRow {
  id: string;
  org_id: string;
  company_id: string | null;
  kind?: string;
  budget_type?: string | null;
  budget_payload?: Record<string, unknown> | null;
  prospect_name?: string | null;
  prospect_document?: string | null;
  budget_total_inicial?: number | null;
  budget_mensalidade?: number | null;
  status: string;
  subtotal: number;
  urgency_fee: number;
  honorarios_total: number;
  issued_at: string | null;
  expires_on: string;
}

async function sha256Hex(texto: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(texto),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hojeSaoPaulo(): string {
  return new Date().toLocaleDateString("sv-SE", {
    timeZone: "America/Sao_Paulo",
  });
}

// Resolve o token para link + proposta ou devolve a resposta de erro pronta.
// Token curto/ausente/desconhecido: 404 genérico, sem dizer o que falhou.
// Link que existiu mas não vale mais: 410 com o motivo em linguagem clara.
async function resolver(
  admin: Admin,
  tokenBruto: unknown,
): Promise<{ link: LinkRow; proposal: ProposalRow } | { response: Response }> {
  const token = typeof tokenBruto === "string" ? tokenBruto.trim() : "";
  if (token.length < 32 || token.length > 512) {
    return { response: json({ error: "Link inválido ou expirado." }, 404) };
  }
  const tokenHash = await sha256Hex(token);
  const { data: link, error } = await admin
    .from("proposal_acceptance_links")
    .select("id,org_id,proposal_id,contact_id,expires_at,revoked_at,used_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (error) {
    console.error("proposta-aceite: falha ao buscar link", error.message);
    return { response: erroGenerico() };
  }
  if (!link) {
    return { response: json({ error: "Link inválido ou expirado." }, 404) };
  }
  if (link.used_at) {
    return {
      response: json(
        { error: "Este aceite já foi registrado. O escritório já recebeu a confirmação." },
        410,
      ),
    };
  }
  if (link.revoked_at || new Date(link.expires_at).getTime() < Date.now()) {
    return {
      response: json(
        { error: "Este link venceu ou foi revogado. Peça um link novo ao escritório." },
        410,
      ),
    };
  }
  const { data: proposal, error: proposalError } = await admin
    .from("proposals")
    .select(
      "id,org_id,company_id,kind,budget_type,budget_payload,prospect_name,prospect_document,budget_total_inicial,budget_mensalidade,status,subtotal,urgency_fee,honorarios_total,issued_at,expires_on",
    )
    .eq("id", link.proposal_id)
    .eq("org_id", link.org_id)
    .maybeSingle();
  if (proposalError) {
    console.error("proposta-aceite: falha ao buscar proposta", proposalError.message);
    return { response: erroGenerico() };
  }
  if (!proposal || proposal.status !== "issued") {
    return {
      response: json(
        { error: "Esta proposta não está mais aguardando aceite. Fale com o escritório." },
        410,
      ),
    };
  }
  if (proposal.expires_on < hojeSaoPaulo()) {
    return {
      response: json(
        { error: "A validade desta proposta venceu. Peça uma proposta atualizada ao escritório." },
        410,
      ),
    };
  }
  return { link: link as LinkRow, proposal: proposal as ProposalRow };
}

const BUDGET_LABEL: Record<string, string> = {
  abertura: "Abertura de empresa",
  alteracao: "Alteração cadastral / contratual",
  baixa: "Baixa de empresa",
};

async function resumoPublico(admin: Admin, proposal: ProposalRow) {
  if (proposal.kind === "orcamento") {
    const payload = (proposal.budget_payload ?? {}) as {
      costs?: Array<{ label?: string; amount?: unknown }>;
      extras?: Array<{ label?: string; amount?: unknown }>;
      totals?: { custas?: number };
    };
    const num = (v: unknown) =>
      Math.max(0, Number(String(v ?? "").replace(/\./g, "").replace(",", ".")) || 0);
    const custas = Number(payload.totals?.custas ?? 0);
    const itens = [
      {
        declaracao: "Honorários MetOn — " +
          (BUDGET_LABEL[proposal.budget_type ?? ""] ?? "serviço contábil"),
        competencia: null,
        valor: Number(proposal.honorarios_total || 0),
      },
      ...(custas > 0
        ? [{ declaracao: "Custas estimadas de órgãos (fecham na guia)", competencia: null, valor: custas }]
        : []),
      ...(Number(proposal.budget_mensalidade || 0) > 0
        ? [{ declaracao: "Mensalidade contábil", competencia: null, valor: Number(proposal.budget_mensalidade) }]
        : []),
    ];
    return {
      codigo: proposal.id.slice(0, 8).toUpperCase(),
      empresa: proposal.prospect_name ?? "Cliente",
      cnpj: proposal.prospect_document ?? null,
      tipo_orcamento: BUDGET_LABEL[proposal.budget_type ?? ""] ?? null,
      subtotal: Number(proposal.subtotal || 0),
      taxa_urgencia: 0,
      honorarios_total: Number(proposal.honorarios_total || 0),
      custas_estimadas: custas,
      total_inicial: Number(proposal.budget_total_inicial ?? proposal.honorarios_total ?? 0),
      mensalidade: Number(proposal.budget_mensalidade || 0),
      emitida_em: proposal.issued_at,
      valida_ate: proposal.expires_on,
      itens,
    };
  }
  const [{ data: company }, { data: items }] = await Promise.all([
    admin
      .from("companies")
      .select("razao_social,cnpj")
      .eq("id", proposal.company_id)
      .eq("org_id", proposal.org_id)
      .maybeSingle(),
    admin
      .from("proposal_items")
      .select("declaration_name,competence,unit_price")
      .eq("proposal_id", proposal.id)
      .eq("org_id", proposal.org_id)
      .order("competence"),
  ]);
  return {
    codigo: proposal.id.slice(0, 8).toUpperCase(),
    empresa: company?.razao_social ?? "Empresa",
    cnpj: company?.cnpj ?? null,
    subtotal: Number(proposal.subtotal || 0),
    taxa_urgencia: Number(proposal.urgency_fee || 0),
    honorarios_total: Number(proposal.honorarios_total || 0),
    emitida_em: proposal.issued_at,
    valida_ate: proposal.expires_on,
    itens: (items ?? []).map((item: Record<string, unknown>) => ({
      declaracao: item.declaration_name,
      competencia: item.competence,
      valor: Number(item.unit_price || 0),
    })),
  };
}

async function responderInfo(admin: Admin, token: unknown) {
  const resolved = await resolver(admin, token);
  if ("response" in resolved) return resolved.response;
  const resumo = await resumoPublico(admin, resolved.proposal);
  return json({ ...resumo, link_expira_em: resolved.link.expires_at });
}

async function responderAceite(
  admin: Admin,
  req: Request,
  body: { token?: unknown; nome?: unknown; ciencia?: unknown },
) {
  const nome = typeof body.nome === "string" ? body.nome.trim() : "";
  if (nome.length < 3 || nome.length > 160) {
    return json({ error: "Informe seu nome completo para registrar o aceite." }, 400);
  }
  if (body.ciencia !== true) {
    return json(
      { error: "Confirme que você leu o resumo e concorda com o escopo e o valor." },
      400,
    );
  }
  const resolved = await resolver(admin, body.token);
  if ("response" in resolved) return resolved.response;
  const { link, proposal } = resolved;

  const ipBruto = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  const ip = /^[0-9a-fA-F:.]+$/.test(ipBruto) ? ipBruto : null;
  const userAgent = (req.headers.get("user-agent") ?? "").slice(0, 400) || null;
  const agora = new Date().toISOString();

  // Uso único com trava otimista: só quem gravar used_at primeiro aceita.
  // Clique duplo ou link aberto em dois aparelhos não aceita duas vezes.
  const { data: linkUsado, error: linkError } = await admin
    .from("proposal_acceptance_links")
    .update({
      used_at: agora,
      accepted_name: nome,
      accepted_ip: ip,
      accepted_user_agent: userAgent,
    })
    .eq("id", link.id)
    .is("used_at", null)
    .is("revoked_at", null)
    .select("id")
    .maybeSingle();
  if (linkError) {
    console.error("proposta-aceite: falha ao marcar link", linkError.message);
    return erroGenerico();
  }
  if (!linkUsado) {
    return json(
      { error: "Este aceite já foi registrado. O escritório já recebeu a confirmação." },
      410,
    );
  }

  const { data: atualizada, error: proposalError } = await admin
    .from("proposals")
    .update({
      status: "accepted",
      accepted_at: agora,
      accepted_by_name: nome,
      accepted_via: "link",
    })
    .eq("id", proposal.id)
    .eq("org_id", proposal.org_id)
    .eq("status", "issued")
    .select("id")
    .maybeSingle();
  if (proposalError || !atualizada) {
    // A proposta mudou entre a leitura e a gravação (ex.: cancelada pela
    // equipe). O link fica marcado como usado de propósito: nada de tentar
    // de novo com o mesmo link; o escritório resolve pelo canal de sempre.
    console.error(
      "proposta-aceite: proposta não estava mais emitida",
      proposalError?.message ?? "sem linha atualizada",
    );
    return json(
      { error: "Esta proposta não está mais aguardando aceite. Fale com o escritório." },
      410,
    );
  }

  // Trilha do escritório: evento imutável + log de comunicação. Falha aqui
  // não desfaz o aceite já gravado; fica registrada no log da função.
  const { error: eventError } = await admin.from("proposal_events").insert({
    org_id: proposal.org_id,
    proposal_id: proposal.id,
    event_type: "aceite",
    from_status: "issued",
    to_status: "accepted",
    note: "Aceite simples pelo link público",
    metadata: { accepted_by_name: nome, accepted_via: "link", link_id: link.id },
    actor_id: null,
  });
  if (eventError) {
    console.error("proposta-aceite: falha ao gravar evento", eventError.message);
  }
  const { error: logError } = await admin.from("communication_log").insert({
    org_id: proposal.org_id,
    company_id: proposal.company_id,
    contact_id: link.contact_id,
    canal: "link",
    assunto: "Aceite da proposta " + proposal.id.slice(0, 8).toUpperCase(),
    mensagem: "Aceite simples registrado por " + nome + " pelo link público.",
    contexto: "proposta_aceite",
    referencia_id: proposal.id,
    status: "registrado",
    created_by: null,
  });
  if (logError) {
    console.error("proposta-aceite: falha ao gravar log", logError.message);
  }

  const resumo = await resumoPublico(admin, proposal);
  return json({ ok: true, ...resumo, aceita_em: agora, aceita_por: nome });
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
    console.error("proposta-aceite: ambiente sem SUPABASE_URL/SERVICE_ROLE_KEY");
    return json({ error: "Serviço indisponível no momento." }, 500);
  }
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  try {
    const contentType = req.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      return json({ error: "Formato de requisição não suportado." }, 415);
    }
    let body: { action?: unknown; token?: unknown; nome?: unknown; ciencia?: unknown };
    try {
      body = await req.json();
    } catch {
      return json({ error: "Requisição inválida." }, 400);
    }
    if (body?.action === "info") return await responderInfo(admin, body.token);
    if (body?.action === "accept") return await responderAceite(admin, req, body);
    return json({ error: "Ação não suportada." }, 400);
  } catch (error) {
    // Log sem token e sem nome: só a mensagem.
    console.error(
      "proposta-aceite: erro interno",
      error instanceof Error ? error.message : "desconhecido",
    );
    return erroGenerico();
  }
});
