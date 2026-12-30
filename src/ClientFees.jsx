import React, { useMemo, useState } from 'react';
import {advanceIntoTabContent} from './guidedFlow.js';
import { supabase } from './supabase';
import { logCommunication } from './communication';
import { statusLabel } from './utils';
import {
  competenciaAtual, competenciaLabel, planGeneration, pixPayload, pixTxid,
  lateAmount, dunningStage, parseStatement, matchStatement,
} from './billing';

// Bloco 6 — honorários de verdade: geração da competência a partir dos
// serviços, PIX copia-e-cola com a chave da configuração do escritório
// (fora do código), régua de inadimplência, baixa em lote e semi-automática
// por extrato, e emissão de boleto/PIX via gateway quando configurado.
// Sem a migration do bloco, a tela avisa e mantém o cadastro manual atual.

const catalog = [
  'Contabilidade mensal', 'Escrituração fiscal', 'Departamento pessoal',
  'Abertura empresarial', 'Alteração contratual', 'Baixa empresarial',
  'Regularização fiscal', 'Certidões', 'Planejamento tributário',
  'BPO financeiro', 'Controladoria', 'Declarações', 'Serviço avulso',
];
const brl = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const date = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '—');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FORMAS = [['pix', 'PIX'], ['boleto', 'Boleto'], ['transferencia', 'Transferência'], ['cartao', 'Cartão'], ['dinheiro', 'Dinheiro'], ['outro', 'Outro']];

export default function ClientFees({ data, org, role, canWrite, reload, notify, showError }) {
  const [tab, setTab] = useState('fee_charges');
  const [company, setCompany] = useState('');
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState(null);
  const [section, setSection] = useState('cadastro');
  const [selectedCompanies, setSelectedCompanies] = useState([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [competencia, setCompetencia] = useState('');
  const [selectedCharges, setSelectedCharges] = useState([]);
  const [baixa, setBaixa] = useState(null);
  const [statementText, setStatementText] = useState('');
  const [matches, setMatches] = useState(null);
  const [matchSelection, setMatchSelection] = useState([]);

  const companies = data.companies || [];
  const name = (id) => companies.find((c) => c.id === id)?.razao_social || 'Empresa';
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  const comp = competencia || competenciaAtual(today);
  const migrationMissing = (data.__missingTables || []).includes('billing_settings');
  const settings = (data.billing_settings || [])[0] || null;
  const isAdmin = role === 'admin';

  const rows = (data[tab] || []).filter((r) => !company || r.company_id === company);
  const fees = (data.fee_charges || []).filter((r) => !company || r.company_id === company);
  const scopeIds = selectedCompanies.length ? selectedCompanies : companies.map((c) => c.id);
  const scopeFees = (data.fee_charges || []).filter(
    (r) => scopeIds.includes(r.company_id) && (!from || r.vencimento >= from) && (!to || r.vencimento <= to));
  const scopeServices = (data.client_services || []).filter((r) => scopeIds.includes(r.company_id) && r.ativo);
  const history = (data.financial_history || [])
    .filter((r) => scopeIds.includes(r.company_id) && (!from || r.occurred_at.slice(0, 10) >= from) && (!to || r.occurred_at.slice(0, 10) <= to))
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  const totals = useMemo(() => ({
    receivable: scopeFees.filter((x) => x.status === 'pendente').reduce((s, x) => s + Number(x.valor), 0),
    overdue: scopeFees.filter((x) => x.status === 'pendente' && x.vencimento < today).reduce((s, x) => s + Number(x.valor), 0),
    received: scopeFees.filter((x) => x.status === 'pago').reduce((s, x) => s + Number(x.valor_pago ?? x.valor), 0),
    canceled: scopeFees.filter((x) => x.status === 'cancelado').reduce((s, x) => s + Number(x.valor), 0),
    count: scopeFees.length,
    activeServices: scopeServices.length,
    serviceValues: Object.fromEntries(['mensal', 'trimestral', 'anual', 'avulso'].map((p) => [
      p, scopeServices.filter((x) => x.periodicidade === p).reduce((s, x) => s + Number(x.valor), 0)])),
  }), [scopeFees, scopeServices, today]);

  const plan = useMemo(() => planGeneration({
    services: data.client_services || [], charges: data.fee_charges || [], companies, competencia: comp,
  }), [data.client_services, data.fee_charges, companies, comp]);

  const regua = useMemo(() => {
    const lastContact = new Map();
    for (const log of data.communication_log || []) {
      if (log.contexto !== 'honorarios' || !log.referencia_id) continue;
      const prev = lastContact.get(log.referencia_id);
      if (!prev || log.created_at > prev) lastContact.set(log.referencia_id, log.created_at);
    }
    return (data.fee_charges || [])
      .filter((c) => c.status === 'pendente')
      .map((charge) => ({
        charge, stage: dunningStage(charge, today),
        late: lateAmount(charge, settings, today), lastContact: lastContact.get(charge.id),
      }))
      .filter((x) => x.stage)
      .sort((a, b) => b.late.diasAtraso - a.late.diasAtraso || a.charge.vencimento.localeCompare(b.charge.vencimento));
  }, [data.fee_charges, data.communication_log, settings, today]);

  const reguaFaixas = useMemo(() => {
    const labels = {
      a_vencer: 'A vencer (3 dias)', vence_hoje: 'Vence hoje', atraso_1_5: '1–5 dias',
      atraso_6_15: '6–15 dias', atraso_16_30: '16–30 dias', atraso_31_mais: '31+ dias',
    };
    return Object.keys(labels).map((faixa) => {
      const items = regua.filter((x) => x.stage.faixa === faixa);
      return { faixa, label: labels[faixa], count: items.length, total: items.reduce((s, x) => s + x.late.total, 0) };
    });
  }, [regua]);
  const reguaMax = Math.max(1, ...reguaFaixas.map((f) => f.total));

  function pixFor(charge, valor) {
    if (!settings?.pix_chave) return '';
    return pixPayload({
      chave: settings.pix_chave, nome: settings.pix_nome || 'METON',
      cidade: settings.pix_cidade || 'ANAPOLIS', valor, txid: pixTxid(charge.id),
    });
  }
  async function copyText(text, okMessage) {
    try { await navigator.clipboard.writeText(text); notify(okMessage); }
    catch { showError('Não foi possível copiar. Selecione o texto manualmente.'); }
  }

  async function save(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const v = Object.fromEntries(new FormData(e.currentTarget));
      if (!v.company_id) throw Error('Selecione o cliente.');
      if (!String(v.valor || '').trim() || !Number.isFinite(Number(v.valor)) || Number(v.valor) < 0)
        throw Error('Informe um valor válido.');
      const payload = { org_id: org, company_id: v.company_id };
      if (tab === 'client_services') {
        if (!v.descricao?.trim()) throw Error('Informe a descrição.');
        Object.assign(payload, {
          servico: v.servico, descricao: v.descricao, valor: Number(v.valor),
          periodicidade: v.periodicidade, ativo: v.ativo === 'on',
        });
        if (!migrationMissing) {
          payload.dia_vencimento = Math.min(31, Math.max(1, Number(v.dia_vencimento) || 10));
          payload.mes_referencia = v.mes_referencia ? Number(v.mes_referencia) : null;
        }
      } else {
        if (!v.descricao?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(v.vencimento || '') ||
            !['pendente', 'pago', 'cancelado'].includes(v.status))
          throw Error('Preencha descrição, vencimento e situação válidos.');
        Object.assign(payload, {
          descricao: v.descricao, valor: Number(v.valor), vencimento: v.vencimento, status: v.status,
        });
        if (!migrationMissing && v.status === 'pago') {
          payload.pago_em = v.pago_em || today;
          payload.valor_pago = v.valor_pago ? Number(v.valor_pago) : Number(v.valor);
          payload.forma_pagamento = v.forma_pagamento || 'pix';
        }
      }
      const q = edit.id
        ? supabase.from(tab).update(payload).eq('id', edit.id).eq('org_id', org)
        : supabase.from(tab).insert(payload);
      const { data: saved, error: saveError } = await q.select('*').maybeSingle();
      if (saveError) throw saveError;
      if (!saved) throw Error('Nenhum registro foi alterado. Confira suas permissões e atualize a página.');
      setEdit(null); notify('Registro salvo.'); await reload();
    } catch (err) { setError(err.message || 'Não foi possível salvar o registro.'); }
    finally { setBusy(false); }
  }

  async function generateCharges() {
    if (busy || !plan.create.length) return;
    setBusy(true); setError('');
    try {
      const payloads = plan.create.map((x) => ({ org_id: org, ...x.payload }));
      const { data: inserted, error: insertError } = await supabase
        .from('fee_charges').insert(payloads).select('id');
      if (insertError) {
        if (insertError.code === '23505') {
          await reload();
          throw Error('Parte das cobranças já existia (geração simultânea). A lista foi atualizada; confira antes de gerar de novo.');
        }
        throw insertError;
      }
      notify(`${inserted?.length || payloads.length} cobrança(s) gerada(s) para ${competenciaLabel(comp)}.`);
      await reload();
    } catch (err) { setError(err.message || 'Não foi possível gerar as cobranças.'); }
    finally { setBusy(false); }
  }

  async function confirmBaixa(e) {
    e.preventDefault();
    if (busy || !baixa?.charges?.length) return;
    setBusy(true); setError('');
    try {
      const v = Object.fromEntries(new FormData(e.currentTarget));
      let done = 0;
      for (const item of baixa.charges) {
        const charge = item.charge || item;
        const { data: updated, error: updateError } = await supabase
          .from('fee_charges')
          .update({
            status: 'pago', pago_em: item.pagoEm || v.pago_em || today,
            valor_pago: item.valorPago ?? charge.valor, forma_pagamento: v.forma_pagamento || 'pix',
          })
          .eq('id', charge.id).eq('org_id', org).eq('status', 'pendente')
          .select('id').maybeSingle();
        if (updateError) throw updateError;
        if (updated) done++;
      }
      setBaixa(null); setSelectedCharges([]); setMatches(null); setMatchSelection([]);
      notify(`${done} baixa(s) registrada(s).`);
      await reload();
    } catch (err) { setError(err.message || 'Não foi possível registrar a baixa.'); }
    finally { setBusy(false); }
  }

  function analyzeStatement() {
    const entries = parseStatement(statementText);
    if (!entries.length) {
      setError('Nenhum lançamento de crédito foi reconhecido no texto. Cole linhas do extrato ou um CSV com data, descrição e valor.');
      return;
    }
    setError('');
    const result = matchStatement(entries, data.fee_charges || [], companies, settings, today);
    setMatches(result);
    setMatchSelection(result.map((m, i) => (m.sugestao ? i : null)).filter((i) => i !== null));
  }

  async function emitGateway(charge, billingType) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const { data: result, error: fnError } = await supabase.functions.invoke('emitir-cobranca', {
        body: { charge_id: charge.id, billing_type: billingType },
      });
      if (fnError) {
        let detail = fnError.message;
        try { const body = await fnError.context?.json(); if (body?.error) detail = body.error; } catch { /* padrão */ }
        throw Error(detail || 'Falha ao emitir no gateway.');
      }
      if (result?.error) throw Error(result.error);
      notify(billingType === 'PIX' ? 'PIX do gateway emitido.' : 'Boleto emitido no gateway.');
      await reload();
    } catch (err) { setError(err.message || 'Falha ao emitir no gateway.'); }
    finally { setBusy(false); }
  }

  async function saveSettings(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const v = Object.fromEntries(new FormData(e.currentTarget));
      const { error: upsertError } = await supabase.from('billing_settings').upsert({
        org_id: org,
        pix_chave: v.pix_chave?.trim() || null,
        pix_nome: v.pix_nome?.trim() || null,
        pix_cidade: v.pix_cidade?.trim() || null,
        multa_percentual: Number(v.multa_percentual ?? 2),
        juros_mensal_percentual: Number(v.juros_mensal_percentual ?? 1),
        gateway_provedor: v.gateway_provedor || 'nenhum',
        gateway_ativo: v.gateway_ativo === 'on',
      }, { onConflict: 'org_id' });
      if (upsertError) throw upsertError;
      notify('Configuração de cobrança salva.');
      await reload();
    } catch (err) { setError(err.message || 'Não foi possível salvar a configuração.'); }
    finally { setBusy(false); }
  }

  function contact(r) {
    const c = companies.find((x) => x.id === r.company_id) || {};
    const isFee = Boolean(r.vencimento);
    const late = isFee ? lateAmount(r, settings, today) : null;
    const valorCobrado = late && late.diasAtraso > 0 ? late.total : Number(r.valor);
    const copiaCola = isFee ? r.pix_copia_cola || pixFor(r, valorCobrado) : '';
    let text;
    if (isFee) {
      text = 'Olá! Tudo bem? ' +
        (r.vencimento < today ? 'Identificamos que os honorários referentes a ' : 'Passando para lembrar dos honorários referentes a ') +
        r.descricao + ', no valor de ' + brl(r.valor) + ', com vencimento em ' + date(r.vencimento) + '. ';
      if (late.diasAtraso > 0)
        text += `Com multa de ${brl(late.multa)} e juros de ${brl(late.juros)} (${late.diasAtraso} dia(s) de atraso), o total atualizado é ${brl(late.total)}. `;
      if (r.link_boleto) text += 'Boleto para pagamento: ' + r.link_boleto + ' ';
      if (copiaCola) text += 'PIX copia-e-cola (valor exato): ' + copiaCola + ' ';
      else if (settings?.pix_chave) text += 'PIX para pagamento: ' + settings.pix_chave + '. ';
      text += 'Caso já tenha realizado o pagamento, desconsidere este aviso. Estamos à disposição.';
    } else {
      text = 'Olá! Tudo bem? Estamos encaminhando a cobrança referente ao serviço ' + r.servico +
        (r.descricao ? ' — ' + r.descricao : '') + ', no valor de ' + brl(r.valor) +
        ', com periodicidade ' + r.periodicidade + '. ' +
        (settings?.pix_chave ? 'PIX para pagamento: ' + settings.pix_chave + '. ' : '') +
        'Se precisar de informações adicionais, estamos à disposição.';
    }
    const ct =
      (data.contacts || []).find((x) => x.company_id === r.company_id && x.ativo !== false && x.recebe_cobranca) ||
      (data.contacts || []).find((x) => x.company_id === r.company_id && x.ativo !== false && x.principal);
    setMessage({
      subject: isFee ? 'Honorários — ' + r.descricao : 'Cobrança de serviço — ' + r.servico,
      text, companyId: r.company_id, contactId: ct?.id || null, referenciaId: r.id,
      phone: ct?.telefone || c.telefone || '', email: ct?.email || c.email_cadastral || '',
    });
  }

  function reportRows() {
    return [
      ['Indicador', 'Valor'],
      ['Escopo', selectedCompanies.length ? selectedCompanies.map(name).join(' | ') : 'Todos os clientes'],
      ['Período', from || 'Início não definido', to || 'Fim não definido'],
      ['Quantidade de cobranças', totals.count],
      ['A receber', brl(totals.receivable)],
      ['Em atraso', brl(totals.overdue)],
      ['Recebido (valor_pago quando houver)', brl(totals.received)],
      ['Cancelado', brl(totals.canceled)],
      ['Serviços ativos', totals.activeServices],
      ['Serviços mensais', brl(totals.serviceValues.mensal)],
      ['Serviços trimestrais', brl(totals.serviceValues.trimestral)],
      ['Serviços anuais', brl(totals.serviceValues.anual)],
      ['Serviços avulsos', brl(totals.serviceValues.avulso)],
      [],
      ['Data do evento', 'Cliente', 'Evento', 'Descrição', 'Valor', 'Vencimento', 'Status anterior', 'Status novo'],
      ...history.map((h) => [
        new Date(h.occurred_at).toLocaleString('pt-BR'), name(h.company_id), h.event_type,
        h.descricao, brl(h.valor), date(h.vencimento), h.status_anterior || '', h.status_novo || '',
      ]),
    ];
  }
  function exportCsv() {
    const csv = reportRows().map((row) => row.map((v) => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(';')).join('\r\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'meton-relatorio-financeiro.csv'; a.click();
    URL.revokeObjectURL(url);
  }
  function exportPdf() {
    const w = window.open('', '_blank');
    if (!w) { showError('Permita abrir a janela do relatório.'); return; }
    const rowsPdf = reportRows();
    w.opener = null;
    w.document.write(
      '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Relatório financeiro MetOn</title>' +
      '<style>body{font:12px Arial;color:#18352a;padding:20px}h1{color:#176b45}table{border-collapse:collapse;width:100%;margin:16px 0}td,th{border:1px solid #bbb;padding:6px;text-align:left}tr:nth-child(even){background:#f2f6f3}@media print{button{display:none}}</style>' +
      '<h1>MetOn Fiscal Inteligente</h1><h2>Relatório gerencial financeiro</h2><p>Emitido em ' +
      esc(new Date().toLocaleString('pt-BR')) + '</p><p>Escopo: ' +
      esc(selectedCompanies.length ? selectedCompanies.map(name).join(', ') : 'Todos os clientes') +
      '</p><p>Período: ' + esc(from || 'Não definido') + ' a ' + esc(to || 'Não definido') + '</p><table>' +
      rowsPdf.map((r, i) => '<tr>' + r.map((v) => (i === 0 || i === 9 ? '<th>' + esc(v) + '</th>' : '<td>' + esc(v) + '</td>')).join('') + '</tr>').join('') +
      '</table><p>Recebimentos consideram o status atual e o valor_pago quando houver.</p>' +
      '<button onclick="window.print()">Imprimir / salvar PDF</button></html>');
    w.document.close();
  }

  const sectionButtons = [
    ['cadastro', 'Cadastros e geração'],
    ['regua', `Régua de cobrança${regua.length ? ` (${regua.length})` : ''}`],
    ['baixa', 'Baixa por extrato'],
    ['config', 'Configuração'],
    ['history', 'Histórico financeiro'],
    ['reports', 'Relatórios gerenciais'],
  ];

  return (
    <>
      <div className="section-head">
        <div>
          <span className="eyebrow">RELACIONAMENTO E RECEBÍVEIS</span>
          <h2>Honorários e serviços</h2>
          <p>Geração mensal, PIX copia-e-cola, régua de inadimplência e baixa.</p>
        </div>
      </div>
      <div className="coleta-tabs" role="tablist" aria-label="Seções de honorários">
        {sectionButtons.map(([key, label]) => (
          <button key={key} role="tab" aria-selected={section === key} className={section === key ? 'primary' : 'secondary'} onClick={(e) => {setSection(key);advanceIntoTabContent(e.currentTarget);}}>{label}</button>
        ))}
      </div>
      {migrationMissing && (
        <p className="note" role="status">
          A migration do Bloco 6 ainda não foi aplicada: geração automática, baixa completa, PIX
          copia-e-cola e configuração de cobrança ficam disponíveis depois dela. O cadastro manual
          abaixo continua funcionando.
        </p>
      )}
      {!migrationMissing && !settings?.pix_chave && (
        <p className="note" role="status">
          Chave PIX ainda não configurada: preencha em <b>Configuração</b> para as mensagens saírem
          com PIX copia-e-cola. Sem isso, a cobrança sai sem dados de pagamento.
        </p>
      )}
      {error && section !== 'cadastro' && <p role="alert" className="alert error">{error}</p>}

      {section === 'cadastro' && (
        <>
          <div className="form-grid">
            {[
              ['A receber', fees.filter((x) => x.status === 'pendente')],
              ['Em atraso', fees.filter((x) => x.status === 'pendente' && x.vencimento < today)],
              ['Recebidos', fees.filter((x) => x.status === 'pago')],
            ].map(([label, list]) => (
              <div className="panel fee-card" key={label}>
                <small>{label}</small>
                <h3>{brl(list.reduce((s, x) => s + Number(label === 'Recebidos' ? x.valor_pago ?? x.valor : x.valor), 0))}</h3>
              </div>
            ))}
          </div>

          {!migrationMissing && (
            <div className="panel">
              <div className="panel-title">
                <div>
                  <h3>Gerar cobranças da competência</h3>
                  <p>Serviços ativos geram a cobrança do mês (trimestral/anual no mês de referência; avulso é manual). Gerar de novo não duplica.</p>
                </div>
                <label>Competência{' '}
                  <input type="month" value={comp} onChange={(e) => setCompetencia(e.target.value)} />
                </label>
              </div>
              <p>
                <b>{plan.create.length}</b> cobrança(s) a gerar para {competenciaLabel(comp)},
                total {brl(plan.create.reduce((s, x) => s + x.payload.valor, 0))}
                {plan.skipped.length ? ` · ${plan.skipped.length} fora da geração` : ''}.
              </p>
              {plan.create.length > 0 && (
                <div className="table-scroll">
                  <table>
                    <thead><tr><th>Cliente</th><th>Serviço</th><th>Valor</th><th>Vencimento</th></tr></thead>
                    <tbody>
                      {plan.create.map((x) => (
                        <tr key={x.service.id}>
                          <td>{name(x.payload.company_id)}</td>
                          <td>{x.payload.descricao}</td>
                          <td>{brl(x.payload.valor)}</td>
                          <td>{date(x.payload.vencimento)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {plan.skipped.length > 0 && (
                <ul className="fee-skipped">
                  {plan.skipped.map((x) => (
                    <li key={x.service.id}>{name(x.service.company_id)} — {x.service.servico}: {x.reason}</li>
                  ))}
                </ul>
              )}
              {canWrite && (
                <button className="primary" disabled={busy || !plan.create.length} onClick={generateCharges}>
                  {busy ? 'Gerando...' : `Gerar ${plan.create.length} cobrança(s) de ${competenciaLabel(comp)}`}
                </button>
              )}
            </div>
          )}

          <div className="panel">
            <div className="panel-title">
              <div>
                <h3>Recebimento via PIX</h3>
                <p>{settings?.pix_chave
                  ? `Chave configurada: ${settings.pix_chave}${settings.pix_nome ? ` · ${settings.pix_nome}` : ''}`
                  : 'Chave PIX não configurada (aba Configuração).'}</p>
              </div>
              {settings?.pix_chave && (
                <button className="secondary" onClick={() => copyText(settings.pix_chave, 'Chave PIX copiada.')}>Copiar chave</button>
              )}
            </div>
            <div className="list-controls multi">
              <span className="coleta-tabs fee-tabs" role="tablist" aria-label="Honorários ou serviços">
              {[['fee_charges', 'Honorários'], ['client_services', 'Serviços']].map(([k, l]) => (
                <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'primary' : 'secondary'}
                  onClick={() => { setTab(k); setEdit(null); setSelectedCharges([]); }}>{l}</button>
              ))}
              </span>
              <select value={company} onChange={(e) => setCompany(e.target.value)}>
                <option value="">Todos os clientes</option>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.razao_social}</option>)}
              </select>
              {canWrite && tab === 'fee_charges' && !migrationMissing && selectedCharges.length > 0 && (
                <button className="primary"
                  onClick={() => setBaixa({ charges: rows.filter((r) => selectedCharges.includes(r.id)) })}>
                  Dar baixa em {selectedCharges.length} selecionada(s)
                </button>
              )}
              {canWrite && (
                <button className="primary" onClick={() => { setError(''); setEdit({ company_id: company }); }}>
                  Novo registro
                </button>
              )}
            </div>
            {error && <p role="alert" className="alert error">{error}</p>}
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    {tab === 'fee_charges' && canWrite && !migrationMissing && <th aria-label="Selecionar" />}
                    <th>Cliente</th><th>Descrição</th><th>Valor</th>
                    <th>Vencimento / periodicidade</th><th>Situação</th><th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const late = tab === 'fee_charges' ? lateAmount(r, settings, today) : null;
                    const copiaCola = tab === 'fee_charges' && r.status === 'pendente'
                      ? r.pix_copia_cola || pixFor(r, late.diasAtraso > 0 ? late.total : r.valor) : '';
                    return (
                      <tr key={r.id}>
                        {tab === 'fee_charges' && canWrite && !migrationMissing && (
                          <td>{r.status === 'pendente' && (
                            <input type="checkbox" aria-label={`Selecionar cobrança de ${name(r.company_id)}`}
                              checked={selectedCharges.includes(r.id)}
                              onChange={(e) => setSelectedCharges((old) =>
                                e.target.checked ? [...old, r.id] : old.filter((id) => id !== r.id))} />
                          )}</td>
                        )}
                        <td>{name(r.company_id)}</td>
                        <td>
                          {r.descricao || r.servico}
                          {r.competencia && <small> · {competenciaLabel(r.competencia)}</small>}
                          {r.link_boleto && <> · <a href={r.link_boleto} target="_blank" rel="noreferrer">boleto</a></>}
                        </td>
                        <td>
                          {brl(r.valor)}
                          {late && late.diasAtraso > 0 && r.status === 'pendente' && <small> atualizado {brl(late.total)}</small>}
                          {r.status === 'pago' && r.valor_pago != null &&
                            <small> recebido {brl(r.valor_pago)}{r.pago_em ? ` em ${date(r.pago_em)}` : ''}</small>}
                        </td>
                        <td>{tab === 'fee_charges' ? date(r.vencimento)
                          : `${r.periodicidade}${r.dia_vencimento ? ` · vence dia ${r.dia_vencimento}` : ''}`}</td>
                        <td><span key={r.status || String(r.ativo)} className={`pill status-pop ${r.status === 'pendente' && r.vencimento < today ? 'vencida' : String(r.status || (r.ativo ? 'ativo' : 'inativo'))}`}>
                          {r.status === 'pendente' && r.vencimento < today ? 'Em atraso'
                            : statusLabel(r.status || (r.ativo ? 'ativo' : 'inativo'))}
                        </span></td>
                        <td>
                          <div className="inline-actions">
                            {canWrite && <button onClick={() => { setError(''); setEdit(r); }}>Editar</button>}
                            {(tab === 'client_services' ? r.ativo : r.status === 'pendente') && (
                              <button onClick={() => contact(r)}>
                                {tab === 'client_services' ? 'Preparar cobrança' : 'Preparar contato'}
                              </button>
                            )}
                            {copiaCola && (
                              <button onClick={() => copyText(copiaCola, 'PIX copia-e-cola copiado.')}>Copiar PIX</button>
                            )}
                            {canWrite && !migrationMissing && tab === 'fee_charges' && r.status === 'pendente' && (
                              <button onClick={() => setBaixa({ charges: [r] })}>Dar baixa</button>
                            )}
                            {canWrite && tab === 'fee_charges' && r.status === 'pendente' &&
                              settings?.gateway_ativo && !r.gateway_charge_id && (
                                <>
                                  <button disabled={busy} onClick={() => emitGateway(r, 'BOLETO')}>Emitir boleto</button>
                                  <button disabled={busy} onClick={() => emitGateway(r, 'PIX')}>Emitir PIX gateway</button>
                                </>
                              )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!rows.length && <p>Nenhum registro.</p>}
          </div>
        </>
      )}

      {section === 'regua' && (
        <>
          <div className="panel">
            <h3>Carteira por faixa de cobrança</h3>
            <div className="fee-bars">
              {reguaFaixas.map((f) => (
                <div className="fee-bar-row" key={f.faixa}>
                  <span>{f.label}</span>
                  <div className="fee-bar-track">
                    <div className={`fee-bar-fill fee-bar-${f.faixa}`}
                      style={{ width: `${Math.max(f.total ? 4 : 0, (f.total / reguaMax) * 100)}%` }} />
                  </div>
                  <b>{f.count} · {brl(f.total)}</b>
                </div>
              ))}
            </div>
            <p className="note">
              Multa de {Number(settings?.multa_percentual ?? 2)}% e juros de{' '}
              {Number(settings?.juros_mensal_percentual ?? 1)}% ao mês (configuração). O envio é com
              clique humano e fica registrado no log; a régua organiza quem cobrar e com que tom.
            </p>
          </div>
          <div className="panel">
            <h3>Quem cobrar agora</h3>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr><th>Cliente</th><th>Cobrança</th><th>Faixa</th><th>Valor atualizado</th><th>Último contato</th><th>Próxima ação</th><th>Ações</th></tr>
                </thead>
                <tbody>
                  {regua.map(({ charge, stage, late, lastContact }) => (
                    <tr key={charge.id}>
                      <td>{name(charge.company_id)}</td>
                      <td>{charge.descricao}<small> · venceu {date(charge.vencimento)}</small></td>
                      <td><span className={`pill fee-pill-${stage.faixa}`}>{stage.rotulo}</span></td>
                      <td>{brl(late.total)}
                        {late.diasAtraso > 0 && <small> (multa {brl(late.multa)} + juros {brl(late.juros)})</small>}</td>
                      <td>{lastContact ? new Date(lastContact).toLocaleDateString('pt-BR') : '—'}</td>
                      <td>{stage.acao}</td>
                      <td>
                        <div className="inline-actions">
                          <button onClick={() => contact(charge)}>Preparar cobrança</button>
                          {canWrite && !migrationMissing && (
                            <button onClick={() => setBaixa({ charges: [charge] })}>Dar baixa</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!regua.length && <p>Nenhuma cobrança vencendo nos próximos 3 dias nem em atraso. Carteira em dia.</p>}
          </div>
        </>
      )}

      {section === 'baixa' && (
        <div className="panel">
          <h3>Baixa semi-automática por extrato</h3>
          <p>
            Cole linhas do extrato bancário ou envie um CSV (data, descrição e valor). O sistema
            sugere o casamento com cobranças pendentes pelo valor e pelo nome; nada é baixado sem
            você revisar e confirmar.
          </p>
          <div className="form">
            <label>Extrato (colar)
              <textarea rows={7} value={statementText} onChange={(e) => setStatementText(e.target.value)}
                placeholder={'12/01/2027;PIX RECEBIDO CLIENTE LTDA;997,00'} />
            </label>
            <label>Ou arquivo CSV/TXT do banco
              <input type="file" accept=".csv,.txt"
                onChange={async (e) => { const file = e.target.files?.[0]; if (file) setStatementText(await file.text()); }} />
            </label>
            <button className="primary" disabled={!statementText.trim() || migrationMissing} onClick={analyzeStatement}>
              Analisar e sugerir baixas
            </button>
          </div>
          {matches && (
            <>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr><th aria-label="Confirmar" /><th>Lançamento</th><th>Valor</th><th>Sugestão</th><th>Confiança</th></tr>
                  </thead>
                  <tbody>
                    {matches.map((m, i) => (
                      <tr key={i}>
                        <td>{m.sugestao && (
                          <input type="checkbox" aria-label="Confirmar esta baixa"
                            checked={matchSelection.includes(i)}
                            onChange={(e) => setMatchSelection((old) =>
                              e.target.checked ? [...old, i] : old.filter((x) => x !== i))} />
                        )}</td>
                        <td>{m.entry.data ? date(m.entry.data) + ' · ' : ''}{m.entry.descricao}</td>
                        <td>{brl(m.entry.valor)}</td>
                        <td>{m.sugestao
                          ? `${name(m.sugestao.charge.company_id)} — ${m.sugestao.charge.descricao}`
                          : m.candidates.length
                            ? `Ambíguo: ${m.candidates.map((c) => name(c.charge.company_id)).join(', ')} — baixe manualmente`
                            : 'Sem cobrança pendente neste valor'}</td>
                        <td>{{ alta: 'Alta', media: 'Média', ambigua: 'Ambígua', sem_casamento: '—' }[m.confianca]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {canWrite && matchSelection.length > 0 && (
                <button className="primary" onClick={() => setBaixa({
                  charges: matchSelection.map((i) => ({
                    charge: matches[i].sugestao.charge,
                    valorPago: matches[i].entry.valor,
                    pagoEm: matches[i].entry.data || today,
                  })),
                })}>
                  Confirmar {matchSelection.length} baixa(s) sugerida(s)
                </button>
              )}
            </>
          )}
        </div>
      )}

      {section === 'config' && (
        <div className="panel">
          <h3>Configuração de cobrança</h3>
          {migrationMissing ? (
            <p>A configuração fica disponível depois da migration do Bloco 6.</p>
          ) : (
            <form className="form" onSubmit={saveSettings}>
              <div className="form-grid">
                <label>Chave PIX do escritório
                  <input name="pix_chave" defaultValue={settings?.pix_chave || ''}
                    placeholder="CNPJ, e-mail, telefone ou aleatória" disabled={!isAdmin} />
                </label>
                <label>Nome do recebedor (no PIX)
                  <input name="pix_nome" maxLength={25} defaultValue={settings?.pix_nome || ''}
                    placeholder="METON GESTAO" disabled={!isAdmin} />
                </label>
                <label>Cidade do recebedor
                  <input name="pix_cidade" maxLength={15} defaultValue={settings?.pix_cidade || ''}
                    placeholder="ANAPOLIS" disabled={!isAdmin} />
                </label>
                <label>Multa por atraso (%)
                  <input name="multa_percentual" type="number" min="0" max="20" step="0.01"
                    defaultValue={settings?.multa_percentual ?? 2} disabled={!isAdmin} />
                </label>
                <label>Juros de mora (% ao mês)
                  <input name="juros_mensal_percentual" type="number" min="0" max="20" step="0.01"
                    defaultValue={settings?.juros_mensal_percentual ?? 1} disabled={!isAdmin} />
                </label>
                <label>Gateway de boleto/PIX
                  <select name="gateway_provedor" defaultValue={settings?.gateway_provedor || 'nenhum'} disabled={!isAdmin}>
                    <option value="nenhum">Nenhum (só PIX copia-e-cola)</option>
                    <option value="asaas">Asaas</option>
                    <option value="outro">Outro (a integrar)</option>
                  </select>
                </label>
                <label className="checklabel">
                  <input type="checkbox" name="gateway_ativo"
                    defaultChecked={Boolean(settings?.gateway_ativo)} disabled={!isAdmin} />
                  Gateway ativo (emissão de boleto/PIX pela tela)
                </label>
              </div>
              <p className="note">
                A credencial do gateway nunca fica aqui nem no navegador: ela é guardada como secret
                da função no Supabase. Sem contratar o gateway e guardar a chave lá, a emissão
                responde que não está configurada e nada é cobrado. O PIX copia-e-cola funciona sem
                gateway, só com a chave acima.
              </p>
              {isAdmin ? (
                <button className="primary" disabled={busy} type="submit">
                  {busy ? 'Salvando...' : 'Salvar configuração'}
                </button>
              ) : (
                <p>Somente o administrador altera a configuração de cobrança.</p>
              )}
            </form>
          )}
        </div>
      )}

      {(section === 'history' || section === 'reports') && (
        <>
          <div className="panel">
            <h3>Escopo e período do relatório</h3>
            <p className="note">Sem clientes marcados, o relatório considera toda a carteira.</p>
            <div className="inline-actions">
              <button className="secondary" onClick={() => setSelectedCompanies([])}>Toda a carteira</button>
              <button className="secondary" onClick={() => setSelectedCompanies(companies.map((c) => c.id))}>Selecionar todos</button>
              <button className="secondary" onClick={() => setSelectedCompanies([])}>Limpar seleção</button>
            </div>
            <div className="form-grid">
              {companies.map((c) => (
                <label key={c.id} className="checklabel">
                  <input type="checkbox" checked={selectedCompanies.includes(c.id)}
                    onChange={(e) => setSelectedCompanies((old) =>
                      e.target.checked ? [...old, c.id] : old.filter((id) => id !== c.id))} />
                  {c.razao_social}
                </label>
              ))}
            </div>
            <div className="form-grid">
              <label>Data inicial<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
              <label>Data final<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
            </div>
          </div>
          <div className="form-grid">
            {[['A receber', totals.receivable], ['Em atraso', totals.overdue],
              ['Recebido', totals.received], ['Cancelado', totals.canceled]].map(([label, value]) => (
              <div className="panel fee-card" key={label}><small>{label}</small><h3>{brl(value)}</h3></div>
            ))}
          </div>
          {section === 'history' ? (
            <div className="panel">
              <h3>Histórico financeiro</h3>
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Data e hora</th><th>Cliente</th><th>Evento</th><th>Descrição</th><th>Valor</th><th>Vencimento</th><th>Situação</th></tr></thead>
                  <tbody>
                    {history.map((h) => (
                      <tr key={h.id}>
                        <td>{new Date(h.occurred_at).toLocaleString('pt-BR')}</td>
                        <td>{name(h.company_id)}</td>
                        <td>{{ created: 'Cadastro', updated: 'Alteração', deleted: 'Exclusão' }[h.event_type]}</td>
                        <td>{h.descricao}</td>
                        <td>{brl(h.valor)}</td>
                        <td>{date(h.vencimento)}</td>
                        <td>{h.status_anterior ? h.status_anterior + ' → ' : ''}{h.status_novo || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!history.length && <p>Nenhuma alteração registrada no período selecionado.</p>}
            </div>
          ) : (
            <div className="panel">
              <h3>Relatório gerencial</h3>
              <p>{selectedCompanies.length ? selectedCompanies.map(name).join(' · ') : 'Toda a carteira de clientes'}</p>
              <p>Base: {totals.count} cobranças por vencimento no período. Histórico: {history.length} eventos.</p>
              <div className="inline-actions">
                <button className="primary" onClick={exportPdf}>Gerar PDF</button>
                <button className="secondary" onClick={exportCsv}>Exportar CSV</button>
              </div>
            </div>
          )}
        </>
      )}

      {edit && (
        <div className="modal-backdrop">
          <section className="modal">
            <header>
              <h3>{edit.id ? 'Editar' : 'Cadastrar'}</h3>
              <button onClick={() => !busy && setEdit(null)}>×</button>
            </header>
            <form key={tab + ':' + (edit.id || 'new')} className="form" onSubmit={save} noValidate>
              <label>Cliente
                <select name="company_id" required defaultValue={edit.company_id || ''}>
                  <option value="">Selecione</option>
                  {companies.map((c) => <option key={c.id} value={c.id}>{c.razao_social}</option>)}
                </select>
              </label>
              {tab === 'client_services' && (
                <>
                  <label>Serviço
                    <select name="servico" defaultValue={edit.servico || catalog[0]}>
                      {catalog.map((x) => <option key={x}>{x}</option>)}
                    </select>
                  </label>
                  <label>Periodicidade
                    <select name="periodicidade" defaultValue={edit.periodicidade || 'mensal'}>
                      {['mensal', 'trimestral', 'anual', 'avulso'].map((x) => <option key={x}>{x}</option>)}
                    </select>
                  </label>
                  {!migrationMissing && (
                    <>
                      <label>Dia de vencimento da cobrança gerada
                        <input name="dia_vencimento" type="number" min="1" max="31"
                          defaultValue={edit.dia_vencimento ?? 10} />
                      </label>
                      <label>Mês de referência (trimestral/anual)
                        <select name="mes_referencia" defaultValue={edit.mes_referencia || ''}>
                          <option value="">Janeiro (padrão)</option>
                          {['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho',
                            'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'].map(
                            (m, i) => <option key={m} value={i + 1}>{m}</option>)}
                        </select>
                      </label>
                    </>
                  )}
                  <label className="checklabel">
                    <input type="checkbox" name="ativo" defaultChecked={edit.ativo !== false} /> Ativo
                  </label>
                </>
              )}
              <label>Descrição<input name="descricao" required defaultValue={edit.descricao || ''} /></label>
              <label>Valor (R$)
                <input type="number" min="0" step=".01" required name="valor" defaultValue={edit.valor ?? ''} />
              </label>
              {tab === 'fee_charges' && (
                <>
                  <label>Vencimento
                    <input required type="date" name="vencimento" defaultValue={edit.vencimento} />
                  </label>
                  <label>Situação
                    <select name="status" defaultValue={edit.status || 'pendente'}>
                      {['pendente', 'pago', 'cancelado'].map((x) => <option key={x}>{x}</option>)}
                    </select>
                  </label>
                  {!migrationMissing && (
                    <div className="form-grid">
                      <label>Data do recebimento (se pago)
                        <input type="date" name="pago_em" defaultValue={edit.pago_em || ''} />
                      </label>
                      <label>Valor recebido (se pago)
                        <input type="number" min="0" step=".01" name="valor_pago"
                          defaultValue={edit.valor_pago ?? ''} />
                      </label>
                      <label>Forma de pagamento
                        <select name="forma_pagamento" defaultValue={edit.forma_pagamento || 'pix'}>
                          {FORMAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                      </label>
                    </div>
                  )}
                </>
              )}
              {error && <p role="alert" className="alert error">{error}</p>}
              <button disabled={busy} type="submit" className="primary">
                {busy ? 'Salvando...' : 'Salvar'}
              </button>
            </form>
          </section>
        </div>
      )}

      {baixa && (
        <div className="modal-backdrop">
          <section className="modal">
            <header>
              <h3>Dar baixa em {baixa.charges.length} cobrança(s)</h3>
              <button onClick={() => !busy && setBaixa(null)}>×</button>
            </header>
            <form className="form" onSubmit={confirmBaixa}>
              <ul className="fee-skipped">
                {baixa.charges.map((item) => {
                  const charge = item.charge || item;
                  return (
                    <li key={charge.id}>
                      {name(charge.company_id)} — {charge.descricao}: {brl(item.valorPago ?? charge.valor)}
                      {item.pagoEm ? ` em ${date(item.pagoEm)}` : ''}
                    </li>
                  );
                })}
              </ul>
              <div className="form-grid">
                <label>Data do recebimento
                  <input type="date" name="pago_em" defaultValue={today} />
                </label>
                <label>Forma de pagamento
                  <select name="forma_pagamento" defaultValue="pix">
                    {FORMAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
              </div>
              {error && <p role="alert" className="alert error">{error}</p>}
              <button disabled={busy} type="submit" className="primary">
                {busy ? 'Registrando...' : 'Confirmar baixa'}
              </button>
            </form>
          </section>
        </div>
      )}

      {message && (
        <div className="modal-backdrop">
          <section className="modal">
            <header>
              <h3>Preparar mensagem</h3>
              <button onClick={() => setMessage(null)}>×</button>
            </header>
            <div className="form">
              <label>Assunto
                <input value={message.subject}
                  onChange={(e) => setMessage({ ...message, subject: e.target.value })} />
              </label>
              <label>Mensagem
                <textarea rows={7} value={message.text}
                  onChange={(e) => setMessage({ ...message, text: e.target.value })} />
              </label>
              <label>WhatsApp (DDI + DDD)
                <input value={message.phone}
                  onChange={(e) => setMessage({ ...message, phone: e.target.value })} />
              </label>
              <label>E-mail
                <input type="email" value={message.email}
                  onChange={(e) => setMessage({ ...message, email: e.target.value })} />
              </label>
              <button className="primary"
                disabled={!/^\d{10,15}$/.test(message.phone.replace(/\D/g, ''))}
                onClick={async () => {
                  window.open('https://wa.me/' + message.phone.replace(/\D/g, '') +
                    '?text=' + encodeURIComponent(message.text), '_blank', 'noopener,noreferrer');
                  const aviso = await logCommunication({
                    org, companyId: message.companyId, contactId: message.contactId, canal: 'whatsapp',
                    destino: message.phone, assunto: message.subject, mensagem: message.text,
                    contexto: 'honorarios', referenciaId: message.referenciaId,
                  });
                  if (aviso) showError('Mensagem aberta, mas o registro do envio falhou: ' + aviso);
                }}>
                Abrir WhatsApp
              </button>
              <button className="secondary"
                disabled={!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(message.email)}
                onClick={async () => {
                  window.location.href = 'mailto:' + message.email.trim() +
                    '?subject=' + encodeURIComponent(message.subject) +
                    '&body=' + encodeURIComponent(message.text);
                  const aviso = await logCommunication({
                    org, companyId: message.companyId, contactId: message.contactId, canal: 'email',
                    destino: message.email, assunto: message.subject, mensagem: message.text,
                    contexto: 'honorarios', referenciaId: message.referenciaId,
                  });
                  if (aviso) showError('Mensagem aberta, mas o registro do envio falhou: ' + aviso);
                }}>
                Abrir e-mail
              </button>
              <p>Revise e envie pelo aplicativo escolhido. O envio fica registrado no log; o sistema não confirma a entrega.</p>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
