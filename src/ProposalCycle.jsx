import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from './supabase';
import { acceptanceLink, hashToken, logCommunication, newLinkToken, sendToClient } from './communication';
import {
  PROPOSAL_STATUS, PROPOSAL_TRANSITIONS, acceptanceMessage, canTransition,
  conversionPlan, exportMessage, followUpMessage, followUpPlan, funnelCounts, isBudgetProposal,
  normalizeSearch, proposalCode, proposalDisplayName, proposalKindLabel,
  todayInSaoPaulo, transitionLabel,
} from './proposalCycle';
import {
  AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, Copy, Link2,
  Mail, MessageCircle, RefreshCw, Search, Send, ShieldCheck, Sparkles,
} from 'lucide-react';

// Bloco 7 — ciclo comercial da proposta: funil, histórico com busca,
// status auditável (RPC), follow-up D+7/D+9 com log, aceite simples
// (manual ou link público com token em hash) e conversão idempotente
// para empresa (reuso) + serviços + checklist de entrada, sem gerar
// cobrança automática. Sem a migration do bloco, a tela avisa e mantém
// leitura, busca e preparação de mensagem; as ações de escrita ficam
// desligadas até aplicar a migration e publicar a função proposta-aceite.

const money = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtDate = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '—');
const fmtDateTime = (value) => (value ? new Date(value).toLocaleString('pt-BR') : '—');
const PAGE_SIZE = 50;

function rpcMissing(error) {
  return error && (error.code === 'PGRST202' || /Could not find the function|function .* does not exist/i.test(error.message || ''));
}

export default function ProposalCycle({
  org, data, session, canWrite, notify, showError, setPage, reload,
  currentProposal, onSelectProposal, signal,
}) {
  const [proposals, setProposals] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('todas');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(currentProposal?.id || '');
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [acceptedBy, setAcceptedBy] = useState('');
  const [contactId, setContactId] = useState('');
  const [freshLink, setFreshLink] = useState(null);
  const [periodicidade, setPeriodicidade] = useState('avulso');
  const [diaVencimento, setDiaVencimento] = useState(10);
  const [conversionResult, setConversionResult] = useState(null);
  const [convertCompanyId, setConvertCompanyId] = useState('');
  const [exportText, setExportText] = useState('');
  const [rpcUnavailable, setRpcUnavailable] = useState(false);
  const loadSeq = useRef(0);

  const missingTables = data.__missingTables || [];
  const migrationMissing = ['proposal_events', 'proposal_acceptance_links', 'onboarding_items']
    .some((t) => missingTables.includes(t));
  const actionsDisabled = migrationMissing || rpcUnavailable || !canWrite;
  const today = todayInSaoPaulo();
  const companies = data.companies || [];
  const companyName = useCallback(
    (id) => companies.find((c) => c.id === id)?.razao_social || 'Empresa não identificada',
    [companies],
  );
  const displayName = useCallback(
    (proposal) => proposalDisplayName(proposal, companies),
    [companies],
  );

  const loadPage = useCallback(async (from) => {
    if (!org) return;
    const seq = ++loadSeq.current;
    setLoading(true);
    // Sem filtro de status no servidor: o funil conta todas as carregadas e
    // o filtro/busca acontecem no cliente sobre o que já foi paginado.
    const query = supabase.from('proposals').select('*').eq('org_id', org)
      .order('created_at', { ascending: false }).range(from, from + PAGE_SIZE - 1);
    const { data: rows, error } = await query;
    if (seq !== loadSeq.current) return;
    setLoading(false);
    if (error) { showError('Falha ao carregar propostas: ' + error.message); return; }
    setProposals((old) => (from === 0 ? (rows || []) : [...old, ...(rows || [])]));
    setHasMore((rows || []).length === PAGE_SIZE);
  }, [org, showError]);

  useEffect(() => { loadPage(0); }, [loadPage, signal]);
  useEffect(() => {
    if (currentProposal?.id) setSelectedId(currentProposal.id);
  }, [currentProposal?.id]);

  const selected = useMemo(() => {
    const fromList = proposals.find((p) => p.id === selectedId);
    if (fromList) return fromList;
    if (currentProposal?.id === selectedId) return currentProposal;
    return proposals[0] || currentProposal || null;
  }, [proposals, selectedId, currentProposal]);

  useEffect(() => {
    setReason(''); setAcceptedBy(''); setFreshLink(null); setConversionResult(null); setConvertCompanyId('');
    setContactId('');
    if (!selected?.id || !org) { setItems([]); return; }
    let live = true;
    supabase.from('proposal_items').select('*').eq('org_id', org)
      .eq('proposal_id', selected.id).order('competence')
      .then(({ data: rows, error }) => {
        if (!live) return;
        if (error) showError('Falha ao carregar itens da proposta: ' + error.message);
        else setItems(rows || []);
      });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, org]);

  useEffect(() => {
    if (selected) setExportText(exportMessage({
      proposal: selected, companyName: displayName(selected),
      contactName: contact?.nome || selected.prospect_name,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, selected?.status]);
  const funnel = useMemo(() => funnelCounts(proposals), [proposals]);
  const funnelMax = Math.max(1, ...Object.values(funnel.counts));
  const followUps = useMemo(() => proposals
    .filter((p) => p.status === 'issued')
    .map((p) => ({ proposal: p, plan: followUpPlan(p, today) }))
    .sort((a, b) => (a.plan.daysToExpire ?? 999) - (b.plan.daysToExpire ?? 999)),
  [proposals, today]);
  const visible = useMemo(() => {
    const term = normalizeSearch(search);
    return proposals.filter((p) => {
      if (statusFilter !== 'todas' && p.status !== statusFilter) return false;
      if (!term) return true;
      return normalizeSearch(
        displayName(p) + ' ' + proposalKindLabel(p) + ' ' + proposalCode(p) + ' ' + (PROPOSAL_STATUS[p.status] || p.status),
      ).includes(term);
    });
  }, [proposals, search, statusFilter, displayName]);

  const contacts = useMemo(() => (data.contacts || [])
    .filter((c) => c.company_id === selected?.company_id && c.ativo !== false)
    .sort((a, b) => Number(b.principal || false) - Number(a.principal || false)
      || String(a.nome).localeCompare(String(b.nome))),
  [data.contacts, selected?.company_id]);
  const contact = contacts.find((c) => c.id === contactId) || contacts[0] || null;

  const activeLink = useMemo(() => (data.proposal_acceptance_links || [])
    .filter((l) => l.proposal_id === selected?.id && !l.revoked_at && !l.used_at)
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] || null,
  [data.proposal_acceptance_links, selected?.id]);

  const onboarding = useMemo(() => (data.onboarding_items || [])
    .filter((o) => o.proposal_id === selected?.id)
    .sort((a, b) => a.ordem - b.ordem),
  [data.onboarding_items, selected?.id]);
  const onboardingDone = onboarding.filter((o) => o.status !== 'pendente').length;
  const onboardingPct = onboarding.length ? Math.round(onboardingDone / onboarding.length * 100) : 0;

  const timeline = useMemo(() => {
    if (!selected?.id) return [];
    const events = (data.proposal_events || [])
      .filter((e) => e.proposal_id === selected.id)
      .map((e) => ({
        id: 'ev-' + e.id, at: e.created_at,
        label: e.event_type === 'status'
          ? 'Status: ' + (PROPOSAL_STATUS[e.from_status] || e.from_status || '—') + ' → ' + (PROPOSAL_STATUS[e.to_status] || e.to_status)
          : e.event_type === 'aceite' ? 'Aceite registrado'
            : e.event_type === 'aceite_link_gerado' ? 'Link de aceite gerado'
              : e.event_type === 'aceite_link_revogado' ? 'Link de aceite revogado'
                : e.event_type === 'conversao' ? 'Conversão para empresa/serviços/onboarding'
                  : e.event_type,
        note: e.note,
      }));
    const logs = (data.communication_log || [])
      .filter((l) => l.referencia_id === selected.id)
      .map((l) => ({
        id: 'log-' + l.id, at: l.created_at,
        label: (l.assunto || 'Envio ao cliente') + ' (' + l.canal + ')',
        note: l.destino || null,
      }));
    return [...events, ...logs].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }, [data.proposal_events, data.communication_log, selected?.id]);

  const plan = selected ? followUpPlan(selected, today) : null;
  const conversionCompany = companies.find((c) => c.id === (selected?.company_id || convertCompanyId)) || null;
  const conversion = useMemo(() => (selected ? conversionPlan({
    proposal: selected,
    company: conversionCompany,
    items,
    existingServices: data.client_services || [],
    existingOnboarding: data.onboarding_items || [],
    periodicidade, diaVencimento, todayISO: today,
  }) : null), [selected, conversionCompany, items, data.client_services, data.onboarding_items, periodicidade, diaVencimento, today]);

  async function guard(fn) {
    if (busy) return;
    setBusy(true);
    try { await fn(); } catch (e) {
      if (rpcMissing(e)) {
        setRpcUnavailable(true);
        showError('A migration do Bloco 7 ainda não foi aplicada neste banco: status, aceite e conversão ficam indisponíveis até aplicar 20261227070000_bloco7_ciclo_comercial.sql.');
      } else {
        showError(e.message || 'Não foi possível concluir.');
      }
    } finally { setBusy(false); }
  }

  async function refreshAll() {
    await loadPage(0);
    if (reload) await reload();
  }

  async function transition(toStatus) {
    if (!selected || actionsDisabled) return;
    if (!canTransition(selected.status, toStatus)) {
      showError('Mudança de status não permitida a partir de ' + (PROPOSAL_STATUS[selected.status] || selected.status) + '.');
      return;
    }
    if (toStatus === 'issued' && !window.confirm(
      'Emitir a proposta ' + proposalCode(selected) + ' de ' + money(selected.honorarios_total)
      + '? A validade passa a ser de 10 dias corridos a partir de hoje e a composição fica travada.')) return;
    if (toStatus === 'cancelled' && !window.confirm(
      'Cancelar a proposta ' + proposalCode(selected) + '? O histórico permanece, mas ela sai do funil ativo.')) return;
    await guard(async () => {
      const { data: updated, error } = await supabase.rpc('transition_proposal_status', {
        _proposal_id: selected.id,
        _to_status: toStatus,
        _reason: reason.trim() || null,
        _accepted_by_name: toStatus === 'accepted' ? (acceptedBy.trim() || null) : null,
      });
      if (error) throw error;
      notify(toStatus === 'issued'
        ? 'Proposta emitida. Validade até ' + fmtDate(updated?.expires_on) + '; follow-ups no 7º e no 9º dia.'
        : 'Status atualizado para ' + (PROPOSAL_STATUS[toStatus] || toStatus) + '.');
      setReason(''); setAcceptedBy('');
      await refreshAll();
    });
  }

  async function generateAcceptanceLink() {
    if (!selected || actionsDisabled) return;
    await guard(async () => {
      const token = newLinkToken();
      const tokenHash = await hashToken(token);
      const { data: link, error } = await supabase.rpc('create_proposal_acceptance_link', {
        _proposal_id: selected.id,
        _token_hash: tokenHash,
        _contact_id: contact?.id || null,
      });
      if (error) throw error;
      setFreshLink({ url: acceptanceLink(token), expiresAt: link?.expires_at });
      notify('Link de aceite gerado. Copie agora: ele não fica salvo e gerar outro revoga este.');
      await refreshAll();
    });
  }

  async function revokeAcceptanceLink() {
    if (!activeLink || actionsDisabled) return;
    if (!window.confirm('Revogar o link de aceite ativo? Quem tiver o link não consegue mais aceitar por ele.')) return;
    await guard(async () => {
      const { error } = await supabase.rpc('revoke_proposal_acceptance_link', { _link_id: activeLink.id });
      if (error) throw error;
      setFreshLink(null);
      notify('Link de aceite revogado.');
      await refreshAll();
    });
  }

  async function sendMessage(canal, mensagem, assunto, contexto) {
    const prospectDestino = isBudgetProposal(selected) ? (selected.prospect_contact || '') : '';
    if (!selected || (!contact && !prospectDestino)) {
      showError(isBudgetProposal(selected)
        ? 'Informe o contato (WhatsApp/e-mail) no orçamento ou cadastre um contato da empresa vinculada antes de enviar.'
        : 'Cadastre um contato ativo para a empresa em Coleta de documentos > Contatos antes de enviar.');
      return;
    }
    const destino = contact
      ? (canal === 'whatsapp' ? contact.telefone : contact.email)
      : prospectDestino;
    if (!destino) {
      showError(canal === 'whatsapp'
        ? 'O contato selecionado não tem WhatsApp cadastrado.'
        : 'O contato selecionado não tem e-mail cadastrado.');
      return;
    }
    await guard(async () => {
      const aviso = await sendToClient({
        org, companyId: selected.company_id, contactId: contact?.id || null,
        canal, destino, assunto, mensagem, contexto, referenciaId: selected.id,
      });
      notify(aviso || 'Mensagem aberta no aplicativo e registrada no log de envios. Confira e envie por lá; o sistema não envia sozinho.');
      if (reload) await reload();
    });
  }

  async function registerManualFollowUp() {
    if (!selected || !canWrite) return;
    await guard(async () => {
      const logError = await logCommunication({
        org, companyId: selected.company_id, contactId: contact?.id || null,
        canal: 'manual', destino: contact?.nome || selected.prospect_name || null,
        assunto: 'Follow-up da proposta ' + proposalCode(selected),
        mensagem: reason.trim() || 'Contato registrado manualmente pela equipe.',
        contexto: 'proposta_followup', referenciaId: selected.id,
      });
      if (logError) throw Error('Não foi possível registrar: ' + logError);
      setReason('');
      notify('Follow-up registrado no log de envios.');
      if (reload) await reload();
    });
  }

  async function convert() {
    if (!selected || actionsDisabled) return;
    if (conversion?.problems.length) { showError(conversion.problems[0]); return; }
    if (!window.confirm(
      'Converter a proposta ' + proposalCode(selected) + '? A empresa ' + (conversionCompany?.razao_social || displayName(selected))
      + ' é reutilizada (sem duplicar), serão criados ' + conversion.servicesToCreate + ' serviço(s) e '
      + conversion.onboardingToCreate + ' item(ns) de entrada. Nenhuma cobrança é gerada agora.')) return;
    await guard(async () => {
      const { data: result, error } = await supabase.rpc('convert_proposal', {
        _proposal_id: selected.id,
        _periodicidade: periodicidade,
        _dia_vencimento: diaVencimento,
        _company_id: conversionCompany?.id || null,
      });
      if (error) throw error;
      setConversionResult(result);
      notify(result?.already_converted
        ? 'Proposta já convertida: nada foi duplicado.'
        : 'Conversão concluída: serviços e checklist de entrada criados, sem gerar cobrança.');
      await refreshAll();
    });
  }

  async function toggleOnboarding(item) {
    if (!canWrite || busy) return;
    const next = item.status === 'pendente' ? 'concluida' : 'pendente';
    await guard(async () => {
      const { error } = await supabase.from('onboarding_items').update({
        status: next,
        concluida_em: next === 'concluida' ? new Date().toISOString() : null,
        concluida_por: next === 'concluida' ? (session?.user?.id || null) : null,
      }).eq('id', item.id).eq('org_id', org);
      if (error) throw error;
      if (reload) await reload();
    });
  }

  const followMessage = selected && plan
    ? followUpMessage({ proposal: selected, companyName: displayName(selected), contactName: contact?.nome || selected.prospect_name, stage: plan.stage })
    : '';
  const acceptMessage = selected && freshLink
    ? acceptanceMessage({ proposal: selected, companyName: displayName(selected), contactName: contact?.nome || selected.prospect_name, link: freshLink.url })
    : '';

  return <section className="panel proposal-cycle" aria-label="Ciclo comercial das propostas">
    <div className="panel-title">
      <div>
        <span className="eyebrow">CICLO COMERCIAL</span>
        <h3>Funil, follow-up, aceite e conversão</h3>
        <p className="muted">Da emissão ao cliente ativo: status com trilha, lembrete no 7º e no 9º dia, aceite simples e entrada organizada.</p>
      </div>
      <button type="button" className="icon-button" onClick={refreshAll} title="Atualizar ciclo comercial">
        <RefreshCw size={16} className={loading ? 'rotating' : ''} />
      </button>
    </div>

    {(migrationMissing || rpcUnavailable) && <div className="alert error" role="alert">
      <AlertTriangle size={17} /> A migration do Bloco 7 ainda não foi aplicada neste banco: funil, busca e preparação de mensagem funcionam, mas mudar status, gerar link de aceite e converter ficam desligados até aplicar <code>20261227070000_bloco7_ciclo_comercial.sql</code> e publicar a função <code>proposta-aceite</code>.
    </div>}
    {!canWrite && <p className="note">Seu perfil tem acesso somente à consulta neste módulo. Emitir, aceitar, converter e enviar follow-up exige perfil administrador ou analista aprovado.</p>}

    <div className="funnel" role="list" aria-label="Funil de propostas">
      {Object.keys(PROPOSAL_STATUS).map((status, index) => <button
        type="button" role="listitem" key={status}
        className={'funnel-card status-' + status + (statusFilter === status ? ' selected' : '')}
        style={{ animationDelay: Math.min(index * 0.05, 0.3) + 's' }}
        onClick={() => setStatusFilter(statusFilter === status ? 'todas' : status)}
        aria-pressed={statusFilter === status}
      >
        <span>{PROPOSAL_STATUS[status]}</span>
        <strong>{funnel.counts[status]}</strong>
        <small>{money(funnel.totals[status])}</small>
        <span className="funnel-bar"><span style={{ width: Math.round(funnel.counts[status] / funnelMax * 100) + '%' }} /></span>
      </button>)}
    </div>
    <p className="note">
      {proposals.length} proposta(s) carregada(s){hasMore ? ' — há mais no histórico, use “Carregar mais”' : ''}
      {funnel.conversionRate !== null ? ' · conversão aceita/(aceita+recusada): ' + Math.round(funnel.conversionRate * 100) + '%' : ''}
      {statusFilter !== 'todas' ? ' · filtro: ' + PROPOSAL_STATUS[statusFilter] + ' (toque de novo no card para limpar)' : ''}
    </p>

    {followUps.length > 0 && <div className="followup-queue">
      <h4><CalendarClock size={16} /> Follow-up das emitidas</h4>
      <div className="followup-list">
        {followUps.map(({ proposal, plan: p }, index) => <button
          type="button" key={proposal.id}
          className={'followup-card stage-' + p.stage + (selected?.id === proposal.id ? ' selected' : '')}
          style={{ animationDelay: Math.min(index * 0.05, 0.3) + 's' }}
          onClick={() => setSelectedId(proposal.id)}
        >
          <span className="followup-stage">{p.label}</span>
          <b>{displayName(proposal)}</b>
          <small>
            {proposalCode(proposal)} · {money(proposal.honorarios_total)} · válida até {fmtDate(p.expiresOn)}
            {p.daysToExpire !== null ? (p.daysToExpire < 0 ? ' · venceu há ' + Math.abs(p.daysToExpire) + ' dia(s)' : ' · faltam ' + p.daysToExpire + ' dia(s)') : ''}
          </small>
          <span className="followup-dots" aria-hidden="true">
            <span className={p.stage !== 'aguardando' ? 'done' : ''} title={'7º dia: ' + fmtDate(p.d7)} />
            <span className={['followup_9', 'vencida'].includes(p.stage) ? 'done' : ''} title={'9º dia: ' + fmtDate(p.d9)} />
            <span className={p.stage === 'vencida' ? 'done overdue' : ''} title={'Validade: ' + fmtDate(p.expiresOn)} />
          </span>
          <small>7º dia {fmtDate(p.d7)} · 9º dia {fmtDate(p.d9)}{p.estimated ? ' · emissão estimada pela validade' : ''}</small>
        </button>)}
      </div>
    </div>}

    <div className="list-controls proposal-history-controls">
      <label className="search"><Search size={16} />
        <input value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por empresa, código ou status" aria-label="Buscar propostas" />
      </label>
      <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filtrar por status">
        <option value="todas">Todos os status</option>
        {Object.entries(PROPOSAL_STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>

    {visible.length ? <div className="table-scroll"><table>
      <thead><tr><th>Empresa / cliente</th><th>Código</th><th>Criada</th><th>Validade</th><th>Status</th><th>Honorários</th><th></th></tr></thead>
      <tbody>{visible.map((p) => <tr key={p.id} className={selected?.id === p.id ? 'row-selected' : ''}>
        <td>{displayName(p)}<small>{proposalKindLabel(p)}</small>{p.converted_at ? <small>Convertida em {fmtDate(p.converted_at)}</small> : null}</td>
        <td>{proposalCode(p)}</td>
        <td>{fmtDate(p.created_at)}</td>
        <td>{fmtDate(p.expires_on)}</td>
        <td><span className={'proposal-pill status-' + p.status}>{PROPOSAL_STATUS[p.status] || p.status}</span></td>
        <td>{money(p.honorarios_total)}</td>
        <td><div className="inline-actions">
          <button type="button" onClick={() => setSelectedId(p.id)}>Ciclo</button>
          <button type="button" onClick={() => { setSelectedId(p.id); onSelectProposal?.(p); }}>Abrir composição</button>
        </div></td>
      </tr>)}</tbody>
    </table></div> : <p className="muted">{loading ? 'Carregando propostas…' : 'Nenhuma proposta neste filtro/busca.'}</p>}
    {hasMore && <button type="button" className="secondary" disabled={loading}
      onClick={() => loadPage(proposals.length)}>Carregar mais {PAGE_SIZE} propostas</button>}
    {(search || statusFilter !== 'todas') && hasMore && <p className="note">Busca e filtro olham as propostas já carregadas. Carregue mais para alcançar o histórico inteiro.</p>}

    {selected && <div className="cycle-detail" key={selected.id + selected.status}>
      <div className="panel-title">
        <div>
          <h4>{displayName(selected)} · {proposalCode(selected)}</h4>
          <p className="muted">{proposalKindLabel(selected)}{isBudgetProposal(selected) && selected.budget_total_inicial != null ? ' · total inicial ' + money(selected.budget_total_inicial) + (Number(selected.budget_mensalidade) > 0 ? ' · mensalidade ' + money(selected.budget_mensalidade) : '') : ''}</p>
          <p className="muted">
            {money(selected.honorarios_total)} · criada em {fmtDate(selected.created_at)}
            {selected.issued_at ? ' · emitida em ' + fmtDate(selected.issued_at) : ''}
            {' · válida até ' + fmtDate(selected.expires_on)}
            {selected.accepted_at ? ' · aceita em ' + fmtDate(selected.accepted_at)
              + (selected.accepted_by_name ? ' por ' + selected.accepted_by_name : '')
              + (selected.accepted_via ? ' (' + (selected.accepted_via === 'link' ? 'link' : 'manual') + ')' : '') : ''}
            {selected.converted_at ? ' · convertida em ' + fmtDate(selected.converted_at) : ''}
          </p>
        </div>
        <span className={'proposal-pill status-' + selected.status}>{PROPOSAL_STATUS[selected.status] || selected.status}</span>
      </div>

      <ol className="cycle-steps" aria-label="Etapas do ciclo">
        {['draft', 'issued', 'accepted'].map((step) => {
          const order = ['draft', 'review', 'issued', 'accepted'];
          const reached = order.indexOf(selected.status) >= order.indexOf(step)
            || (step === 'draft' && ['rejected', 'cancelled'].includes(selected.status));
          return <li key={step} className={reached ? 'done' : ''}>
            <span>{reached ? <CheckCircle2 size={15} /> : null}{PROPOSAL_STATUS[step]}</span>
          </li>;
        })}
        <li className={selected.converted_at ? 'done' : ''}>
          <span>{selected.converted_at ? <CheckCircle2 size={15} /> : null}Cliente ativo</span>
        </li>
      </ol>

      {canWrite && <div className="cycle-actions">
        <label className="field">{isBudgetProposal(selected) ? 'Contato (empresa vinculada ou prospecto)' : 'Contato da empresa'}
          <select value={contact?.id || ''} onChange={(e) => setContactId(e.target.value)} disabled={!contacts.length}>
            {!contacts.length && <option value="">Nenhum contato ativo cadastrado</option>}
            {contacts.map((c) => <option key={c.id} value={c.id}>
              {c.nome}{c.principal ? ' (principal)' : ''}{c.telefone ? ' · WhatsApp' : ''}{c.email ? ' · e-mail' : ''}
            </option>)}
          </select>
          {!contacts.length && <small>{isBudgetProposal(selected) && selected.prospect_contact ? 'Usando o contato informado no orçamento: ' + selected.prospect_contact : 'Cadastre em Coleta de documentos > Contatos para enviar follow-up e link de aceite sem digitar destino.'}</small>}
        </label>

        {(PROPOSAL_TRANSITIONS[selected.status] || []).length > 0 && <>
          {selected.status === 'issued' && <label className="field">Nome de quem aceitou (aceite manual)
            <input value={acceptedBy} onChange={(e) => setAcceptedBy(e.target.value)}
              placeholder="Ex.: Maria Silva, sócia-administradora" maxLength={160} />
          </label>}
          <label className="field">Motivo/observação (recusa, cancelamento ou registro manual)
            <input value={reason} onChange={(e) => setReason(e.target.value)}
              placeholder="Opcional; fica na trilha da proposta" maxLength={300} />
          </label>
          <div className="inline-actions cycle-transition-actions">
            {(PROPOSAL_TRANSITIONS[selected.status] || []).map((to) => <button
              type="button" key={to}
              className={to === 'issued' || to === 'accepted' ? 'primary' : 'secondary'}
              disabled={busy || actionsDisabled}
              onClick={() => transition(to)}
            >{transitionLabel(to)} <ArrowRight size={14} /></button>)}
          </div>
          {selected.status === 'accepted' && selected.converted_at
            && <p className="note">Proposta convertida não pode ser cancelada por aqui: cancele antes os serviços em Honorários.</p>}
        </>}

        <div className="cycle-box">
          <h5><Send size={15} /> Enviar arquivo + mensagem</h5>
          <p className="muted">Exporte o PDF (objetivo, sem cores) na composição/orçamento acima, anexe no WhatsApp ou e-mail e acompanhe com esta mensagem breve. Edite se quiser: nada é enviado automaticamente, o envio é seu.</p>
          <label className="field">Mensagem que acompanha o arquivo
            <textarea value={exportText} onChange={(e) => setExportText(e.target.value)} rows={4} maxLength={600} />
          </label>
          <div className="inline-actions">
            <button type="button" className="primary" disabled={busy || !(contact?.telefone || selected.prospect_contact)}
              onClick={() => sendMessage('whatsapp', exportText, 'Proposta ' + proposalCode(selected), 'proposta_exportacao')}>
              <MessageCircle size={15} /> Abrir no WhatsApp
            </button>
            <button type="button" className="secondary" disabled={busy || !(contact?.email || (selected.prospect_contact || '').includes('@'))}
              onClick={() => sendMessage('email', exportText, 'Proposta ' + proposalCode(selected) + ' — MetOn', 'proposta_exportacao')}>
              <Mail size={15} /> Abrir e-mail
            </button>
            <button type="button" className="secondary" onClick={async () => {
              try { await navigator.clipboard.writeText(exportText); notify('Mensagem copiada.'); }
              catch { showError('Não foi possível copiar. Selecione o texto manualmente.'); }
            }}><Copy size={15} /> Copiar mensagem</button>
          </div>
        </div>

        {selected.status === 'issued' && <div className="cycle-box">
          <h5><Send size={15} /> Follow-up {plan ? '· ' + plan.label : ''}</h5>
          <p className="muted">7º dia: {fmtDate(plan?.d7)} · 9º dia: {fmtDate(plan?.d9)} · validade: {fmtDate(plan?.expiresOn)}. A mensagem abre no WhatsApp/e-mail para você conferir e enviar; o sistema registra a preparação no log, não envia sozinho.</p>
          <p className="cycle-message">{followMessage}</p>
          <div className="inline-actions">
            <button type="button" className="primary" disabled={busy || !(contact?.telefone || selected.prospect_contact)}
              onClick={() => sendMessage('whatsapp', followMessage, 'Proposta ' + proposalCode(selected), 'proposta_followup')}>
              <MessageCircle size={15} /> Abrir no WhatsApp
            </button>
            <button type="button" className="secondary" disabled={busy || !(contact?.email || (selected.prospect_contact || '').includes('@'))}
              onClick={() => sendMessage('email', followMessage, 'Proposta ' + proposalCode(selected) + ' — MetOn', 'proposta_followup')}>
              <Mail size={15} /> Abrir e-mail
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={registerManualFollowUp}>
              Registrar contato manual
            </button>
          </div>
        </div>}

        {selected.status === 'issued' && <div className="cycle-box">
          <h5><Link2 size={15} /> Aceite simples por link</h5>
          <p className="muted">
            Link pessoal, de uso único, válido por até 7 dias e nunca além da validade da proposta.
            No banco fica só o hash do token. É um aceite simples com registro de nome, data e IP —
            <b> não é assinatura eletrônica qualificada (ICP-Brasil)</b>; peça contrato/assinatura formal quando precisar de prova reforçada.
          </p>
          {activeLink && !freshLink && <p className="note">Há um link ativo até {fmtDateTime(activeLink.expires_at)}. O endereço não fica salvo: se perdeu, gere outro (o anterior é revogado).</p>}
          {freshLink && <div className="coleta-freshlink coleta-pop">
            <label>Link do cliente (copie agora, não fica salvo)
              <input readOnly value={freshLink.url} onFocus={(e) => e.target.select()} />
            </label>
            <small>Válido até {fmtDateTime(freshLink.expiresAt)}.</small>
            <div className="inline-actions">
              <button type="button" className="secondary" onClick={async () => {
                try { await navigator.clipboard.writeText(freshLink.url); notify('Link de aceite copiado.'); }
                catch { showError('Não foi possível copiar. Selecione o link manualmente.'); }
              }}><Copy size={15} /> Copiar link</button>
              <button type="button" className="primary" disabled={busy || !(contact?.telefone || selected.prospect_contact)}
                onClick={() => sendMessage('whatsapp', acceptMessage, 'Aceite da proposta ' + proposalCode(selected), 'proposta_aceite')}>
                <MessageCircle size={15} /> Enviar no WhatsApp
              </button>
              <button type="button" className="secondary" disabled={busy || !(contact?.email || (selected.prospect_contact || '').includes('@'))}
                onClick={() => sendMessage('email', acceptMessage, 'Aceite da proposta ' + proposalCode(selected) + ' — MetOn', 'proposta_aceite')}>
                <Mail size={15} /> Enviar por e-mail
              </button>
            </div>
          </div>}
          <div className="inline-actions">
            <button type="button" className="secondary" disabled={busy || actionsDisabled} onClick={generateAcceptanceLink}>
              <Sparkles size={15} /> {activeLink ? 'Gerar link novo (revoga o atual)' : 'Gerar link de aceite'}
            </button>
            {activeLink && <button type="button" className="secondary" disabled={busy || actionsDisabled} onClick={revokeAcceptanceLink}>
              Revogar link ativo
            </button>}
          </div>
        </div>}

        {selected.status === 'accepted' && <div className="cycle-box">
          <h5><ShieldCheck size={15} /> Conversão para cliente ativo</h5>
          {isBudgetProposal(selected) && !selected.company_id && <label className="field">Empresa cadastrada para vincular na conversão
            <select value={convertCompanyId} onChange={(e) => setConvertCompanyId(e.target.value)}>
              <option value="">Selecione a empresa (cadastre antes, se ainda não existe)</option>
              {companies.filter((c) => c.status === 'ativa' && !c.is_demo).map((c) => (
                <option key={c.id} value={c.id}>{c.razao_social} · {c.cnpj}</option>
              ))}
            </select>
            <small>Nenhuma empresa é criada automaticamente: abertura aceita vira cliente quando a empresa existir no cadastro.</small>
          </label>}
          {conversion?.problems.length > 0
            ? <div className="alert error" role="alert"><AlertTriangle size={16} /> {conversion.problems.join(' ')}</div>
            : <>
              <p className="muted">
                A empresa <b>{conversionCompany?.razao_social || 'selecionada'}</b> é reutilizada
                (único por CNPJ, sem duplicar). Serão criados {conversion.servicesToCreate} serviço(s) novo(s)
                {conversion.services.some((s) => s.existing) ? ' (' + conversion.services.filter((s) => s.existing).length + ' já existe(m) e não duplica(m))' : ''}
                {' '}e {conversion.onboardingToCreate} item(ns) de entrada.
                <b> Nenhuma cobrança é gerada agora</b>: revise em Honorários e gere a competência quando quiser.
              </p>
              <ul className="conversion-services">
                {conversion.services.map((s) => <li key={s.declaration_code} className={s.existing ? 'done' : ''}>
                  <span>{s.existing ? <CheckCircle2 size={15} /> : null}{s.descricao}</span>
                  <b>{money(s.valor)}</b>
                </li>)}
              </ul>
              <div className="form-grid">
                <label className="field">Periodicidade dos serviços
                  <select value={periodicidade} onChange={(e) => setPeriodicidade(e.target.value)}>
                    <option value="avulso">Avulso (sem geração automática)</option>
                    <option value="mensal">Mensal</option>
                    <option value="trimestral">Trimestral</option>
                    <option value="anual">Anual</option>
                  </select>
                  <small>Avulso é o padrão honesto para regularização: não entra na geração mensal de cobranças.</small>
                </label>
                <label className="field">Dia de vencimento
                  <input type="number" min="1" max="31" value={diaVencimento}
                    onChange={(e) => setDiaVencimento(Math.min(31, Math.max(1, Number(e.target.value) || 10)))} />
                </label>
              </div>
              <div className="inline-actions">
                <button type="button" className="primary" disabled={busy || actionsDisabled} onClick={convert}>
                  {selected.converted_at ? 'Converter de novo (não duplica)' : 'Converter proposta'}
                </button>
                <button type="button" className="secondary" onClick={() => setPage('fees')}>Abrir Honorários</button>
                <button type="button" className="secondary" onClick={() => setPage('coleta')}>Abrir Coleta de documentos</button>
              </div>
              {conversionResult && <p className="proposal-saved" role="status">
                <CheckCircle2 size={16} /> {conversionResult.already_converted
                  ? 'Já estava convertida; serviços e checklist foram reaproveitados sem duplicar.'
                  : 'Convertida: ' + conversionResult.services_created + ' serviço(s) e '
                    + conversionResult.onboarding_created + ' item(ns) de entrada criados. Nenhuma cobrança gerada.'}
              </p>}
            </>}
        </div>}
      </div>}

      {onboarding.length > 0 && <div className="cycle-box onboarding-box">
        <h5>Checklist de entrada · {onboardingDone} de {onboarding.length} concluído(s)</h5>
        <div className="coleta-progress" role="progressbar" aria-valuenow={onboardingPct}
          aria-valuemin="0" aria-valuemax="100" aria-label="Progresso da entrada do cliente">
          <div style={{ width: onboardingPct + '%' }} />
        </div>
        <ul className="coleta-checklist onboarding-list">
          {onboarding.map((item, index) => <li key={item.id}
            className={item.status !== 'pendente' ? 'done' : ''}
            style={{ animationDelay: Math.min(index * 0.04, 0.28) + 's' }}>
            <span>
              {item.status === 'concluida' ? <CheckCircle2 size={15} /> : null}
              <span><b>{item.titulo}</b><small>{item.descricao} Prazo: {fmtDate(item.prazo)}{item.status === 'dispensada' ? ' · dispensado' : ''}</small></span>
            </span>
            {canWrite && <button type="button" className="secondary coleta-mini" disabled={busy}
              onClick={() => toggleOnboarding(item)}>
              {item.status === 'pendente' ? 'Concluir' : 'Reabrir'}
            </button>}
          </li>)}
        </ul>
      </div>}

      {timeline.length > 0 && <div className="cycle-box">
        <h5>Linha do tempo</h5>
        <ol className="cycle-timeline">
          {timeline.map((entry, index) => <li key={entry.id}
            style={{ animationDelay: Math.min(index * 0.04, 0.28) + 's' }}>
            <span className="cycle-timeline-dot" aria-hidden="true" />
            <div><b>{entry.label}</b><small>{fmtDateTime(entry.at)}{entry.note ? ' · ' + entry.note : ''}</small></div>
          </li>)}
        </ol>
      </div>}
    </div>}
  </section>;
}
