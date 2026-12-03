import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});
const clean = (value: string) => value
  .replace(/<script[\s\S]*?<\/script>/gi, " ")
  .replace(/<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;|&#160;/gi, " ")
  .replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
  .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/\s+/g, " ").trim();

function classify(title: string, summary: string) {
  const t = (title + " " + summary).toLowerCase();
  let importancia = "media";
  if (/exclus[aã]o|desenquadramento|prazo.*op[cç][aã]o|op[cç][aã]o.*2027|multa|penalidade|ibs|cbs|pgdas-d|defis|folha de sal[aá]rios|fiscaliza[cç][aã]o|d[eé]bito|regulariza[cç][aã]o/.test(t)) importancia = "alta";
  if (/vencimento.*prorrog|prorrog.*vencimento|prazo.*encerra|[uú]ltimo dia|vence em|termo de exclus[aã]o/.test(t)) importancia = "critica";
  if (/instabilidade|novo visual|aplicativo|app mei|nova funcionalidade/.test(t) && importancia === "media") importancia = "baixa";
  let impacto = "medio";
  if (/ibs|cbs|reforma tribut[aá]ria|pgdas-d|defis|folha de sal[aá]rios|regime de apura[cç][aã]o|op[cç][aã]o.*simples|exclus[aã]o|desenquadramento|multa/.test(t)) impacto = "alto";
  else if (/vencimento|prorrog|parcelamento|d[eé]bito|regulariza[cç][aã]o|dasn|mei/.test(t)) impacto = "medio";
  else if (/instabilidade|novo visual|aplicativo|nova funcionalidade/.test(t)) impacto = "baixo";
  return { importancia, impacto };
}

function parseNews(html: string) {
  const items: Array<{source_id:string;titulo:string;url:string;data_publicacao:string|null;resumo:string;importancia:string;impacto:string}> = [];
  const re = /<a\b[^>]*href=["']([^"']*NoticiaCompleta\.aspx\?id=([^&"'#]+)[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const matches = [...html.matchAll(re)];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const title = clean(m[3] || "");
    if (!title) continue;
    const start = (m.index || 0) + m[0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index || html.length) : html.length;
    const block = clean(html.slice(start, end)).slice(0, 1400);
    const dateMatch = block.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
    const data = dateMatch ? `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}` : null;
    const summary = block.replace(/^\d{2}\/\d{2}\/\d{4}\s*[-–:]?\s*/, "").slice(0, 900);
    const {importancia,impacto} = classify(title, summary);
    const id = m[2];
    items.push({
      source_id:id,
      titulo:title,
      url:new URL(m[1].replace(/&amp;/g,"&"), "https://www8.receita.fazenda.gov.br/SimplesNacional/Noticias/TodasNoticias.aspx").toString(),
      data_publicacao:data,
      resumo:summary || "Publicação oficial do Portal do Simples Nacional. Consulte a notícia original para detalhes.",
      importancia, impacto,
    });
  }
  const unique = new Map(items.map(x => [x.source_id,x]));
  return [...unique.values()];
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", {headers:cors});
  if (req.method !== "POST") return reply({error:"Método não permitido."},405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const auth = req.headers.get("Authorization");
    if (!auth?.startsWith("Bearer ")) return reply({error:"Sessão não identificada."},401);
    const token = auth.slice(7);
    const caller = createClient(url,anon,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false}});
    const {data:userData,error:userError}=await caller.auth.getUser(token);
    if(userError||!userData.user)return reply({error:"Sessão inválida ou expirada."},401);
    const body=await req.json();
    const orgId=String(body.org_id||"");
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orgId))return reply({error:"Escritório inválido."},400);
    const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:membership,error:memberError}=await admin.from("memberships").select("id,role")
      .eq("org_id",orgId).eq("user_id",userData.user.id).eq("approved",true).maybeSingle();
    if(memberError||!membership)return reply({error:"Usuário sem vínculo aprovado neste escritório."},403);
    if(!["admin","analista"].includes(membership.role))return reply({error:"Perfil sem permissão para sincronizar notícias."},403);

    const response=await fetch("https://www8.receita.fazenda.gov.br/SimplesNacional/Noticias/TodasNoticias.aspx",{
      headers:{"User-Agent":"MetOnFiscalInteligente/1.0 (official public news synchronization)","Accept":"text/html"},
      signal:AbortSignal.timeout(20000),
    });
    if(!response.ok)return reply({error:`Portal do Simples Nacional respondeu HTTP ${response.status}.`},502);
    const html=await response.text();
    const items=parseNews(html);
    if(!items.length)return reply({error:"O portal respondeu, mas o formato das notícias não foi reconhecido. Nenhum dado foi gravado."},502);
    const rows=items.map(n=>({
      org_id:orgId,source_id:n.source_id,titulo:n.titulo,orgao:"Receita Federal — Simples Nacional",
      fonte_nome:"Portal do Simples Nacional",url:n.url,data_publicacao:n.data_publicacao,
      resumo:n.resumo,impacto:n.impacto,importancia:n.importancia,status:"em_analise",is_demo:false,
    }));
    const {error:upsertError}=await admin.from("legislative_news").upsert(rows,{onConflict:"org_id,source_id"});
    if(upsertError)return reply({error:"Falha ao gravar notícias: "+upsertError.message},500);
    return reply({ok:true,source:"Portal do Simples Nacional",found:items.length,synced:rows.length,updated:rows.length});
  } catch(error) {
    return reply({error:error instanceof Error?error.message:"Falha inesperada na sincronização."},500);
  }
});
