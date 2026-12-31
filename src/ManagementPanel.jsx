import React, { useEffect, useMemo, useState } from 'react';
import {advanceFrom,advanceIntoTabContent} from './guidedFlow.js';
import { supabase } from './supabase';
import { dateISO, exportCSV, regimeNome } from './utils';
import {
  REFORM_CHECKLIST, checklistProgress, feeVsEffort, inventoryCredit,
  managementSummary, monthlyEquivalent, overdueByOwner, receivedByMonth,
  reformClientSummary, reformExposure, reformSimulation,
} from './management';
import {
  AlertTriangle, Building2, CheckCircle2, ClipboardCheck, Copy, FileDown,
  Landmark, PiggyBank, Save, TrendingUp, Users,
} from 'lucide-react';

// Bloco 8 (auditoria 27/12/2026): painel gerencial mínimo + reforma 2027
// por cliente, na tela que era só exportação (Relatórios). Indicadores
// saem dos dados já carregados; o plano da reforma persiste em
// reform_client_plans quando a migration for aplicada e degrada com
// aviso sem ela. Nada é enviado ao cliente daqui: o resumo consultivo é
// copiado para Daniel revisar e disparar pelo canal dele.

const brl = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const FLAG_LABEL = {
  ok: ['ok', 'Equilibrado'], acompanhar: ['atencao', 'Acompanhar'],
  atencao: ['perigo', 'Atenção'], sem_honorario: ['perigo', 'Sem honorário recorrente'],
};
const NIVEL_LABEL = { alta: ['perigo', 'Exposição alta'], media: ['atencao', 'Exposição média'], baixa: ['ok', 'Exposição baixa'] };
// CSV: célula começando com = + - @ vira fórmula na planilha de quem abre.
const safeCell = (v) => (typeof v === 'string' && /^[=+\-@]/.test(v) ? `'${v}` : v);
const safeRows = (rows) => rows.map((row) => row.map(safeCell));

function Metric({ title, value, subtitle, icon: Icon, tone = '' }) {
  return (
    <div className={`metric mgmt-metric ${tone}`}>
      <div className="metric-top"><span>{title}</span>{Icon && <Icon size={20} />}</div>
      <strong>{value}</strong>
      {subtitle && <small>{subtitle}</small>}
    </div>
  );
}

function Bars({ rows, format = brl, empty }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="muted">{empty}</p>;
  return (
    <div className="fee-bars">
      {rows.map((row, i) => (
        <div className="fee-bar-row" key={row.label}>
          <span>{row.label}</span>
          <div className="fee-bar-track">
            <div
              className={`fee-bar-fill mgmt-bar ${row.tone || ''}`}
              style={{ width: `${Math.max(row.value ? 4 : 0, (row.value / max) * 100)}%`, animationDelay: `${Math.min(i * 60, 300)}ms` }}
            />
          </div>
          <b>{format(row.value)}</b>
        </div>
      ))}
    </div>
  );
}

export default function ManagementPanel({ data, org, canWrite, reload, notify, showError, setPage, session }) {
  const today = dateISO();
  const [tab, setTab] = useState('gerencial');
  const [competencia, setCompetencia] = useState(today.slice(0, 7));
  const [companyId, setCompanyId] = useState('');
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const companies = useMemo(
    () => (data.companies || []).filter((c) => !c.is_demo && (!c.status || c.status === 'ativa')),
    [data.companies],
  );
  const plans = data.reform_client_plans || [];
  const migrationMissing = data.__missingTables?.includes('reform_client_plans');
  const summary = useMemo(() => managementSummary({
    companies: data.companies, services: data.client_services,
    charges: data.fee_charges, tasks: data.tasks, today,
  }), [data, today]);
  const received = useMemo(
    () => receivedByMonth(data.fee_charges, competencia, 6),
    [data.fee_charges, competencia],
  );
  const effort = useMemo(() => feeVsEffort({
    companies: data.companies, services: data.client_services, charges: data.fee_charges,
    tasks: data.tasks, requests: data.document_requests, today,
  }), [data, today]);
  const owners = useMemo(
    () => overdueByOwner({ tasks: data.tasks, profiles: data.profiles || [], today }),
    [data, today],
  );
  const mrrByRegime = useMemo(() => {
    const byRegime = new Map();
    for (const company of companies) {
      const mrr = (data.client_services || [])
        .filter((s) => s.company_id === company.id)
        .reduce((sum, s) => sum + monthlyEquivalent(s), 0);
      if (mrr > 0) byRegime.set(company.regime, (byRegime.get(company.regime) || 0) + mrr);
    }
    return [...byRegime.entries()]
      .map(([regime, value]) => ({ label: regimeNome[regime] || regime || 'Sem regime', value }))
      .sort((a, b) => b.value - a.value);
  }, [companies, data.client_services]);

  const selected = companies.find((c) => c.id === companyId) || companies[0] || null;
  const savedPlan = selected ? plans.find((p) => p.company_id === selected.id) : null;
  useEffect(() => {
    setDraft({
      tem_estoque: savedPlan?.tem_estoque ?? null,
      valor_estoque: savedPlan?.valor_estoque ?? '',
      receita_mensal: savedPlan?.receita_mensal ?? '',
      compras_creditaveis_pct: savedPlan?.compras_creditaveis_pct ?? 40,
      aliquota_cenario_pct: savedPlan?.aliquota_cenario_pct ?? 26.5,
      carga_atual_pct: savedPlan?.carga_atual_pct ?? '',
      checklist: { ...(savedPlan?.checklist || {}) },
      observacoes: savedPlan?.observacoes || '',
    });
    setCopied(false);
    // Recarrega o rascunho ao trocar de cliente ou quando o plano salvo muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, savedPlan?.updated_at]);

  const simulation = draft ? reformSimulation({
    receitaMensal: draft.receita_mensal,
    comprasCreditaveisPct: draft.compras_creditaveis_pct,
    aliquotaCenarioPct: draft.aliquota_cenario_pct,
    cargaAtualPct: draft.carga_atual_pct,
  }) : null;
  const inventory = draft ? inventoryCredit(draft.valor_estoque) : null;

  async function savePlan() {
    if (!selected || !draft || busy) return;
    setBusy(true);
    try {
      const num = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
      const { error } = await supabase.from('reform_client_plans').upsert({
        org_id: org,
        company_id: selected.id,
        tem_estoque: draft.tem_estoque,
        valor_estoque: num(draft.valor_estoque),
        receita_mensal: num(draft.receita_mensal),
        compras_creditaveis_pct: num(draft.compras_creditaveis_pct),
        aliquota_cenario_pct: num(draft.aliquota_cenario_pct),
        carga_atual_pct: num(draft.carga_atual_pct),
        checklist: draft.checklist,
        observacoes: draft.observacoes || null,
        updated_by: session?.user?.id || null,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'org_id,company_id' });
      if (error) throw error;
      await reload();
      notify(`Plano da reforma de ${selected.razao_social} salvo.`);
    } catch (e) {
      showError(e.message || 'Não foi possível salvar o plano da reforma.');
    } finally { setBusy(false); }
  }

  async function copySummary() {
    if (!selected || !draft) return;
    const text = reformClientSummary(selected, draft, simulation);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      notify('Resumo copiado. Revise antes de enviar ao cliente.');
    } catch {
      showError('Não foi possível copiar. Selecione o texto do resumo manualmente.');
    }
  }

  const datasets = [
    ['Empresas', [['CNPJ', 'Razão social', 'Porte', 'Regime', 'Município', 'UF', 'Status'],
      ...data.companies.map((x) => [x.cnpj, x.razao_social, x.porte, x.regime, x.municipio, x.uf, x.status])]],
    ['Obrigações', [['Empresa', 'Título', 'Competência', 'Vencimento', 'Status', 'Prioridade', 'Prazo verificado', 'Protocolo'],
      ...data.tasks.map((t) => [data.companies.find((c) => c.id === t.company_id)?.razao_social || '', t.titulo, t.competencia, t.vencimento, t.status, t.prioridade, t.prazo_definitivo ? 'Sim' : 'Não', t.protocolo])]],
    ['Auditoria', [['Empresa', 'Categoria', 'Item', 'Status', 'Plano de ação'],
      ...data.audit_items.map((x) => {
        const a = data.audit_checklists.find((c) => c.id === x.checklist_id);
        return [data.companies.find((c) => c.id === a?.company_id)?.razao_social || '', x.categoria, x.descricao, x.status, x.plano_acao];
      })]],
    ['Honorário x esforço', [['Empresa', 'Regime', 'MRR equivalente', 'Tarefas abertas', 'Vencidas', 'Concluídas 90d', 'Coleta aberta', 'Esforço (proxy)', 'Honorário/esforço', 'Sinal'],
      ...effort.map((r) => [r.company.razao_social, r.company.regime, r.mrr, r.open, r.overdue, r.done90, r.coletaAberta, r.esforco, r.feePerEffort ?? '', FLAG_LABEL[r.flag][1]])]],
    ['Reforma 2027', [['Empresa', 'Regime', 'Exposição', 'Motivos', 'Checklist', 'Tem estoque', 'Valor estoque', 'Crédito presumido estimado'],
      ...companies.map((c) => {
        const plan = plans.find((p) => p.company_id === c.id);
        const exp = reformExposure(c);
        const prog = checklistProgress(plan);
        return [c.razao_social, c.regime, exp.nivel, exp.reasons.join('; '), `${prog.completed}/${prog.total}`,
          plan?.tem_estoque === true ? 'Sim' : plan?.tem_estoque === false ? 'Não' : 'Não confirmado',
          plan?.valor_estoque ?? '', plan?.tem_estoque ? inventoryCredit(plan.valor_estoque).creditoEstimado : ''];
      })]],
  ];

  function pdf(title, rows) {
    const w = window.open('', '_blank');
    if (!w) { showError('Permita abrir a janela de impressão.'); return; }
    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    w.opener = null;
    w.document.write('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>MetOn - ' + esc(title) + '</title><style>@page{size:A4 landscape;margin:12mm}body{font:12px Arial;color:#18352a}table{border-collapse:collapse;width:100%;table-layout:fixed}td,th{border:1px solid #aaa;padding:6px;overflow-wrap:anywhere;text-align:left}th{background:#e5eee8}thead{display:table-header-group}tr{break-inside:avoid}@media print{button{display:none}}</style><h1>MetOn Fiscal Inteligente</h1><h2>' + esc(title) + '</h2><p>Emitido em ' + esc(new Date().toLocaleString('pt-BR')) + ' · ' + (rows.length - 1) + ' registros</p><button onclick="window.print()">Imprimir / salvar PDF</button><table><thead><tr>' + rows[0].map((v) => '<th>' + esc(v) + '</th>').join('') + '</tr></thead><tbody>' + rows.slice(1).map((row) => '<tr>' + row.map((v) => '<td>' + esc(v) + '</td>').join('') + '</tr>').join('') + '</tbody></table><p>Dados da carteira cadastrada. Não constitui certidão de regularidade.</p></html>');
    w.document.close();
  }

  return (
    <>
      <div className="section-head">
        <div>
          <span className="eyebrow">GESTÃO DO ESCRITÓRIO</span>
          <h2>Painel gerencial</h2>
          <p>MRR, inadimplência, atrasos, entregas e a reforma de 2027 cliente a cliente, a partir da carteira cadastrada.</p>
        </div>
      </div>

      <div className="coleta-tabs" role="tablist" aria-label="Painel gerencial">
        {[['gerencial', 'Gerencial'], ['reforma', 'Reforma 2027 por cliente'], ['exportacoes', 'Exportações']].map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'primary' : 'secondary'} onClick={(e) => {setTab(id);advanceIntoTabContent(e.currentTarget);}}>{label}</button>
        ))}
      </div>

      {tab === 'gerencial' && (
        <>
          <div className="metrics">
            <Metric title="MRR equivalente" value={brl(summary.mrr)} icon={TrendingUp}
              subtitle={`${summary.clientsWithMrr} cliente(s) com serviço recorrente · avulso fora`} />
            <Metric title="Ticket médio" value={brl(summary.ticketMedio)} icon={PiggyBank}
              subtitle={summary.clientsSemRecorrencia
                ? `${summary.clientsSemRecorrencia} cliente(s) ativo(s) sem recorrência`
                : 'Toda a carteira ativa com recorrência'} />
            <Metric title="Inadimplência" value={brl(summary.overdueTotal)} icon={AlertTriangle}
              tone={summary.overdueCount ? 'danger' : ''}
              subtitle={`${summary.overdueCount} cobrança(s) vencida(s) · ${summary.inadimplenciaPct}% do pendente (${brl(summary.pendingTotal)})`} />
            <Metric title="Entregas no prazo" icon={CheckCircle2}
              value={summary.onTimePct === null ? 'Sem base' : `${summary.onTimePct}%`}
              subtitle={summary.onTimeBase
                ? `${summary.onTime} de ${summary.onTimeBase} concluída(s) com vencimento e data`
                : 'Nenhuma concluída com vencimento e data de revisão'} />
            <Metric title="Tarefas vencidas" value={summary.overdueTasks} icon={ClipboardCheck}
              tone={summary.overdueTasks ? 'danger' : ''}
              subtitle={`${summary.openTasks} aberta(s) na carteira ativa`} />
            <Metric title="Clientes ativos" value={summary.activeClients} icon={Building2}
              subtitle="Fora demo, suspensas e inativas" />
          </div>

          <div className="two-columns">
            <section className="panel">
              <h3>Recebido por mês</h3>
              <label className="field"><span>Competência final</span>
                <input type="month" value={competencia} onChange={(e) => setCompetencia(e.target.value || today.slice(0, 7))} />
              </label>
              <Bars rows={received.buckets.map((b) => ({
                label: `${b.competencia.slice(5)}/${b.competencia.slice(2, 4)}`, value: b.total,
              }))} empty="Sem recebimento com data de baixa no período." />
              {received.semData > 0 && (
                <p className="note">{received.semData} cobrança(s) paga(s) sem data de baixa ({brl(received.semDataTotal)}) ficam fora da série. Dar baixa com data em Honorários corrige daqui para frente.</p>
              )}
            </section>
            <section className="panel">
              <h3>MRR por regime</h3>
              <Bars rows={mrrByRegime} empty="Nenhum serviço recorrente ativo. Cadastre em Honorários e serviços." />
              <h3>Atrasos por responsável</h3>
              <Bars
                rows={owners.map((o) => ({ label: o.nome, value: o.overdue, tone: o.overdue ? 'mgmt-bar-danger' : '' }))}
                format={(v) => `${v} vencida(s)`}
                empty="Nenhuma tarefa aberta."
              />
              <p className="note">{owners.map((o) => `${o.nome}: ${o.open} aberta(s)`).join(' · ') || 'Sem tarefas abertas.'}</p>
            </section>
          </div>

          <section className="panel">
            <h3>Honorário × esforço por cliente</h3>
            <p className="note">Esforço é proxy de tarefas (abertas + vencidas + coleta aberta), porque o app não tem apontamento de horas. Serve para achar cliente que consome muito e paga pouco, não para calcular custo.</p>
            <div className="table-scroll"><table>
              <thead><tr><th>Cliente</th><th>MRR</th><th>Abertas</th><th>Vencidas</th><th>Concluídas 90d</th><th>Coleta</th><th>Honorário/esforço</th><th>Sinal</th></tr></thead>
              <tbody>
                {effort.map((row) => (
                  <tr key={row.company.id}>
                    <td><b>{row.company.razao_social}</b><small>{regimeNome[row.company.regime] || row.company.regime}</small></td>
                    <td>{brl(row.mrr)}</td>
                    <td>{row.open}</td>
                    <td>{row.overdue}</td>
                    <td>{row.done90}</td>
                    <td>{row.coletaAberta}</td>
                    <td>{row.feePerEffort === null ? '—' : brl(row.feePerEffort)}</td>
                    <td><span className={`pill ${FLAG_LABEL[row.flag][0]}`}>{FLAG_LABEL[row.flag][1]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            {!effort.length && <p className="muted">Nenhum cliente ativo cadastrado.</p>}
            <div className="inline-actions">
              <button className="secondary" onClick={() => setPage('fees')}>Abrir honorários</button>
              <button className="secondary" onClick={() => setPage('tasks')}>Abrir pendências</button>
            </div>
          </section>
        </>
      )}

      {tab === 'reforma' && (
        <>
          <p className="note">
            Cenário registrado em 27/12/2026: cobrança de CBS/IBS a partir de 01/03/2027, janeiro e
            fevereiro de 2027 nas regras atuais e inventário de estoque de 31/12/2026 sem adiamento.
            Exposição é triagem pelo cadastro e simulação é ilustrativa: conferir fonte oficial antes
            de apresentar ao cliente.
          </p>
          {migrationMissing && (
            <p className="alert error" role="alert">
              Falta aplicar a migration do Bloco 8 (reform_client_plans): exposição e simulação
              funcionam, mas checklist e premissas ainda não salvam.
            </p>
          )}

          <section className="panel">
            <h3>Carteira na reforma</h3>
            <div className="table-scroll"><table>
              <thead><tr><th>Cliente</th><th>Regime</th><th>Exposição</th><th>Motivos da triagem</th><th>Preparação</th><th></th></tr></thead>
              <tbody>
                {companies.map((company) => {
                  const exp = reformExposure(company);
                  const prog = checklistProgress(plans.find((p) => p.company_id === company.id));
                  return (
                    <tr key={company.id} className={selected?.id === company.id ? 'mgmt-selected' : ''}>
                      <td><b>{company.razao_social}</b></td>
                      <td>{regimeNome[company.regime] || company.regime || '—'}</td>
                      <td><span className={`pill ${NIVEL_LABEL[exp.nivel][0]}`}>{NIVEL_LABEL[exp.nivel][1]}</span></td>
                      <td>{exp.reasons.join('; ')}</td>
                      <td>
                        <div className="mgmt-progress" aria-label={`${prog.completed} de ${prog.total}`}>
                          <div style={{ width: `${prog.pct}%` }} />
                        </div>
                        <small>{prog.completed}/{prog.total}</small>
                      </td>
                      <td><button className="secondary" onClick={() => setCompanyId(company.id)}>Abrir plano</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
            {!companies.length && <p className="muted">Nenhum cliente ativo cadastrado.</p>}
          </section>

          {selected && draft && (
            <section className="panel mgmt-plan">
              <h3>Plano de transição — {selected.razao_social}</h3>
              <div className="mgmt-grid">
                <div>
                  <h4>Estoque e inventário de 31/12/2026</h4>
                  <label className="field"><span>Cliente tem estoque?</span>
                    <select
                      value={draft.tem_estoque === null ? '' : String(draft.tem_estoque)}
                      disabled={!canWrite}
                      onChange={(e) => setDraft({ ...draft, tem_estoque: e.target.value === '' ? null : e.target.value === 'true' })}
                    >
                      <option value="">Não confirmado</option>
                      <option value="true">Sim</option>
                      <option value="false">Não</option>
                    </select>
                  </label>
                  {draft.tem_estoque === true && (
                    <>
                      <label className="field"><span>Valor do estoque doméstico a custo (R$)</span>
                        <input type="number" min="0" step="0.01" disabled={!canWrite}
                          value={draft.valor_estoque}
                          onChange={(e) => setDraft({ ...draft, valor_estoque: e.target.value })} />
                      </label>
                      <p className="note">
                        Crédito presumido estimado de CBS (9,25%): <b>{brl(inventory.creditoEstimado)}</b>,
                        condicionado ao inventário de 31/12/2026. Estoque importado segue regra própria.
                      </p>
                    </>
                  )}
                  {draft.tem_estoque === null && (
                    <p className="note">Perguntar ao cliente antes de 31/12/2026: sem inventário nessa data, o crédito do estoque se perde.</p>
                  )}

                  <h4>Simulação ilustrativa mensal</h4>
                  <label className="field"><span>Receita mensal (R$)</span>
                    <input type="number" min="0" step="0.01" disabled={!canWrite}
                      value={draft.receita_mensal}
                      onChange={(e) => setDraft({ ...draft, receita_mensal: e.target.value })} />
                  </label>
                  <label className="field"><span>Compras/insumos com crédito (% da receita)</span>
                    <input type="number" min="0" max="100" step="0.1" disabled={!canWrite}
                      value={draft.compras_creditaveis_pct}
                      onChange={(e) => setDraft({ ...draft, compras_creditaveis_pct: e.target.value })} />
                  </label>
                  <label className="field"><span>Alíquota CBS/IBS do cenário (%)</span>
                    <input type="number" min="0" step="0.1" disabled={!canWrite}
                      value={draft.aliquota_cenario_pct}
                      onChange={(e) => setDraft({ ...draft, aliquota_cenario_pct: e.target.value })} />
                  </label>
                  <label className="field"><span>Carga atual estimada sobre a receita (%)</span>
                    <input type="number" min="0" step="0.1" disabled={!canWrite}
                      value={draft.carga_atual_pct}
                      onChange={(e) => setDraft({ ...draft, carga_atual_pct: e.target.value })} />
                  </label>
                  {simulation.receita > 0 ? (
                    <div className="mgmt-sim">
                      <p>CBS/IBS bruto: <b>{brl(simulation.bruta)}</b> · crédito das compras: <b>{brl(simulation.credito)}</b></p>
                      <p>Líquido estimado: <b>{brl(simulation.liquida)}</b> ({simulation.liquidaPctReceita}% da receita)</p>
                      <p>Carga atual estimada: <b>{brl(simulation.atual)}</b> · diferença: <b>{brl(simulation.delta)}</b> ({simulation.deltaPctReceita} p.p. da receita)</p>
                      <p className="note">Premissas editáveis, sem reduções de alíquota, regimes específicos nem transição. Não é apuração.</p>
                    </div>
                  ) : <p className="note">Informe a receita mensal para simular.</p>}
                </div>

                <div>
                  <h4>Checklist de preparação</h4>
                  <div className="mgmt-progress big" aria-hidden="true">
                    <div style={{ width: `${checklistProgress(draft).pct}%` }} />
                  </div>
                  <p className="note">{checklistProgress(draft).completed}/{checklistProgress(draft).total} concluídos</p>
                  {REFORM_CHECKLIST.map(([key, label], i) => (
                    <label key={key} className="mgmt-check" style={{ animationDelay: `${Math.min(i * 50, 300)}ms` }}>
                      <input
                        type="checkbox"
                        disabled={!canWrite}
                        checked={Boolean(draft.checklist[key])}
                        onChange={(e) => {const checked=e.target.checked;setDraft({
                          ...draft,
                          checklist: { ...draft.checklist, [key]: checked },
                        });if(checked)advanceFrom(e.currentTarget);}}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                  <label className="field"><span>Observações do plano</span>
                    <textarea rows="3" disabled={!canWrite} value={draft.observacoes}
                      onChange={(e) => setDraft({ ...draft, observacoes: e.target.value })} />
                  </label>
                </div>
              </div>

              <div className="inline-actions">
                <button className="primary" disabled={!canWrite || migrationMissing || busy} onClick={savePlan}>
                  <Save size={16} /> {busy ? 'Salvando...' : 'Salvar plano'}
                </button>
                <button className="secondary" onClick={copySummary}>
                  <Copy size={16} /> {copied ? 'Resumo copiado' : 'Copiar resumo para o cliente'}
                </button>
              </div>
              {!canWrite && <p className="note">Seu papel é somente leitura neste módulo.</p>}
              <details className="mgmt-summary">
                <summary>Ver o resumo que será copiado</summary>
                <pre>{reformClientSummary(selected, draft, simulation)}</pre>
              </details>
            </section>
          )}
        </>
      )}

      {tab === 'exportacoes' && (
        <section className="panel report-exports">
          <h3>Exportação de dados</h3>
          <p>Somente registros acessíveis ao usuário. CSV com proteção contra fórmula em célula de texto.</p>
          {datasets.map(([title, rows]) => (
            <div key={title} className="inline-actions">
              <button className="secondary" onClick={() => exportCSV(`meton-${title}.csv`, safeRows(rows))}>
                <FileDown size={17} /> {title} CSV
              </button>
              <button className="secondary" onClick={() => pdf(title, rows)}>
                <FileDown size={17} /> {title} PDF
              </button>
            </div>
          ))}
          <p className="note">Indicadores da carteira cadastrada, não de consulta automática aos sistemas governamentais.</p>
          <p className="note"><Landmark size={14} /> <Users size={14} /> Reforma e esforço exportam a mesma leitura das abas anteriores, sem número novo.</p>
        </section>
      )}
    </>
  );
}
