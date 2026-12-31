// Bloco B — orçamento no funil: lógica pura + conferência de fonte da
// migration/telas (migration NÃO aplicada; preview degrada sem ela).
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import {
  budgetServicePlan, conversionPlan, followUpMessage, followUpPlan,
  isBudgetProposal, proposalDisplayName, proposalKindLabel,
} from '../src/proposalCycle.js';
import { blankCosts, blankForm, budgetFromPayload, budgetPayload } from '../src/budgetProposal.js';

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok', n, '-', name); };

const form = { ...blankForm(), tipo: 'abertura', cliente: 'Camila Romero', documento: '', contato: '62999998888', honorarioServico: '800', mensalidade: '450', validadeDias: '10' };
const costs = blankCosts(form).map((r) => ({ ...r, amount: r.id === 'junta' ? '192' : '' }));
const payload = budgetPayload(form, costs, [{ id: 'x', label: 'Urgência', amount: '100' }]);

ok('payload guarda retrato completo e totais', () => {
  assert.equal(payload.totals.honorarios, 900);
  assert.equal(payload.totals.custas, 192);
  assert.equal(payload.totals.totalInicial, 1092);
  assert.equal(payload.totals.mensalidade, 450);
});
ok('payload volta para o formulário sem perder dados', () => {
  const loaded = budgetFromPayload(payload);
  assert.equal(loaded.form.cliente, 'Camila Romero');
  assert.equal(loaded.costs.find((r) => r.id === 'junta').amount, '192');
  assert.equal(loaded.extras[0].label, 'Urgência');
});

const budget = {
  id: 'abcdef12-0000-4000-8000-000000000000', kind: 'orcamento', budget_type: 'abertura',
  prospect_name: 'Camila Romero', prospect_contact: '62999998888', company_id: null,
  status: 'issued', honorarios_total: 900, budget_total_inicial: 1092, budget_mensalidade: 450,
  issued_at: '2027-01-04T12:00:00-03:00', expires_on: '2027-01-14', budget_payload: payload,
};
ok('orçamento é reconhecido e nomeado pelo prospecto', () => {
  assert.equal(isBudgetProposal(budget), true);
  assert.equal(proposalDisplayName(budget, []), 'Camila Romero');
  assert.ok(proposalKindLabel(budget).includes('Abertura'));
  assert.equal(proposalDisplayName({ kind: 'regularizacao', company_id: 'c1' }, [{ id: 'c1', razao_social: 'JR' }]), 'JR');
});
ok('follow-up D+7/D+9 vale para orçamento emitido', () => {
  const plan = followUpPlan(budget, '2027-01-11');
  assert.equal(plan.d7, '2027-01-11');
  assert.equal(plan.d9, '2027-01-13');
  assert.equal(plan.stage, 'followup_7');
  const msg = followUpMessage({ proposal: budget, companyName: 'Camila Romero', stage: plan.stage });
  assert.ok(msg.includes('o orçamento ABCDEF12'));
});
ok('serviços da conversão: honorários avulso + mensalidade mensal', () => {
  const services = budgetServicePlan(budget, []);
  assert.equal(services.length, 2);
  assert.equal(services[0].declaration_code, 'orcamento_abertura');
  assert.equal(services[0].valor, 900);
  assert.equal(services[1].declaration_code, 'mensalidade_contabil');
  assert.equal(services[1].periodicidade, 'mensal');
});
ok('conversão sem empresa vinculada é barrada com instrução clara', () => {
  const plan = conversionPlan({ proposal: { ...budget, status: 'accepted' }, company: null });
  assert.ok(plan.problems.some((x) => x.includes('Vincule uma empresa')));
  assert.equal(plan.geraCobranca, false);
});
ok('conversão idempotente: serviço/checklist existentes não duplicam', () => {
  const company = { id: 'c9', razao_social: 'Camila Odonto', status: 'ativa', is_demo: false };
  const plan = conversionPlan({
    proposal: { ...budget, status: 'accepted', converted_at: '2027-01-15T00:00:00Z' },
    company,
    existingServices: [
      { proposal_id: budget.id, declaration_code: 'orcamento_abertura' },
      { proposal_id: budget.id, declaration_code: 'mensalidade_contabil' },
    ],
    existingOnboarding: [1, 2, 3, 4, 5, 6, 7].map((ordem) => ({ proposal_id: budget.id, ordem })),
  });
  assert.equal(plan.problems.length, 0);
  assert.equal(plan.servicesToCreate, 0);
  assert.equal(plan.onboardingToCreate, 0);
  assert.equal(plan.alreadyConverted, true);
});
ok('empresa demo/inativa não converte', () => {
  const accepted = { ...budget, status: 'accepted' };
  assert.ok(conversionPlan({ proposal: accepted, company: { id: 'd', is_demo: true, status: 'ativa' } }).problems.length);
  assert.ok(conversionPlan({ proposal: accepted, company: { id: 'i', is_demo: false, status: 'inativa' } }).problems.length);
});

// Fonte: migration preparada, idempotência, papel e degradação.
const migration = readFileSync('supabase/migrations/20261231010000_blocoB_orcamento_funil.sql', 'utf8');
const budgetScreen = readFileSync('src/BudgetProposal.jsx', 'utf8');
const cycleScreen = readFileSync('src/ProposalCycle.jsx', 'utf8');
const edge = readFileSync('supabase/functions/proposta-aceite/index.ts', 'utf8');
ok('migration é aditiva, marcada não aplicada e reaproveita o funil', () => {
  assert.ok(migration.includes('PREPARADA, NÃO APLICADA'));
  assert.ok(migration.includes("kind in ('regularizacao', 'orcamento')"));
  assert.ok(migration.includes('proposals_kind_company_check'));
});
ok('idempotência por client_key único e conflito sem duplicar', () => {
  assert.ok(migration.includes('proposals_org_client_key_idx'));
  assert.ok(migration.includes('on conflict (org_id, client_key)'));
  assert.ok(migration.includes('on conflict (proposal_id, declaration_code)'));
});
ok('papel recusado: RPCs exigem can_write; anon sem execute', () => {
  assert.ok((migration.match(/private\.can_write/g) || []).length >= 3);
  assert.ok(migration.includes('revoke all on function public.save_budget_proposal'));
  assert.ok(!/grant execute[^;]*to anon/.test(migration));
});
ok('totais recalculados no banco, não confiados do navegador', () => {
  assert.ok(migration.includes('private.budget_num'));
  assert.ok(migration.includes('Totais recalculados no banco'));
});
ok('conversão não cria empresa automática nem cobrança', () => {
  assert.ok(migration.includes('Nenhuma empresa é criada automaticamente'));
  assert.ok(!/insert into public\.companies/.test(migration));
  assert.ok(!/insert into public\.fee_charges/.test(migration));
});
ok('tela degrada sem a migration e barra duplo clique', () => {
  assert.ok(budgetScreen.includes('Migration do Bloco B não aplicada'));
  assert.ok(budgetScreen.includes('savingRef'));
  assert.ok(budgetScreen.includes("supabase.rpc('save_budget_proposal'"));
});
ok('aceite público resume orçamento sem expor payload inteiro', () => {
  assert.ok(edge.includes('tipo_orcamento'));
  assert.ok(edge.includes('total_inicial'));
  assert.ok(!edge.includes('budget_payload: proposal.budget_payload'));
  assert.ok(cycleScreen.includes('proposalDisplayName'));
});
console.log(n + '/' + n + ' testes Bloco B (orçamento no funil) passaram.');

// Requisito 31/12 18:57: exportação sem cores + mensagem com pergunta.
const { exportMessage } = await import('../src/proposalCycle.js');
ok('mensagem de exportação do orçamento: breve, com pergunta de fechamento', () => {
  const msg = exportMessage({ proposal: budget, companyName: 'Camila Romero', contactName: 'Camila Romero' });
  assert.ok(msg.includes('Segue em anexo o orçamento de abertura de empresa'));
  assert.ok(msg.trim().endsWith('Posso reservar sua vaga para começarmos essa semana?'));
  assert.ok(msg.length < 400);
});
ok('mensagem de exportação da regularização: mesmo padrão', () => {
  const msg = exportMessage({
    proposal: { kind: 'regularizacao', honorarios_total: 1500, expires_on: '2027-01-14' },
    companyName: 'JR Consórcios', contactName: 'João',
  });
  assert.ok(msg.includes('Segue em anexo a proposta de regularização'));
  assert.ok(msg.trim().endsWith('?'));
});
ok('impressão dos dois tipos sem cores e sem frase de enfeite', () => {
  const css = readFileSync('src/styles.css', 'utf8');
  assert.ok(css.includes('Exportação de proposta/orçamento: objetivo, claro e SEM cores'));
  assert.ok(css.includes('filter:grayscale(1)!important'));
  assert.ok(css.includes('body.printing-budget .budget-phrase{display:none!important}'));
  assert.ok(budgetScreen.includes('Mensagem que acompanha o arquivo'));
  assert.ok(cycleScreen.includes('Enviar arquivo + mensagem'));
});
console.log('total com exportação sem cores + mensagem: ' + n + ' testes passaram.');
