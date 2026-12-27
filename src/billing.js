// Bloco 6 — honorários de verdade: lógica pura de cobrança.
//
// Geração da competência a partir dos serviços, PIX copia-e-cola (BR Code
// estático com valor e txid, sem gateway), multa/juros de atraso, régua de
// inadimplência e leitura de extrato colado/CSV para baixa semi-automática.
// Nada aqui acessa rede ou banco; a tela (ClientFees) decide e grava.

export const COMPETENCIA_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function competenciaAtual(today) {
  return String(today).slice(0, 7);
}

export function competenciaLabel(competencia) {
  if (!COMPETENCIA_RE.test(competencia || '')) return competencia || '—';
  const [ano, mes] = competencia.split('-').map(Number);
  const nome = new Date(Date.UTC(ano, mes - 1, 1)).toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

// Vencimento dentro da competência: dia configurado no serviço, limitado ao
// último dia do mês (dia 31 em fevereiro vence no dia 28/29, não pula o mês).
export function dueDateFor(competencia, diaVencimento) {
  const [ano, mes] = competencia.split('-').map(Number);
  const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const dia = Math.min(Math.max(Number(diaVencimento) || 10, 1), ultimoDia);
  return `${competencia}-${String(dia).padStart(2, '0')}`;
}

// O serviço gera cobrança nesta competência?
// mensal: todo mês. trimestral: a cada 3 meses a partir do mês de referência
// (mes_referencia 1-12, padrão janeiro). anual: só no mês de referência.
// avulso: nunca automático, é cobrança manual.
export function serviceApplies(service, competencia) {
  const mes = Number(String(competencia).slice(5, 7));
  const referencia = Math.min(Math.max(Number(service?.mes_referencia) || 1, 1), 12);
  switch (service?.periodicidade) {
    case 'mensal':
      return true;
    case 'trimestral':
      return (mes - referencia) % 3 === 0;
    case 'anual':
      return mes === referencia;
    default:
      return false;
  }
}

// Plano de geração da competência: o que seria criado e o que fica de fora,
// com o motivo. Não grava nada; a tela mostra o plano e só grava após o
// clique. Cobrança já existente para o serviço+competência (inclusive
// cancelada) bloqueia a recriação: cancelar é decisão, não acidente.
export function planGeneration({ services = [], charges = [], companies = [], competencia }) {
  const companyById = new Map(companies.map((c) => [c.id, c]));
  const existing = new Set(
    charges
      .filter((c) => c.client_service_id && c.competencia === competencia)
      .map((c) => c.client_service_id),
  );
  const create = [];
  const skipped = [];
  for (const service of services) {
    if (!service.ativo) continue;
    if (!serviceApplies(service, competencia)) continue;
    const company = companyById.get(service.company_id);
    const base = { service, company };
    if (existing.has(service.id)) {
      skipped.push({ ...base, reason: 'Cobrança já gerada para esta competência' });
      continue;
    }
    if (!company) {
      skipped.push({ ...base, reason: 'Empresa não encontrada no cadastro' });
      continue;
    }
    if (company.is_demo) {
      skipped.push({ ...base, reason: 'Empresa de demonstração' });
      continue;
    }
    if (company.status && company.status !== 'ativa') {
      skipped.push({ ...base, reason: `Empresa ${company.status}` });
      continue;
    }
    if (!(Number(service.valor) > 0)) {
      skipped.push({ ...base, reason: 'Serviço sem valor (R$ 0,00) — conferir cadastro' });
      continue;
    }
    create.push({
      ...base,
      payload: {
        company_id: service.company_id,
        client_service_id: service.id,
        competencia,
        descricao: `${service.servico} — ${competenciaLabel(competencia)}`,
        valor: Number(service.valor),
        vencimento: dueDateFor(competencia, service.dia_vencimento),
        status: 'pendente',
        origem: 'geracao_automatica',
      },
    });
  }
  return { create, skipped };
}

// ---------------------------------------------------------------------------
// PIX copia-e-cola (BR Code / EMV QRCPS-MPM, arranjo Pix do Banco Central).
// Payload estático com valor e txid: o cliente paga o valor exato da
// cobrança e o txid identifica a cobrança no extrato. Não precisa de
// gateway nem de credencial; a chave vem da configuração do escritório.
// ---------------------------------------------------------------------------

function emv(id, value) {
  const v = String(value);
  return id + String(v.length).padStart(2, '0') + v;
}

function crc16(payload) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function normalizeText(value, max) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
    .slice(0, max);
}

// txid do BR Code estático: até 25 caracteres alfanuméricos. Derivado do id
// da cobrança para casar com o extrato na baixa.
export function pixTxid(chargeId) {
  const clean = String(chargeId || '').replace(/[^A-Za-z0-9]/g, '');
  return ('METON' + clean).slice(0, 25) || 'METON';
}

export function pixPayload({ chave, nome, cidade, valor, txid }) {
  const key = String(chave || '').trim();
  if (!key) return '';
  const amount = Number(valor);
  const merchantAccount = emv('00', 'br.gov.bcb.pix') + emv('01', key);
  const additionalData = emv('05', normalizeText(txid, 25).replace(/ /g, '') || '***');
  let payload =
    emv('00', '01') +
    emv('26', merchantAccount) +
    emv('52', '0000') +
    emv('53', '986') +
    (amount > 0 ? emv('54', amount.toFixed(2)) : '') +
    emv('58', 'BR') +
    emv('59', normalizeText(nome, 25) || 'METON') +
    emv('60', normalizeText(cidade, 15) || 'ANAPOLIS') +
    emv('62', additionalData) +
    '6304';
  payload += crc16(payload);
  return payload;
}

// ---------------------------------------------------------------------------
// Atraso: multa única + juros de mora pro-rata die, percentuais da
// configuração do escritório (padrão de mercado: multa 2%, juros 1% a.m.).
// Só calcula; quem decide cobrar o acréscimo é o escritório, no contrato.
// ---------------------------------------------------------------------------

export function daysBetween(fromISO, toISO) {
  const a = Date.parse(String(fromISO).slice(0, 10) + 'T12:00:00Z');
  const b = Date.parse(String(toISO).slice(0, 10) + 'T12:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86400000);
}

export function lateAmount(charge, settings, today) {
  const valor = Number(charge?.valor) || 0;
  const diasAtraso = Math.max(0, daysBetween(charge?.vencimento, today));
  const multaPct = Number(settings?.multa_percentual ?? 2);
  const jurosPct = Number(settings?.juros_mensal_percentual ?? 1);
  const multa = diasAtraso > 0 ? (valor * multaPct) / 100 : 0;
  const juros = diasAtraso > 0 ? ((valor * jurosPct) / 100 / 30) * diasAtraso : 0;
  const round = (n) => Math.round(n * 100) / 100;
  return {
    diasAtraso,
    multa: round(multa),
    juros: round(juros),
    total: round(valor + multa + juros),
  };
}

// ---------------------------------------------------------------------------
// Régua de inadimplência: faixa pelo atraso e próxima ação sugerida.
// O envio continua com clique humano (WhatsApp/e-mail) e fica no log;
// a régua organiza quem cobrar, com que tom e quando insistir.
// ---------------------------------------------------------------------------

export function dunningStage(charge, today) {
  if (charge?.status !== 'pendente') return null;
  const dias = daysBetween(today, charge.vencimento); // >0 falta, <0 atrasado
  if (dias > 3) return null;
  if (dias > 0)
    return { faixa: 'a_vencer', rotulo: `Vence em ${dias} dia(s)`, tom: 'lembrete', acao: 'Lembrete preventivo com PIX copia-e-cola' };
  if (dias === 0)
    return { faixa: 'vence_hoje', rotulo: 'Vence hoje', tom: 'lembrete', acao: 'Avisar hoje com PIX copia-e-cola' };
  const atraso = -dias;
  if (atraso <= 5)
    return { faixa: 'atraso_1_5', rotulo: `${atraso} dia(s) em atraso`, tom: 'cordial', acao: 'Cobrança cordial, valor atualizado com multa/juros' };
  if (atraso <= 15)
    return { faixa: 'atraso_6_15', rotulo: `${atraso} dias em atraso`, tom: 'firme', acao: 'Cobrança firme e confirmar previsão de pagamento' };
  if (atraso <= 30)
    return { faixa: 'atraso_16_30', rotulo: `${atraso} dias em atraso`, tom: 'firme', acao: 'Ligar para o cliente e negociar data/ parcelamento' };
  return { faixa: 'atraso_31_mais', rotulo: `${atraso} dias em atraso`, tom: 'negociacao', acao: 'Negociação formal: parcelar, suspender serviços ou encerrar' };
}

// ---------------------------------------------------------------------------
// Baixa semi-automática: lê texto colado do extrato ou CSV do banco
// (data;descrição;valor em qualquer ordem comum) e sugere o casamento com
// cobranças pendentes pelo valor exato (original ou atualizado) e, quando
// aparece, pelo nome da empresa na descrição. Nada é baixado sem revisão:
// a tela lista as sugestões e o usuário confirma as selecionadas.
// ---------------------------------------------------------------------------

function parseMoneyBR(raw) {
  let s = String(raw || '').trim().replace(/[R$\s]/g, '');
  if (!s) return null;
  const negative = s.startsWith('-') || s.endsWith('-');
  s = s.replace(/-/g, '');
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  if (!Number.isFinite(n) || n === 0) return null;
  return negative ? -n : n;
}

function parseDateBR(raw) {
  const s = String(raw || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{2})[/-](\d{2})[/-](\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = /^(\d{2})[/-](\d{2})[/-](\d{2})$/.exec(s);
  if (m) return `20${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

export function parseStatement(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const entries = [];
  for (const line of lines) {
    const parts = line.split(/[;\t]/).map((p) => p.trim());
    let data = null;
    let valor = null;
    const descricaoParts = [];
    for (const part of parts.length > 1 ? parts : line.split(/\s{2,}/)) {
      if (!data && parseDateBR(part)) data = parseDateBR(part);
      else if (valor === null && parseMoneyBR(part) !== null && /\d/.test(part) && !/^\d{6,}$/.test(part.replace(/\D/g, '')))
        valor = parseMoneyBR(part);
      else descricaoParts.push(part);
    }
    // Linha corrida de extrato: "12/01/2027 PIX RECEBIDO FULANO 997,00"
    if (valor === null) {
      const m = /(-?[\d.]+,\d{2})\s*$/.exec(line);
      if (m) valor = parseMoneyBR(m[1]);
      if (!data) data = parseDateBR(line.slice(0, 10));
    }
    if (valor !== null && valor > 0) {
      entries.push({ data, valor, descricao: descricaoParts.join(' ') || line });
    }
  }
  return entries;
}

function nameTokens(name) {
  return normalizeText(name, 60)
    .split(' ')
    .filter((t) => t.length >= 4 && !['LTDA', 'EIRELI', 'COMERCIO', 'SERVICOS', 'EMPRESA'].includes(t));
}

// Sugestões de baixa: para cada lançamento do extrato, cobranças pendentes
// com valor igual (original ou atualizado com multa/juros na data do
// lançamento). Nome da empresa na descrição desempata e sobe a confiança.
export function matchStatement(entries, charges, companies, settings, today) {
  const companyById = new Map(companies.map((c) => [c.id, c]));
  const pending = charges.filter((c) => c.status === 'pendente');
  const used = new Set();
  return entries.map((entry) => {
    const candidates = [];
    for (const charge of pending) {
      if (used.has(charge.id)) continue;
      const atualizado = lateAmount(charge, settings, entry.data || today).total;
      const valorCasa =
        Math.abs(Number(charge.valor) - entry.valor) < 0.005 ||
        Math.abs(atualizado - entry.valor) < 0.005;
      if (!valorCasa) continue;
      const company = companyById.get(charge.company_id);
      const descricaoNorm = normalizeText(entry.descricao, 120);
      const nomeCasa = company
        ? nameTokens(company.razao_social).some((t) => descricaoNorm.includes(t)) ||
          (company.cnpj && entry.descricao.replace(/\D/g, '').includes(String(company.cnpj).replace(/\D/g, '')))
        : false;
      candidates.push({ charge, company, nomeCasa, atualizado });
    }
    candidates.sort((a, b) => Number(b.nomeCasa) - Number(a.nomeCasa));
    const best = candidates[0] || null;
    if (best && (candidates.length === 1 || best.nomeCasa)) used.add(best.charge.id);
    return {
      entry,
      candidates,
      sugestao: best && (candidates.length === 1 || best.nomeCasa) ? best : null,
      confianca: !best ? 'sem_casamento' : best.nomeCasa ? 'alta' : candidates.length === 1 ? 'media' : 'ambigua',
    };
  });
}
