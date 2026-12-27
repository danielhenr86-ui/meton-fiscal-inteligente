// Bloco 8 — painel gerencial mínimo + reforma 2027 por cliente.
// Lógica pura: nada aqui acessa rede ou banco. A tela (ManagementPanel)
// decide, grava o plano da reforma e exporta.
//
// Honestidade dos indicadores:
// - MRR é equivalente mensal dos serviços recorrentes ativos (trimestral/3,
//   anual/12). Serviço avulso não entra: não é receita recorrente.
// - "Esforço" é proxy de tarefas (abertas, vencidas, concluídas recentes e
//   coleta pendente), porque o app não tem apontamento de horas. Não é custo.
// - Exposição à reforma é triagem pelo cadastro (regime, inscrições, CNAE),
//   não parecer tributário. Simulação é ilustrativa, com premissas editáveis.

export const REFORM_CHECKLIST = [
  ['regime_opcao', 'Confirmar regime em 2027 e avaliar opção híbrida do Simples, se aplicável'],
  ['receitas_beneficios', 'Mapear receitas, CNAEs, benefícios e reduções aplicáveis'],
  ['inventario_estoque', 'Inventário de estoque em 31/12/2026 e crédito presumido, se houver estoque'],
  ['creditos_compras', 'Mapear compras e insumos que geram crédito de CBS/IBS'],
  ['precificacao_contratos', 'Revisar precificação, contratos e repasse a clientes'],
  ['documentos_sistema', 'Parametrizar emissor, documentos eletrônicos e cadastro fiscal'],
  ['simulacao_apresentada', 'Simulação de impacto apresentada ao cliente'],
  ['comunicacao_cliente', 'Comunicar cliente: o que muda, prazos e documentos necessários'],
];

export function monthlyEquivalent(service) {
  const valor = Number(service?.valor) || 0;
  if (!service?.ativo || valor <= 0) return 0;
  if (service.periodicidade === 'mensal') return valor;
  if (service.periodicidade === 'trimestral') return valor / 3;
  if (service.periodicidade === 'anual') return valor / 12;
  return 0; // avulso não é recorrência
}

const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const isActiveCompany = (c) => c && !c.is_demo && (!c.status || c.status === 'ativa');
const isOpenTask = (t) => t.status !== 'concluida' && t.status !== 'cancelada';

export function managementSummary({ companies = [], services = [], charges = [], tasks = [], today }) {
  const active = companies.filter(isActiveCompany);
  const activeIds = new Set(active.map((c) => c.id));
  const recurring = services.filter((s) => activeIds.has(s.company_id) && monthlyEquivalent(s) > 0);
  const mrr = round2(recurring.reduce((sum, s) => sum + monthlyEquivalent(s), 0));
  const clientsWithMrr = new Set(recurring.map((s) => s.company_id)).size;
  const pending = charges.filter((c) => c.status === 'pendente' && activeIds.has(c.company_id));
  const overdueCharges = pending.filter((c) => c.vencimento && c.vencimento < today);
  const pendingTotal = round2(pending.reduce((s, c) => s + (Number(c.valor) || 0), 0));
  const overdueTotal = round2(overdueCharges.reduce((s, c) => s + (Number(c.valor) || 0), 0));
  const openTasks = tasks.filter((t) => isOpenTask(t) && activeIds.has(t.company_id));
  const overdueTasks = openTasks.filter((t) => t.vencimento && t.vencimento < today);
  // Entrega no prazo só onde dá para provar: concluída com data de revisão e
  // vencimento. Sem os dois, fica fora do denominador, não vira atraso inventado.
  const measurable = tasks.filter((t) => t.status === 'concluida' && t.vencimento && t.revisado_em
    && activeIds.has(t.company_id));
  const onTime = measurable.filter((t) => String(t.revisado_em).slice(0, 10) <= t.vencimento).length;
  return {
    activeClients: active.length,
    mrr,
    clientsWithMrr,
    ticketMedio: clientsWithMrr ? round2(mrr / clientsWithMrr) : 0,
    clientsSemRecorrencia: active.length - clientsWithMrr,
    pendingTotal,
    pendingCount: pending.length,
    overdueTotal,
    overdueCount: overdueCharges.length,
    inadimplenciaPct: pendingTotal > 0 ? round2((overdueTotal / pendingTotal) * 100) : 0,
    openTasks: openTasks.length,
    overdueTasks: overdueTasks.length,
    onTimePct: measurable.length ? round2((onTime / measurable.length) * 100) : null,
    onTimeBase: measurable.length,
    onTime,
  };
}

// Receita recebida por mês (pago_em). Cobrança paga sem data de baixa não
// entra em mês nenhum: é contada à parte para não fingir série histórica.
export function receivedByMonth(charges = [], competencia, months = 6) {
  const [ano, mes] = String(competencia).split('-').map(Number);
  const buckets = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(ano, mes - 1 - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    buckets.push({ competencia: key, total: 0, count: 0 });
  }
  const byKey = new Map(buckets.map((b) => [b.competencia, b]));
  let semData = 0;
  let semDataTotal = 0;
  for (const charge of charges) {
    if (charge.status !== 'pago') continue;
    const valor = Number(charge.valor_pago ?? charge.valor) || 0;
    const key = charge.pago_em ? String(charge.pago_em).slice(0, 7) : null;
    if (!key) { semData += 1; semDataTotal += valor; continue; }
    const bucket = byKey.get(key);
    if (bucket) { bucket.total = round2(bucket.total + valor); bucket.count += 1; }
  }
  return { buckets, semData, semDataTotal: round2(semDataTotal) };
}

export function feeVsEffort({ companies = [], services = [], charges = [], tasks = [], requests = [], today }) {
  const since90 = (() => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 90);
    return d.toISOString().slice(0, 10);
  })();
  return companies.filter(isActiveCompany).map((company) => {
    const mrr = round2(services
      .filter((s) => s.company_id === company.id)
      .reduce((sum, s) => sum + monthlyEquivalent(s), 0));
    const companyTasks = tasks.filter((t) => t.company_id === company.id);
    const open = companyTasks.filter(isOpenTask).length;
    const overdue = companyTasks.filter((t) => isOpenTask(t) && t.vencimento && t.vencimento < today).length;
    const done90 = companyTasks.filter((t) => t.status === 'concluida' && t.revisado_em
      && String(t.revisado_em).slice(0, 10) >= since90).length;
    const coletaAberta = requests.filter((r) => r.company_id === company.id
      && ['aberta', 'parcial'].includes(r.status)).length;
    const overdueValue = round2(charges
      .filter((c) => c.company_id === company.id && c.status === 'pendente'
        && c.vencimento && c.vencimento < today)
      .reduce((s, c) => s + (Number(c.valor) || 0), 0));
    // Proxy transparente: vencida pesa o dobro, coleta aberta soma.
    const esforco = open + overdue + coletaAberta;
    const feePerEffort = esforco > 0 ? round2(mrr / esforco) : null;
    let flag = 'ok';
    if (mrr === 0 && esforco > 0) flag = 'sem_honorario';
    else if (overdue >= 3 || (esforco >= 8 && feePerEffort !== null && feePerEffort < 150)) flag = 'atencao';
    else if (esforco >= 5) flag = 'acompanhar';
    return {
      company, mrr, open, overdue, done90, coletaAberta, overdueValue, esforco, feePerEffort, flag,
    };
  }).sort((a, b) => (b.esforco - a.esforco) || (a.mrr - b.mrr));
}

export function overdueByOwner({ tasks = [], profiles = [], today }) {
  const nameById = new Map(profiles.map((p) => [p.id, p.nome || p.email || 'Colaborador']));
  const groups = new Map();
  for (const task of tasks) {
    if (!isOpenTask(task)) continue;
    const key = task.responsavel_id || 'sem_responsavel';
    const group = groups.get(key) || {
      responsavelId: task.responsavel_id || null,
      nome: task.responsavel_id ? (nameById.get(task.responsavel_id) || 'Colaborador') : 'Não atribuído',
      open: 0, overdue: 0,
    };
    group.open += 1;
    if (task.vencimento && task.vencimento < today) group.overdue += 1;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.overdue - a.overdue || b.open - a.open);
}

// --- Reforma 2027 -----------------------------------------------------------

// Triagem de exposição pelo cadastro. CNAE de comércio (45-47) sugere estoque;
// IE sugere ICMS e IM sugere ISS no desenho atual, ambos migrando para
// CBS/IBS. LP/LR já apuram PIS/Cofins fora do DAS: exposição direta maior.
export function reformExposure(company) {
  const reasons = [];
  let score = 0;
  const regime = company?.regime || '';
  if (regime === 'LR' || regime === 'LP') { score += 3; reasons.push(regime === 'LR' ? 'Lucro Real' : 'Lucro Presumido'); }
  else if (regime === 'SN') { score += 2; reasons.push('Simples Nacional: avaliar opção híbrida'); }
  else if (regime === 'MEI') { score += 1; reasons.push('MEI/SIMEI'); }
  else reasons.push('Regime não informado no cadastro');
  if (company?.inscricao_estadual) { score += 2; reasons.push('Inscrição estadual (ICMS)'); }
  if (company?.inscricao_municipal) { score += 1; reasons.push('Inscrição municipal (ISS)'); }
  const cnae = String(company?.cnae_principal || '').replace(/\D/g, '');
  const divisao = Number(cnae.slice(0, 2));
  const comercio = divisao >= 45 && divisao <= 47;
  if (comercio) { score += 2; reasons.push('CNAE de comércio: provável estoque'); }
  if (!cnae) reasons.push('CNAE principal não cadastrado');
  const nivel = score >= 6 ? 'alta' : score >= 4 ? 'media' : 'baixa';
  return { score, nivel, reasons, comercioProvavel: comercio };
}

export function checklistProgress(plan) {
  const done = plan?.checklist || {};
  const total = REFORM_CHECKLIST.length;
  const completed = REFORM_CHECKLIST.filter(([key]) => done[key]).length;
  return { completed, total, pct: total ? Math.round((completed / total) * 100) : 0 };
}

// Simulação ilustrativa CBS/IBS: carga bruta sobre a receita menos crédito
// das compras creditáveis, com a mesma alíquota de cenário dos dois lados.
// Não é apuração: reduções, regimes específicos e transição ficam fora.
export function reformSimulation({ receitaMensal, comprasCreditaveisPct, aliquotaCenarioPct, cargaAtualPct }) {
  const receita = Math.max(0, Number(receitaMensal) || 0);
  const comprasPct = Math.min(100, Math.max(0, Number(comprasCreditaveisPct) || 0));
  const aliquota = Math.max(0, Number(aliquotaCenarioPct) || 0) / 100;
  const cargaAtual = Math.max(0, Number(cargaAtualPct) || 0) / 100;
  const bruta = receita * aliquota;
  const credito = receita * (comprasPct / 100) * aliquota;
  const liquida = bruta - credito;
  const atual = receita * cargaAtual;
  return {
    receita: round2(receita),
    bruta: round2(bruta),
    credito: round2(credito),
    liquida: round2(liquida),
    liquidaPctReceita: receita > 0 ? round2((liquida / receita) * 100) : 0,
    atual: round2(atual),
    delta: round2(liquida - atual),
    deltaPctReceita: receita > 0 ? round2(((liquida - atual) / receita) * 100) : 0,
  };
}

// Crédito presumido de CBS sobre estoque doméstico em 31/12/2026: 9,25%
// sobre o custo de aquisição (art. 381 da LC 214/2025, conferido em
// 23/12/2026). Importado segue regra própria e não entra aqui.
export function inventoryCredit(valorEstoqueDomestico) {
  const valor = Math.max(0, Number(valorEstoqueDomestico) || 0);
  return { valor: round2(valor), creditoEstimado: round2(valor * 0.0925), aliquota: 9.25 };
}

export function reformClientSummary(company, plan, simulation) {
  const exposure = reformExposure(company);
  const progress = checklistProgress(plan);
  const lines = [
    `Reforma tributária 2027 — ${company?.razao_social || 'cliente'}`,
    `Exposição (triagem pelo cadastro): ${exposure.nivel} — ${exposure.reasons.join('; ')}.`,
    `Preparação: ${progress.completed}/${progress.total} itens do checklist concluídos.`,
  ];
  if (plan?.tem_estoque === true) {
    const inv = inventoryCredit(plan.valor_estoque);
    lines.push(`Estoque informado: R$ ${inv.valor.toFixed(2)}; crédito presumido estimado de CBS (9,25%): R$ ${inv.creditoEstimado.toFixed(2)}, condicionado ao inventário de 31/12/2026.`);
  } else if (plan?.tem_estoque === false) {
    lines.push('Sem estoque informado: inventário de 31/12/2026 não se aplica, confirmar com o cliente.');
  } else {
    lines.push('Estoque ainda não confirmado: perguntar ao cliente antes de 31/12/2026, o inventário dessa data não foi adiado.');
  }
  if (simulation && simulation.receita > 0) {
    lines.push(`Simulação ilustrativa mensal: CBS/IBS líquido estimado de R$ ${simulation.liquida.toFixed(2)} (${simulation.liquidaPctReceita}% da receita), contra carga atual estimada de R$ ${simulation.atual.toFixed(2)}. Premissas editáveis no sistema; não é apuração.`);
  }
  const pending = REFORM_CHECKLIST.filter(([key]) => !(plan?.checklist || {})[key]).map(([, label]) => label);
  if (pending.length) lines.push(`Próximos passos: ${pending.join('; ')}.`);
  lines.push('Cenário registrado em 27/12/2026: cobrança de CBS/IBS a partir de 01/03/2027, janeiro e fevereiro de 2027 nas regras atuais, inventário de 31/12/2026 sem adiamento. Conferir fonte oficial antes de enviar ao cliente.');
  return lines.join('\n');
}
