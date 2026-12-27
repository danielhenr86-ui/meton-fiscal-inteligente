// Bloco 9: testes dos fluxos críticos puros (fila do dia, calendário,
// terminologia). Rodam em Node, sem rede e sem banco: `npm test`.
import assert from 'node:assert/strict';
import {
  buildDayQueue, calendarMonth, diffDays, faixaFor, filterDayQueue, shiftISODate,
} from '../src/dayQueue.js';
import { statusLabel, statusNome } from '../src/utils.js';

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

// --- shiftISODate: virada de mês/ano e ano bissexto -------------------------
check('shiftISODate vira o mês', () => {
  assert.equal(shiftISODate('2027-01-31', 1), '2027-02-01');
  assert.equal(shiftISODate('2027-03-01', -1), '2027-02-28');
});
check('shiftISODate vira o ano', () => {
  assert.equal(shiftISODate('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftISODate('2027-01-01', -1), '2026-12-31');
});
check('shiftISODate respeita ano bissexto', () => {
  assert.equal(shiftISODate('2028-02-28', 1), '2028-02-29');
  assert.equal(shiftISODate('2028-02-29', 1), '2028-03-01');
  assert.equal(shiftISODate('data-invalida', 1), null);
});
check('diffDays conta dias corridos', () => {
  assert.equal(diffDays('2027-01-15', '2027-01-15'), 0);
  assert.equal(diffDays('2027-01-15', '2027-01-22'), 7);
  assert.equal(diffDays('2027-01-15', '2027-01-10'), -5);
});

// --- faixaFor ----------------------------------------------------------------
check('faixaFor classifica as quatro faixas e fora da janela', () => {
  const ref = '2027-01-15';
  assert.equal(faixaFor('2027-01-14', ref), 'vencidas');
  assert.equal(faixaFor('2027-01-15', ref), 'hoje');
  assert.equal(faixaFor('2027-01-22', ref), 'proximos7');
  assert.equal(faixaFor('2027-01-23', ref), null);
  assert.equal(faixaFor(null, ref), 'semPrazo');
});
check('prazo a confirmar passado não vira vencida inventada', () => {
  assert.equal(faixaFor('2027-01-10', '2027-01-15', true), 'semPrazo');
  assert.equal(faixaFor('2027-01-15', '2027-01-15', true), 'hoje');
});

// --- buildDayQueue ------------------------------------------------------------
const REF = '2027-01-15';
const data = {
  tasks: [
    { id: 't-vencida', titulo: 'DAS vencida', company_id: 'c1', competencia: '2026-12-01', vencimento: '2027-01-10', prazo_definitivo: true, status: 'pendente', prioridade: 'alta', responsavel_id: 'u1' },
    { id: 't-confirmar', titulo: 'Prazo não homologado', company_id: 'c1', competencia: '2026-12-01', vencimento: '2027-01-05', prazo_definitivo: false, status: 'pendente', prioridade: 'normal', responsavel_id: 'u1' },
    { id: 't-hoje', titulo: 'Entrega de hoje', company_id: 'c2', competencia: '2027-01-01', vencimento: '2027-01-15', prazo_definitivo: true, status: 'em_andamento', prioridade: 'normal', responsavel_id: 'u2' },
    { id: 't-7dias', titulo: 'Daqui a 7 dias', company_id: 'c2', competencia: '2027-01-01', vencimento: '2027-01-22', prazo_definitivo: true, status: 'pendente', prioridade: 'baixa', responsavel_id: null },
    { id: 't-longe', titulo: 'Fora da janela', company_id: 'c2', competencia: '2027-02-01', vencimento: '2027-02-10', prazo_definitivo: true, status: 'pendente', prioridade: 'normal', responsavel_id: null },
    { id: 't-sem-data', titulo: 'Sem vencimento', company_id: null, competencia: null, vencimento: null, prazo_definitivo: false, status: 'pendente', prioridade: 'normal', responsavel_id: null },
    { id: 't-feita', titulo: 'Concluída não entra', company_id: 'c1', competencia: '2026-12-01', vencimento: '2027-01-10', prazo_definitivo: true, status: 'concluida', prioridade: 'alta', responsavel_id: 'u1' },
  ],
  fee_charges: [
    { id: 'f-vencida', descricao: 'Honorários dezembro', company_id: 'c1', competencia: '2026-12-01', vencimento: '2027-01-12', valor: 997, status: 'pendente' },
    { id: 'f-paga', descricao: 'Honorários pagos', company_id: 'c1', competencia: '2026-11-01', vencimento: '2027-01-12', valor: 997, status: 'pago' },
  ],
  certidoes: [
    { id: 'cert-vencida', tipo: 'CND federal', company_id: 'c2', validade: '2027-01-01', situacao: 'negativa', orgao: 'Receita Federal' },
    { id: 'cert-vencendo', tipo: 'CND estadual', company_id: 'c1', validade: '2027-01-20', situacao: 'negativa', orgao: 'SEFAZ' },
    { id: 'cert-longe', tipo: 'CND municipal', company_id: 'c1', validade: '2027-06-01', situacao: 'negativa', orgao: 'Prefeitura' },
    { id: 'cert-pendente', tipo: 'CRF FGTS', company_id: 'c2', validade: null, situacao: 'pendente', orgao: 'Caixa' },
  ],
  document_requests: [
    { id: 'col-hoje', titulo: 'Documentos de janeiro', company_id: 'c2', competencia: '2027-01-01', prazo: '2027-01-15', status: 'parcial' },
    { id: 'col-recebida', titulo: 'Coleta concluída', company_id: 'c2', competencia: '2026-12-01', prazo: '2027-01-10', status: 'recebida' },
    { id: 'col-link', titulo: 'Coleta sem prazo do cliente', company_id: 'c1', competencia: '2027-01-01', prazo: null, expires_at: '2027-01-18T23:59:59Z', status: 'pendente' },
  ],
};

check('fila agrega os quatro tipos nas faixas certas', () => {
  const queue = buildDayQueue(data, REF);
  const ids = (faixa) => queue.faixas[faixa].map((item) => item.id);
  assert.deepEqual(ids('vencidas').sort(), ['certidao:cert-vencida', 'cobranca:f-vencida', 'tarefa:t-vencida']);
  assert.deepEqual(ids('hoje').sort(), ['coleta:col-hoje', 'tarefa:t-hoje']);
  assert.deepEqual(ids('proximos7').sort(), ['certidao:cert-vencendo', 'coleta:col-link', 'tarefa:t-7dias']);
  assert.deepEqual(ids('semPrazo').sort(), ['certidao:cert-pendente', 'tarefa:t-confirmar', 'tarefa:t-sem-data']);
  assert.equal(queue.counts.total, 11);
});
check('fora da janela, concluída, paga e recebida ficam de fora', () => {
  const queue = buildDayQueue(data, REF);
  const all = queue.items.map((item) => item.id);
  for (const excluded of ['tarefa:t-longe', 'tarefa:t-feita', 'cobranca:f-paga', 'certidao:cert-longe', 'coleta:col-recebida']) {
    assert.ok(!all.includes(excluded), `${excluded} não deveria estar na fila`);
  }
});
check('item normalizado carrega página, competência e aConfirmar', () => {
  const queue = buildDayQueue(data, REF);
  const confirmar = queue.items.find((item) => item.id === 'tarefa:t-confirmar');
  assert.equal(confirmar.aConfirmar, true);
  assert.equal(confirmar.faixa, 'semPrazo');
  assert.equal(confirmar.page, 'tasks');
  assert.equal(confirmar.competencia, '2026-12');
  const cobranca = queue.items.find((item) => item.kind === 'cobranca');
  assert.equal(cobranca.page, 'fees');
  assert.equal(cobranca.valor, 997);
  assert.equal(queue.items.find((item) => item.kind === 'certidao').page, 'certificates');
  assert.equal(queue.items.find((item) => item.kind === 'coleta').page, 'coleta');
});
check('navegar de dia desloca a janela da fila', () => {
  const amanha = buildDayQueue(data, shiftISODate(REF, 1));
  // A tarefa de hoje vira vencida (prazo homologado) no dia seguinte.
  assert.ok(amanha.faixas.vencidas.some((item) => item.id === 'tarefa:t-hoje'));
  // A de prazo a confirmar continua sem virar vencida.
  assert.ok(!amanha.faixas.vencidas.some((item) => item.id === 'tarefa:t-confirmar'));
});
check('filtros por cliente, responsável e competência', () => {
  const queue = buildDayQueue(data, REF);
  assert.ok(filterDayQueue(queue.items, { company_id: 'c1' }).every((item) => item.company_id === 'c1'));
  assert.deepEqual(
    filterDayQueue(queue.items, { responsavel_id: 'u2' }).map((item) => item.id),
    ['tarefa:t-hoje'],
  );
  assert.ok(filterDayQueue(queue.items, { competencia: '2026-12' })
    .every((item) => item.competencia === '2026-12'));
  assert.equal(filterDayQueue(queue.items, {}).length, queue.items.length);
});
check('fila vazia com dados vazios ou ausentes', () => {
  assert.equal(buildDayQueue({}, REF).counts.total, 0);
  assert.equal(buildDayQueue(undefined, REF).counts.total, 0);
});

// --- calendarMonth -------------------------------------------------------------
check('calendário de janeiro/2027 começa no domingo anterior', () => {
  const cal = calendarMonth(2027, 1, [], REF);
  assert.equal(cal.cells[0].date, '2026-12-27'); // domingo
  assert.equal(cal.cells[0].inMonth, false);
  assert.equal(cal.cells.filter((cell) => cell.inMonth).length, 31);
  assert.equal(cal.weeks.every((week) => week.length === 7), true);
  assert.equal(cal.cells.find((cell) => cell.date === REF).isToday, true);
});
check('calendário conta tarefas, vencidas e a confirmar por dia', () => {
  const cal = calendarMonth(2027, 1, data.tasks, REF);
  const dia10 = cal.cells.find((cell) => cell.date === '2027-01-10');
  assert.equal(dia10.counts.total, 2); // vencida + concluída
  assert.equal(dia10.counts.vencidas, 1);
  assert.equal(dia10.counts.concluidas, 1);
  const dia5 = cal.cells.find((cell) => cell.date === '2027-01-05');
  assert.equal(dia5.counts.aConfirmar, 1);
  assert.equal(dia5.counts.vencidas, 0); // sem homologação, nunca vencida
});
check('calendário de fevereiro bissexto tem 29 dias no mês', () => {
  const cal = calendarMonth(2028, 2, [], '2028-02-10');
  assert.equal(cal.cells.filter((cell) => cell.inMonth).length, 29);
  const cal2027 = calendarMonth(2027, 2, [], '2027-02-10');
  assert.equal(cal2027.cells.filter((cell) => cell.inMonth).length, 28);
});

// --- terminologia limpa ---------------------------------------------------------
check('statusNome cobre os códigos exibidos nas telas', () => {
  const expected = {
    ativa: 'Ativa', suspensa: 'Suspensa', inativa: 'Inativa', rascunho: 'Rascunho',
    verificada: 'Verificada', positiva: 'Positiva', negativa: 'Negativa',
    positiva_com_efeitos: 'Positiva com efeitos de negativa', vencida: 'Vencida',
    paga: 'Paga', aberta: 'Aberta', aguardando: 'Aguardando', parcial: 'Parcial',
    recebida: 'Recebida', alta: 'Alta', normal: 'Normal', baixa: 'Baixa',
    pendente: 'Pendente', em_andamento: 'Em andamento', concluida: 'Concluída',
  };
  for (const [code, label] of Object.entries(expected)) {
    assert.equal(statusNome[code], label, `statusNome.${code}`);
    assert.equal(statusLabel(code), label, `statusLabel(${code})`);
  }
});
check('statusLabel nunca devolve código cru com sublinhado', () => {
  assert.equal(statusLabel('em_transito'), 'Em transito');
  assert.equal(statusLabel(null), '—');
  assert.equal(statusLabel(''), '—');
});

console.log(`Bloco 9 tests passed (${passed} checks).`);
