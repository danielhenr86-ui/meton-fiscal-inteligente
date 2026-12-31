// Bloco 7 — ciclo comercial da proposta: lógica pura (sem rede/banco).
// Status, transições permitidas, follow-up D+7/D+9, funil, plano de
// conversão idempotente e mensagens prontas. A tela (ProposalCycle) e os
// RPCs da migration 20261227070000 espelham estas regras; o banco é quem
// decide de verdade (security definer + private.can_write).

export const PROPOSAL_STATUS = {
  draft: 'Rascunho',
  review: 'Em revisão',
  issued: 'Emitida',
  accepted: 'Aceita',
  rejected: 'Rejeitada',
  cancelled: 'Cancelada',
};

// Espelha a trava private.guard_proposal_lock que já existe em produção:
// rascunho/revisão só vão para revisão/rascunho, emitida ou cancelada;
// emitida vai para aceita, rejeitada ou cancelada; aceita só cancela
// (e o RPC ainda barra cancelar proposta já convertida).
export const PROPOSAL_TRANSITIONS = {
  draft: ['review', 'issued', 'cancelled'],
  review: ['draft', 'issued', 'cancelled'],
  issued: ['accepted', 'rejected', 'cancelled'],
  accepted: ['cancelled'],
  rejected: [],
  cancelled: [],
};

export function canTransition(from, to) {
  return (PROPOSAL_TRANSITIONS[from] || []).includes(to);
}

export function transitionLabel(to) {
  return {
    review: 'Enviar para revisão',
    draft: 'Voltar para rascunho',
    issued: 'Emitir proposta',
    accepted: 'Registrar aceite',
    rejected: 'Registrar recusa',
    cancelled: 'Cancelar proposta',
  }[to] || to;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function addDaysISO(isoDate, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate || '')) return null;
  const d = new Date(isoDate + 'T12:00:00Z');
  return new Date(d.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

export function diffDaysISO(fromISO, toISO) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromISO || '') || !/^\d{4}-\d{2}-\d{2}$/.test(toISO || '')) return null;
  return Math.round((new Date(toISO + 'T12:00:00Z') - new Date(fromISO + 'T12:00:00Z')) / DAY_MS);
}

// Data (AAAA-MM-DD) de um timestamptz no fuso do escritório.
export function dateInSaoPaulo(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
}

export function todayInSaoPaulo(now = new Date()) {
  return now.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
}

// Follow-up da proposta emitida: validade de 10 dias corridos a partir da
// emissão (expires_on = emissão + 10). Lembretes no 7º e no 9º dia depois
// da emissão, ou seja, 3 dias e 1 dia antes de vencer. Proposta antiga sem
// issued_at usa expires_on - 10 como emissão estimada e diz isso.
export function followUpPlan(proposal, todayISO) {
  const today = todayISO || todayInSaoPaulo();
  if (!proposal || proposal.status !== 'issued') {
    return { stage: 'encerrada', label: 'Sem follow-up', issuedOn: null, d7: null, d9: null, expiresOn: proposal?.expires_on || null, daysToExpire: null, estimated: false };
  }
  let issuedOn = dateInSaoPaulo(proposal.issued_at);
  let estimated = false;
  if (!issuedOn && proposal.expires_on) {
    issuedOn = addDaysISO(proposal.expires_on, -10);
    estimated = true;
  }
  const expiresOn = proposal.expires_on || (issuedOn ? addDaysISO(issuedOn, 10) : null);
  const d7 = issuedOn ? addDaysISO(issuedOn, 7) : null;
  const d9 = issuedOn ? addDaysISO(issuedOn, 9) : null;
  const daysToExpire = expiresOn ? diffDaysISO(today, expiresOn) : null;
  let stage = 'aguardando';
  let label = 'Aguardando retorno';
  if (daysToExpire !== null && daysToExpire < 0) {
    stage = 'vencida';
    label = 'Validade vencida';
  } else if (d9 && today >= d9) {
    stage = 'followup_9';
    label = 'Follow-up do 9º dia';
  } else if (d7 && today >= d7) {
    stage = 'followup_7';
    label = 'Follow-up do 7º dia';
  }
  return { stage, label, issuedOn, d7, d9, expiresOn, daysToExpire, estimated };
}

export function funnelCounts(proposals = []) {
  const counts = { draft: 0, review: 0, issued: 0, accepted: 0, rejected: 0, cancelled: 0 };
  const totals = { draft: 0, review: 0, issued: 0, accepted: 0, rejected: 0, cancelled: 0 };
  for (const p of proposals) {
    if (!(p.status in counts)) continue;
    counts[p.status] += 1;
    totals[p.status] += Number(p.honorarios_total || 0);
  }
  const decided = counts.accepted + counts.rejected;
  return {
    counts,
    totals,
    total: proposals.length,
    conversionRate: decided ? counts.accepted / decided : null,
  };
}

// Checklist de entrada (onboarding) criado na conversão. Prazos em dias
// corridos a partir da conversão; a ordem é a chave de idempotência no
// banco (unique proposal_id + ordem).
export const ONBOARDING_TEMPLATE = [
  { ordem: 1, titulo: 'Confirmar contato principal e canais', descricao: 'Quem recebe documento, cobrança e aviso na empresa; cadastrar em Coleta de documentos > Contatos.', prazoDias: 1 },
  { ordem: 2, titulo: 'Solicitar documentos de entrada', descricao: 'Contrato social e alterações, cartão CNPJ, documentos dos sócios e última declaração entregue. Usar o link de coleta.', prazoDias: 2 },
  { ordem: 3, titulo: 'Conferir certificado digital e procurações', descricao: 'Validade do certificado e procurações no e-CAC/prefeitura. Nunca pedir senha ou arquivo do certificado por WhatsApp/e-mail.', prazoDias: 3 },
  { ordem: 4, titulo: 'Validar regime tributário, CNAE e cadastro', descricao: 'Conferir regime vigente, CNAE principal/secundários, inscrições estadual e municipal no cadastro da empresa.', prazoDias: 5 },
  { ordem: 5, titulo: 'Configurar serviços e vencimento', descricao: 'Revisar os serviços criados da proposta em Honorários (valor, periodicidade e dia de vencimento) antes de gerar a primeira cobrança.', prazoDias: 5 },
  { ordem: 6, titulo: 'Agendar reunião de início', descricao: 'Alinhar escopo contratado, prazos de envio de documentos e canal oficial de atendimento.', prazoDias: 7 },
  { ordem: 7, titulo: 'Definir responsável interno e primeira entrega', descricao: 'Responsável pela empresa, primeira competência acompanhada e primeira entrega combinada com o cliente.', prazoDias: 10 },
];

// Plano de conversão (prévia na tela; o RPC convert_proposal faz o mesmo no
// banco). A empresa já existe: proposta só nasce vinculada a uma empresa
// cadastrada (único org+CNPJ), então converter reutiliza esse vínculo —
// nunca cria empresa nova nem duplica. Serviços: um por tipo de declaração,
// valor somado das competências, periodicidade avulsa por padrão (não gera
// cobrança automática; o usuário revisa em Honorários). Idempotente:
// serviço já criado para a proposta+declaração e item de onboarding já
// criado para a proposta+ordem são reaproveitados, não duplicados.
export const BUDGET_TYPE_LABEL = { abertura: 'Abertura de empresa', alteracao: 'Alteração cadastral / contratual', baixa: 'Baixa de empresa' };
export function isBudgetProposal(proposal) { return proposal?.kind === 'orcamento'; }
export function proposalDisplayName(proposal, companies = []) {
  if (isBudgetProposal(proposal)) return proposal.prospect_name || proposal.budget_payload?.form?.cliente || 'Cliente do orçamento';
  return companies.find((c) => c.id === proposal?.company_id)?.razao_social || 'Empresa não identificada';
}
export function proposalKindLabel(proposal) {
  return isBudgetProposal(proposal)
    ? 'Orçamento · ' + (BUDGET_TYPE_LABEL[proposal.budget_type] || proposal.budget_type || '')
    : 'Regularização por competência';
}
// Serviços que a conversão de um orçamento cria (espelha o RPC do Bloco B):
// honorários do serviço (avulso por padrão) + mensalidade contábil mensal
// quando informada. Chave de idempotência: proposal_id + declaration_code.
export function budgetServicePlan(proposal, existingServices = []) {
  const tipo = proposal?.budget_type || 'abertura';
  const services = [{
    declaration_code: 'orcamento_' + tipo,
    declaration_name: BUDGET_TYPE_LABEL[tipo] || tipo,
    servico: BUDGET_TYPE_LABEL[tipo] || 'Serviço contábil',
    descricao: (BUDGET_TYPE_LABEL[tipo] || tipo) + ' — proposta ' + proposalCode(proposal),
    valor: Number(proposal?.honorarios_total || 0),
    periodicidade: 'avulso',
  }];
  const mensalidade = Number(proposal?.budget_mensalidade || proposal?.budget_payload?.totals?.mensalidade || 0);
  if (mensalidade > 0) services.push({
    declaration_code: 'mensalidade_contabil',
    declaration_name: 'Mensalidade contábil',
    servico: 'Contabilidade mensal',
    descricao: 'Mensalidade contábil — proposta ' + proposalCode(proposal),
    valor: mensalidade,
    periodicidade: 'mensal',
  });
  return services.map((svc) => {
    const existing = existingServices.find((x) => x.proposal_id === proposal?.id && x.declaration_code === svc.declaration_code);
    return { ...svc, existing: Boolean(existing), existingId: existing?.id || null };
  });
}

export function conversionPlan({ proposal, company, items = [], existingServices = [], existingOnboarding = [], periodicidade = 'avulso', diaVencimento = 10, todayISO } = {}) {
  const today = todayISO || todayInSaoPaulo();
  const problems = [];
  if (isBudgetProposal(proposal)) {
    if (!proposal || proposal.status !== 'accepted') problems.push('Só proposta aceita pode ser convertida.');
    if (!company) problems.push('Vincule uma empresa cadastrada para converter: cadastre a empresa (após a abertura) ou selecione a empresa existente abaixo. Nenhuma empresa é criada automaticamente.');
    else {
      if (company.is_demo) problems.push('Empresa de demonstração não pode ser convertida.');
      if (company.status && company.status !== 'ativa') problems.push('Empresa ' + company.status + ': reative em Empresas antes de converter.');
    }
    const services = budgetServicePlan(proposal, existingServices)
      .map((svc) => ({ ...svc, dia_vencimento: Math.min(31, Math.max(1, Number(diaVencimento) || 10)) }));
    const onboarding = ONBOARDING_TEMPLATE.map((step) => ({
      ...step, prazo: addDaysISO(today, step.prazoDias),
      existing: existingOnboarding.some((o) => o.proposal_id === proposal?.id && o.ordem === step.ordem),
    }));
    return {
      problems, companyAction: company ? 'reutilizar' : null, services,
      servicesToCreate: services.filter((x) => !x.existing).length,
      onboarding, onboardingToCreate: onboarding.filter((o) => !o.existing).length,
      alreadyConverted: Boolean(proposal?.converted_at), geraCobranca: false, budget: true,
    };
  }
  if (!proposal) problems.push('Proposta não selecionada.');
  else if (proposal.status !== 'accepted') problems.push('Só proposta aceita pode ser convertida.');
  if (!company) problems.push('Empresa da proposta não encontrada no cadastro.');
  else {
    if (company.is_demo) problems.push('Empresa de demonstração não pode ser convertida.');
    if (company.status && company.status !== 'ativa') problems.push('Empresa ' + company.status + ': reative em Empresas antes de converter.');
  }
  if (proposal && !items.length) problems.push('Proposta sem itens de composição.');
  const byCode = new Map();
  for (const item of items) {
    const code = item.declaration_code;
    if (!byCode.has(code)) byCode.set(code, { declaration_code: code, declaration_name: item.declaration_name || code, competences: [], valor: 0 });
    const group = byCode.get(code);
    group.competences.push(item.competence);
    group.valor = Math.round((group.valor + Number(item.subtotal ?? item.unit_price ?? 0)) * 100) / 100;
  }
  const code8 = proposal ? proposal.id.slice(0, 8).toUpperCase() : '';
  const services = [...byCode.values()].map((group) => {
    const existing = existingServices.find((s) => s.proposal_id === proposal?.id && s.declaration_code === group.declaration_code);
    return {
      ...group,
      servico: 'Regularização fiscal',
      descricao: group.declaration_name + ' — proposta ' + code8 + ' (' + group.competences.length + ' competência(s): ' + [...group.competences].sort().join(', ') + ')',
      periodicidade,
      dia_vencimento: Math.min(31, Math.max(1, Number(diaVencimento) || 10)),
      existing: Boolean(existing),
      existingId: existing?.id || null,
    };
  });
  const onboarding = ONBOARDING_TEMPLATE.map((step) => ({
    ...step,
    prazo: addDaysISO(today, step.prazoDias),
    existing: existingOnboarding.some((o) => o.proposal_id === proposal?.id && o.ordem === step.ordem),
  }));
  return {
    problems,
    companyAction: company ? 'reutilizar' : null,
    services,
    servicesToCreate: services.filter((s) => !s.existing).length,
    onboarding,
    onboardingToCreate: onboarding.filter((o) => !o.existing).length,
    alreadyConverted: Boolean(proposal?.converted_at),
    geraCobranca: false,
  };
}

export function proposalCode(proposal) {
  return proposal?.id ? proposal.id.slice(0, 8).toUpperCase() : '—';
}

const fmtDate = (iso) => (iso ? iso.split('-').reverse().join('/') : '—');
const fmtMoney = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function followUpMessage({ proposal, companyName, contactName, stage }) {
  const objeto = isBudgetProposal(proposal) ? 'o orçamento' : 'a proposta';
  const nome = contactName ? ', ' + contactName.split(' ')[0] : '';
  const validade = fmtDate(proposal?.expires_on);
  const total = fmtMoney(proposal?.honorarios_total);
  if (stage === 'followup_9') {
    return 'Olá' + nome + '! Passando para lembrar que ' + objeto + ' ' + proposalCode(proposal) + ' da ' + (companyName || 'sua empresa') + ', no valor de ' + total + ', vale até ' + validade + ' (amanhã é o último dia dentro da validade). Se quiser, já deixo o aceite registrado e começamos a regularização. Ficou alguma dúvida sobre o escopo ou o valor?';
  }
  if (stage === 'vencida') {
    return 'Olá' + nome + '! ' + (objeto === 'o orçamento' ? 'O orçamento ' : 'A proposta ') + proposalCode(proposal) + ' da ' + (companyName || 'sua empresa') + ' venceu em ' + validade + '. Se ainda fizer sentido regularizar, eu atualizo os valores e emito uma nova proposta com validade de 10 dias. Quer que eu atualize?';
  }
  return 'Olá' + nome + '! Tudo bem? Passando para saber se conseguiu avaliar ' + objeto + ' ' + proposalCode(proposal) + ' da ' + (companyName || 'sua empresa') + ', no valor de ' + total + ', válida até ' + validade + '. Posso esclarecer qualquer ponto do escopo ou dos valores.';
}

export function acceptanceMessage({ proposal, companyName, contactName, link }) {
  const nome = contactName ? ', ' + contactName.split(' ')[0] : '';
  return 'Olá' + nome + '! Segue o link para registrar o aceite da proposta ' + proposalCode(proposal) + ' da ' + (companyName || 'sua empresa') + ', no valor de ' + fmtMoney(proposal?.honorarios_total) + ', válida até ' + fmtDate(proposal?.expires_on) + ': ' + link + ' — é só conferir o resumo, informar seu nome e confirmar. O link é pessoal e vence junto com a proposta; não compartilhe.';
}

export function normalizeSearch(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Mensagem breve que acompanha o arquivo exportado (WhatsApp/e-mail):
// frase sobre o que foi enviado + pergunta de fechamento que engata o
// retorno. Editável antes de enviar; nada é enviado automaticamente.
export function exportMessage({ proposal, companyName, contactName }) {
  const nome = contactName ? ', ' + String(contactName).split(' ')[0] : '';
  const validade = fmtDate(proposal?.expires_on);
  if (isBudgetProposal(proposal)) {
    const tipo = (BUDGET_TYPE_LABEL[proposal.budget_type] || 'serviço contábil').toLowerCase();
    const total = fmtMoney(proposal.budget_total_inicial ?? proposal.honorarios_total);
    return 'Olá' + nome + '! Segue em anexo o orçamento de ' + tipo + ' da MetOn'
      + (companyName ? ' para ' + companyName : '') + ', no total inicial estimado de ' + total
      + ', válido até ' + validade + '. Nele está só o que será feito, os valores e as condições. '
      + 'Posso reservar sua vaga para começarmos essa semana?';
  }
  return 'Olá' + nome + '! Segue em anexo a proposta de regularização da MetOn'
    + (companyName ? ' para ' + companyName : '') + ', no valor de ' + fmtMoney(proposal?.honorarios_total)
    + ', válida até ' + validade + '. Nela estão os serviços, as competências e as condições. '
    + 'Posso reservar sua vaga para começarmos essa semana?';
}
