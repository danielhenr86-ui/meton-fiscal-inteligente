// Bloco 9: lógica pura da fila única do dia e do calendário de tarefas.
// Sem React, sem rede e sem relógio implícito nas funções principais:
// a data de referência entra por parâmetro, então tudo é testável em Node
// (scripts/test-bloco9.mjs).
//
// Regra de prazo (não inventar vencimento): tarefa sem prazo_definitivo
// entra marcada com aConfirmar=true. Se a data dela já passou, ela NÃO
// vira "vencida" — cai na faixa semPrazo até o prazo ser homologado.
// Com data de hoje ou nos próximos 7 dias ela aparece na faixa da data,
// sempre com o selo de prazo a confirmar.

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isISODate(value) {
  if (!ISO_RE.test(String(value || ''))) return false;
  const [y, m, d] = String(value).split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function toISODate(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayISO() {
  const now = new Date();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${m}-${d}`;
}

// Desloca uma data ISO em dias corridos (virada de mês/ano e bissexto ok).
export function shiftISODate(isoDate, days) {
  if (!isISODate(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  return toISODate(new Date(Date.UTC(y, m - 1, d + Number(days || 0))));
}

// Diferença em dias de `from` até `to` (positivo quando `to` é futuro).
export function diffDays(from, to) {
  if (!isISODate(from) || !isISODate(to)) return null;
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

export const FAIXAS = [
  { key: 'vencidas', label: 'Vencidas' },
  { key: 'hoje', label: 'Do dia' },
  { key: 'proximos7', label: 'Próximos 7 dias' },
  { key: 'semPrazo', label: 'Sem prazo confirmado' },
];

const FAIXA_ORDER = { vencidas: 0, hoje: 1, proximos7: 2, semPrazo: 3 };
const PRIORIDADE_ORDER = { alta: 0, normal: 1, baixa: 2 };

// Faixa de um vencimento em relação à data de referência.
// Retorna null quando o item está além da janela da fila (mais de 7 dias),
// ou seja, ainda não é assunto do dia.
export function faixaFor(vencimento, isoDate, aConfirmar = false) {
  if (!isISODate(vencimento)) return 'semPrazo';
  const diff = diffDays(isoDate, vencimento);
  if (diff < 0) return aConfirmar ? 'semPrazo' : 'vencidas';
  if (diff === 0) return 'hoje';
  if (diff <= 7) return 'proximos7';
  return null;
}

function competenciaKey(value) {
  const text = String(value || '').slice(0, 7);
  return /^\d{4}-\d{2}$/.test(text) ? text : null;
}

function baseItem(kind, row, page) {
  return {
    id: `${kind}:${row.id}`,
    rawId: row.id,
    kind,
    titulo: '',
    company_id: row.company_id || null,
    competencia: competenciaKey(row.competencia),
    vencimento: null,
    responsavel_id: row.responsavel_id || null,
    prioridade: row.prioridade || 'normal',
    status: row.status || null,
    page,
    aConfirmar: false,
    detalhe: null,
  };
}

// Agrega tarefas abertas, cobranças pendentes, certidões vencidas/a vencer
// e solicitações de coleta abertas numa fila única normalizada.
export function buildDayQueue(data = {}, isoDate = todayISO()) {
  const ref = isISODate(isoDate) ? isoDate : todayISO();
  const items = [];
  const push = (item) => {
    const faixa = faixaFor(item.vencimento, ref, item.aConfirmar);
    if (faixa === null) return; // fora da janela de 7 dias: não é do dia
    items.push({ ...item, faixa });
  };

  for (const task of data.tasks || []) {
    if (['concluida', 'cancelada'].includes(task.status)) continue;
    const item = baseItem('tarefa', task, 'tasks');
    item.titulo = task.titulo || 'Tarefa sem título';
    item.vencimento = isISODate(String(task.vencimento || '').slice(0, 10))
      ? String(task.vencimento).slice(0, 10)
      : null;
    item.aConfirmar = !task.prazo_definitivo;
    push(item);
  }

  for (const fee of data.fee_charges || []) {
    if (fee.status !== 'pendente') continue;
    const item = baseItem('cobranca', fee, 'fees');
    item.titulo = fee.descricao || 'Cobrança de honorários';
    item.vencimento = isISODate(String(fee.vencimento || '').slice(0, 10))
      ? String(fee.vencimento).slice(0, 10)
      : null;
    item.valor = fee.valor === null || fee.valor === undefined ? null : Number(fee.valor);
    push(item);
  }

  for (const cert of data.certidoes || []) {
    const validade = isISODate(String(cert.validade || '').slice(0, 10))
      ? String(cert.validade).slice(0, 10)
      : null;
    // Certidão válida e longe do vencimento não entra na fila do dia;
    // pendente sem validade entra como sem prazo (precisa de emissão).
    if (!validade && cert.situacao !== 'pendente') continue;
    const item = baseItem('certidao', cert, 'certificates');
    item.titulo = cert.tipo || 'Certidão';
    item.status = cert.situacao || null;
    item.vencimento = validade;
    item.detalhe = cert.orgao || null;
    push(item);
  }

  for (const request of data.document_requests || []) {
    if (!['pendente', 'parcial'].includes(request.status)) continue;
    const prazo = isISODate(String(request.prazo || '').slice(0, 10))
      ? String(request.prazo).slice(0, 10)
      : null;
    const expira = isISODate(String(request.expires_at || '').slice(0, 10))
      ? String(request.expires_at).slice(0, 10)
      : null;
    const item = baseItem('coleta', request, 'coleta');
    item.titulo = request.titulo || 'Coleta de documentos';
    // Prazo do cliente manda; sem prazo, vale a expiração do link.
    item.vencimento = prazo || expira;
    item.detalhe = prazo ? null : expira ? 'Expiração do link de coleta' : null;
    push(item);
  }

  items.sort((a, b) =>
    FAIXA_ORDER[a.faixa] - FAIXA_ORDER[b.faixa] ||
    String(a.vencimento || '9999-12-31').localeCompare(String(b.vencimento || '9999-12-31')) ||
    (PRIORIDADE_ORDER[a.prioridade] ?? 1) - (PRIORIDADE_ORDER[b.prioridade] ?? 1) ||
    a.titulo.localeCompare(b.titulo, 'pt-BR'));

  const faixas = { vencidas: [], hoje: [], proximos7: [], semPrazo: [] };
  for (const item of items) faixas[item.faixa].push(item);

  return {
    date: ref,
    items,
    faixas,
    counts: {
      total: items.length,
      vencidas: faixas.vencidas.length,
      hoje: faixas.hoje.length,
      proximos7: faixas.proximos7.length,
      semPrazo: faixas.semPrazo.length,
    },
  };
}

// Filtros da fila: cliente, responsável e competência (AAAA-MM).
export function filterDayQueue(items = [], { company_id = 'all', responsavel_id = 'all', competencia = '' } = {}) {
  return items.filter((item) =>
    (company_id === 'all' || item.company_id === company_id) &&
    (responsavel_id === 'all' || item.responsavel_id === responsavel_id) &&
    (!competencia || item.competencia === competencia));
}

// Calendário mensal de tarefas (semana começando no domingo, como o
// calendário fiscal existente). `mes` é 1-12. Células fora do mês entram
// para fechar as semanas, marcadas com inMonth=false.
export function calendarMonth(ano, mes, tarefas = [], hoje = todayISO()) {
  const year = Number(ano);
  const month = Number(mes);
  const first = new Date(Date.UTC(year, month - 1, 1));
  const startOffset = first.getUTCDay(); // 0 = domingo
  const start = shiftISODate(toISODate(first), -startOffset);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

  const byDate = new Map();
  for (const task of tarefas || []) {
    const date = String(task.vencimento || '').slice(0, 10);
    if (!isISODate(date)) continue;
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date).push(task);
  }

  const cells = [];
  for (let i = 0; i < totalCells; i += 1) {
    const date = shiftISODate(start, i);
    const dayTasks = byDate.get(date) || [];
    const abertas = dayTasks.filter((t) => !['concluida', 'cancelada'].includes(t.status));
    cells.push({
      date,
      day: Number(date.slice(8, 10)),
      inMonth: Number(date.slice(5, 7)) === month && Number(date.slice(0, 4)) === year,
      isToday: date === hoje,
      tarefas: dayTasks,
      counts: {
        total: dayTasks.length,
        abertas: abertas.length,
        concluidas: dayTasks.filter((t) => t.status === 'concluida').length,
        // Vencida de verdade: aberta, data passada e prazo homologado.
        vencidas: abertas.filter((t) => t.prazo_definitivo && diffDays(hoje, date) < 0).length,
        aConfirmar: abertas.filter((t) => !t.prazo_definitivo).length,
      },
    });
  }

  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return { ano: year, mes: month, weeks, cells };
}
