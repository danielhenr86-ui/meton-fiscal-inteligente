// Bloco 4 — calendário fiscal: feriados, dia útil e cálculo de vencimento.
//
// Regras de contagem (verificadas em fontes oficiais em 27/12/2026, ver
// fiscalCatalog.js para a fonte de cada obrigação):
// - "Dia útil" federal é o dia útil BANCÁRIO (Resolução CMN 4.880/2020,
//   art. 6º): segunda a sexta fora de feriado nacional, segunda/terça de
//   Carnaval e Corpus Christi. Quarta-feira de Cinzas conta como útil
//   bancário (bancos abrem às 12h); no calendário municipal de Anápolis ela
//   desloca o ISS (Portaria SEMEC 002/2026: jan/2026 venceu 19/02).
// - Prorrogação varia por obrigação e é parâmetro da regra
//   (condicoes_aplicabilidade.prorrogacao): 'posterga' (DAS: próximo dia
//   útil), 'antecipa' (DCTFWeb/EFD-Reinf/eSocial: dia útil imediatamente
//   anterior) ou 'nenhuma'.
// - Feriados estaduais/municipais só entram quando a regra é estadual (GO)
//   ou municipal (Anápolis), via condicoes_aplicabilidade.calendario.
//
// Datas são tratadas como AAAA-MM-DD locais, sem fuso, para não deslocar o
// vencimento. Nada aqui decide aplicabilidade: quem decide é a regra
// verificada + revisão humana das exceções no motor de obrigações.

const pad = n => String(n).padStart(2, '0');
export const toISO = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const parseISO = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
export const addMonths = (y, m, n) => { const t = (y * 12 + (m - 1)) + n; return { year: Math.floor(t / 12), month: (t % 12) + 1 }; };
export const lastDayOfMonth = (y, m) => new Date(y, m, 0).getDate();

// Páscoa pelo algoritmo de Meeus/Jones/Butcher (calendário gregoriano).
export function easterSunday(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

// Feriados nacionais (Lei 9.093/1995, Lei 10.607/2002, Lei 14.759/2023).
// Sexta-feira Santa é feriado nacional; Carnaval e Corpus Christi são ponto
// facultativo federal e ficam fora de propósito (ver cabeçalho).
export function nationalHolidays(year) {
  const easter = easterSunday(year);
  const fixed = [
    [1, 1, 'Confraternização Universal'], [4, 21, 'Tiradentes'], [5, 1, 'Dia do Trabalhador'],
    [9, 7, 'Independência'], [10, 12, 'Nossa Senhora Aparecida'], [11, 2, 'Finados'],
    [11, 15, 'Proclamação da República'], [11, 20, 'Consciência Negra'], [12, 25, 'Natal'],
  ].map(([m, d, nome]) => ({ date: year + '-' + pad(m) + '-' + pad(d), nome }));
  fixed.push({ date: toISO(addDays(easter, -2)), nome: 'Sexta-feira Santa' });
  return fixed.sort((a, b) => a.date.localeCompare(b.date));
}

// Pontos facultativos federais mais comuns, só para exibição no calendário
// (não afetam dia útil federal). Corpus Christi pode ser feriado municipal.
export function federalOptionalDays(year) {
  const easter = easterSunday(year);
  return [
    { date: toISO(addDays(easter, -48)), nome: 'Carnaval (ponto facultativo federal)' },
    { date: toISO(addDays(easter, -47)), nome: 'Carnaval (ponto facultativo federal)' },
    { date: toISO(addDays(easter, -46)), nome: 'Quarta-feira de Cinzas (ponto facultativo até 14h)' },
    { date: toISO(addDays(easter, 60)), nome: 'Corpus Christi (ponto facultativo federal)' },
  ];
}

// Feriados estaduais de Goiás e municipais de Anápolis usados nas regras
// estadual/municipal. Conferir a cada ano: lei municipal pode mudar a lista.
// Dias não úteis bancários além dos feriados nacionais (CMN 4.880/2020).
export function bankNonBusinessDays(year) {
  const easter = easterSunday(year);
  return [
    { date: toISO(addDays(easter, -48)), nome: 'Carnaval (sem expediente bancário)' },
    { date: toISO(addDays(easter, -47)), nome: 'Carnaval (sem expediente bancário)' },
    { date: toISO(addDays(easter, 60)), nome: 'Corpus Christi (sem expediente bancário)' },
  ];
}
export function goiasHolidays(year) {
  return [{ date: year + '-07-26', nome: 'Fundação da Cidade de Goiás (feriado estadual GO)' }];
}
export function anapolisHolidays(year) {
  const easter = easterSunday(year);
  return [
    { date: year + '-07-26', nome: "Sant'Ana, padroeira de Anápolis (feriado municipal)" },
    { date: year + '-07-31', nome: 'Aniversário de Anápolis (feriado municipal)' },
    { date: toISO(addDays(easter, -46)), nome: 'Quarta-feira de Cinzas (feriado bancário municipal p/ ISS)' },
  ];
}

const holidayCache = new Map();
export function holidaySet(year, calendario = 'nacional') {
  const key = year + '|' + calendario;
  if (!holidayCache.has(key)) {
    let list = nationalHolidays(year).concat(bankNonBusinessDays(year));
    if (calendario === 'GO' || calendario === 'anapolis') list = list.concat(goiasHolidays(year));
    if (calendario === 'anapolis') list = list.concat(anapolisHolidays(year));
    holidayCache.set(key, new Map(list.map(h => [h.date, h.nome])));
  }
  return holidayCache.get(key);
}

export function isBusinessDay(date, calendario = 'nacional') {
  const dow = date.getDay();
  if (dow === 0 || dow === 6) return false;
  return !holidaySet(date.getFullYear(), calendario).has(toISO(date));
}

export function shiftToBusinessDay(date, direction, calendario = 'nacional') {
  // direction: +1 posterga, -1 antecipa, 0 mantém.
  if (!direction) return date;
  let d = date, guard = 0;
  while (!isBusinessDay(d, calendario) && guard++ < 31) d = addDays(d, direction);
  return d;
}

export function nthBusinessDay(year, month, n, calendario = 'nacional') {
  let d = new Date(year, month - 1, 1), count = 0;
  while (d.getMonth() === month - 1) {
    if (isBusinessDay(d, calendario) && ++count === n) return d;
    d = addDays(d, 1);
  }
  return null;
}

export function lastBusinessDay(year, month, calendario = 'nacional') {
  let d = new Date(year, month - 1, lastDayOfMonth(year, month));
  while (!isBusinessDay(d, calendario)) d = addDays(d, -1);
  return d;
}

// Parâmetros de prazo da regra. Hoje vivem em condicoes_aplicabilidade
// (jsonb) para o front funcionar sem migration; a migration preparada do
// Bloco 4 promove para colunas próprias sem mudar a semântica.
export function ruleDeadlineParams(rule) {
  const c = rule?.condicoes_aplicabilidade || {};
  return {
    tipo: c.tipo_prazo_detalhe || rule?.tipo_prazo || 'sem_prazo_cadastrado',
    dia: c.dia_vencimento ?? rule?.dia_vencimento ?? null,
    diaUtil: c.dia_util ?? null,
    mesVencimento: c.mes_vencimento ?? null,
    mesesApos: c.meses_apos_competencia ?? rule?.meses_apos_competencia ?? 1,
    prorrogacao: c.prorrogacao || null, // 'posterga' | 'antecipa' | 'nenhuma'
    calendario: c.calendario || (rule?.municipio ? 'anapolis' : rule?.uf === 'GO' ? 'GO' : 'nacional'),
  };
}

const PRORROGACAO_DIR = { posterga: 1, antecipa: -1, nenhuma: 0 };

// Calcula o vencimento de uma regra para uma competência (AAAA-MM-DD, dia 1
// do mês de encerramento do período). Retorna {date, explicacao} ou null
// quando a regra não tem prazo parametrizado o bastante — nunca chuta.
export function computeDueDate(rule, competencia) {
  const p = ruleDeadlineParams(rule);
  const [cy, cm] = String(competencia).slice(0, 7).split('-').map(Number);
  if (!cy || !cm) return null;
  const dir = PRORROGACAO_DIR[p.prorrogacao] ?? null;
  const fmt = d => d.toLocaleDateString('pt-BR');
  if (p.tipo === 'dia_fixo') {
    if (!p.dia) return null;
    const { year, month } = addMonths(cy, cm, p.mesesApos);
    const day = Math.min(p.dia, lastDayOfMonth(year, month));
    const base = new Date(year, month - 1, day);
    const due = dir === null ? base : shiftToBusinessDay(base, dir, p.calendario);
    return { date: toISO(due), explicacao: 'Dia ' + p.dia + ' do mês ' + (p.mesesApos === 0 ? 'da competência' : '+' + p.mesesApos) + (toISO(due) !== toISO(base) ? ', ajustado de ' + fmt(base) + ' para ' + fmt(due) + ' (' + (dir > 0 ? 'próximo dia útil' : 'dia útil anterior') + ')' : '') };
  }
  if (p.tipo === 'dia_util') {
    if (!p.diaUtil) return null;
    const { year, month } = addMonths(cy, cm, p.mesesApos);
    const due = nthBusinessDay(year, month, p.diaUtil, p.calendario);
    if (!due) return null;
    return { date: toISO(due), explicacao: p.diaUtil + 'º dia útil do mês ' + (p.mesesApos === 0 ? 'da competência' : '+' + p.mesesApos) };
  }
  if (p.tipo === 'ultimo_dia_util') {
    const { year, month } = p.mesVencimento
      ? { year: cy + (p.mesVencimento <= cm && p.mesesApos > 0 ? 1 : 0), month: p.mesVencimento }
      : addMonths(cy, cm, p.mesesApos);
    const due = lastBusinessDay(year, month, p.calendario);
    return { date: toISO(due), explicacao: 'Último dia útil de ' + pad(month) + '/' + year };
  }
  if (p.tipo === 'data_fixa') {
    if (!p.dia || !p.mesVencimento) return null;
    const year = cy + (p.mesesApos > 0 ? Math.ceil((p.mesesApos - (12 - cm)) / 12) || (p.mesVencimento <= cm ? 1 : 0) : 0);
    const base = new Date(year, p.mesVencimento - 1, Math.min(p.dia, lastDayOfMonth(year, p.mesVencimento)));
    const due = dir === null ? base : shiftToBusinessDay(base, dir, p.calendario);
    return { date: toISO(due), explicacao: 'Data fixa ' + pad(p.dia) + '/' + pad(p.mesVencimento) + (toISO(due) !== toISO(base) ? ', ajustada para ' + fmt(due) : '') };
  }
  return null;
}

export function describeDeadline(rule) {
  const p = ruleDeadlineParams(rule);
  const pror = p.prorrogacao === 'posterga' ? ', posterga para o próximo dia útil'
    : p.prorrogacao === 'antecipa' ? ', antecipa para o dia útil anterior'
    : p.prorrogacao === 'nenhuma' ? ', sem prorrogação' : '';
  if (p.tipo === 'dia_fixo' && p.dia) return 'Dia ' + p.dia + ' (mês +' + p.mesesApos + ')' + pror;
  if (p.tipo === 'dia_util' && p.diaUtil) return p.diaUtil + 'º dia útil (mês +' + p.mesesApos + ')';
  if (p.tipo === 'ultimo_dia_util') return 'Último dia útil' + (p.mesVencimento ? ' de ' + pad(p.mesVencimento) : ' (mês +' + p.mesesApos + ')');
  if (p.tipo === 'data_fixa' && p.dia && p.mesVencimento) return 'Data fixa ' + pad(p.dia) + '/' + pad(p.mesVencimento) + pror;
  return 'Prazo sem parametrização';
}

// Faixa de alerta D-5/D-2/D-0 a partir dos dias corridos até o vencimento.
export function alertTier(days) {
  if (days === null || days === undefined) return null;
  if (days < 0) return 'vencida';
  if (days === 0) return 'd0';
  if (days <= 2) return 'd2';
  if (days <= 5) return 'd5';
  return null;
}
export const TIER_LABEL = { vencida: 'Vencida', d0: 'Vence hoje (D-0)', d2: 'Vence em até 2 dias (D-2)', d5: 'Vence em até 5 dias (D-5)' };
