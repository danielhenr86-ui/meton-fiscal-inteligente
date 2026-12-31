import React, { useEffect, useState } from 'react';
import BrandMark from './BrandMark';
import { CheckCircle2, LoaderCircle, ShieldCheck, TriangleAlert } from 'lucide-react';

// Bloco 7: página pública de aceite simples. O cliente abre /aceite/<token>
// sem login, confere o resumo da proposta, informa o nome e confirma. Quem
// valida token, validade e uso único é a edge function proposta-aceite
// (lado do servidor); esta página nunca fala direto com tabelas.
//
// Limite explícito para o cliente: aceite simples não é assinatura
// eletrônica qualificada (ICP-Brasil). O escritório pode pedir contrato ou
// assinatura formal depois; aqui fica o registro de nome, data e ciência.
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;

async function callFunction(payload) {
  const response = await fetch(SUPABASE_URL + '/functions/v1/proposta-aceite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  let body = null;
  try { body = await response.json(); } catch { /* resposta sem JSON */ }
  if (!response.ok) throw Error(body?.error || 'Não foi possível concluir. Tente novamente em instantes.');
  return body;
}

const money = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtDate = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '—');
const fmtCompetencia = (value) => {
  if (!value) return '';
  const [y, m] = String(value).slice(0, 7).split('-');
  return m && y ? m + '/' + y : '';
};

export default function ProposalAcceptancePublic({ token }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [nome, setNome] = useState('');
  const [ciencia, setCiencia] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const data = await callFunction({ action: 'info', token });
        if (live) setInfo(data);
      } catch (e) {
        if (live) setError(e.message);
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => { live = false; };
  }, [token]);

  async function accept(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await callFunction({ action: 'accept', token, nome: nome.trim(), ciencia });
      setDone(result);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <main className="coleta-shell"><section className="coleta-card coleta-enter">
      <LoaderCircle className="rotating" size={30} /><p>Abrindo sua proposta…</p>
    </section></main>;
  }
  if (error && !info && !done) {
    return <main className="coleta-shell"><section className="coleta-card coleta-enter">
      <TriangleAlert size={34} className="coleta-warn-icon" />
      <h1>Link indisponível</h1>
      <p>{error}</p>
      <p className="note">Se você recebeu este link do seu escritório de contabilidade, peça um link novo pelo WhatsApp ou e-mail de sempre.</p>
    </section></main>;
  }

  const view = done || info;
  return <main className="coleta-shell">
    <section className="coleta-card coleta-enter aceite-card">
      <div className="brand coleta-brand"><BrandMark/><span>METON <b>FISCAL</b></span></div>
      <span className="eyebrow">{view.tipo_orcamento ? 'ORÇAMENTO · ' + view.tipo_orcamento.toUpperCase() : 'PROPOSTA COMERCIAL'} {view.codigo}</span>
      <h1>{done ? 'Aceite registrado. Obrigado!' : 'Confira e registre o aceite'}</h1>
      <p className="coleta-empresa">{view.empresa}{view.cnpj ? ' · ' + view.cnpj : ''}</p>
      <p className="note">Emitida em {fmtDate(view.emitida_em)} · válida até {fmtDate(view.valida_ate)}.</p>

      {view.itens?.length > 0 && <ul className="coleta-itens">
        {view.itens.map((item, index) => <li key={index} className="coleta-item" style={{ animationDelay: (index * 0.05) + 's' }}>
          <div className="aceite-item">
            <span className="coleta-item-text"><b>{item.declaracao}</b><small>Competência {fmtCompetencia(item.competencia)}</small></span>
            <b>{money(item.valor)}</b>
          </div>
        </li>)}
      </ul>}

      <div className="aceite-totais">
        <div><span>Subtotal dos honorários</span><b>{money(view.subtotal)}</b></div>
        {Number(view.taxa_urgencia) > 0 && <div><span>Taxa de urgência</span><b>{money(view.taxa_urgencia)}</b></div>}
        <div className="aceite-total"><span>Total de honorários</span><strong>{money(view.honorarios_total)}</strong></div>
        {view.tipo_orcamento ? <>
          {Number(view.custas_estimadas) > 0 && <div><span>Custas estimadas de órgãos</span><b>{money(view.custas_estimadas)}</b></div>}
          <div className="aceite-total"><span>Total inicial estimado</span><strong>{money(view.total_inicial)}</strong></div>
          {Number(view.mensalidade) > 0 && <div><span>Mensalidade contábil</span><b>{money(view.mensalidade)}/mês</b></div>}
          <p className="note">Custas de órgãos só fecham na guia, na data do protocolo. Tributos mensais da empresa não estão neste total.</p>
        </> : <p className="note">Multas e encargos oficiais, quando houver, são separados e não compõem este total.</p>}
      </div>

      {done ? <div className="coleta-done coleta-pop">
        <CheckCircle2 size={40} />
        <p>Aceite de <b>{done.aceita_por}</b> registrado em {new Date(done.aceita_em).toLocaleString('pt-BR')}. O escritório já consegue ver a confirmação e este link se encerra. O próximo passo é a entrada: o escritório vai pedir os documentos iniciais pelo canal de sempre.</p>
      </div> : <form className="form aceite-form" onSubmit={accept}>
        <label className="field">Seu nome completo
          <input required minLength={3} maxLength={160} value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Quem está aceitando pela empresa" autoComplete="name" />
        </label>
        <label className="checklabel">
          <input type="checkbox" checked={ciencia} onChange={(e) => setCiencia(e.target.checked)} required />
          Li o resumo acima e concordo com o escopo e o valor total de {money(view.tipo_orcamento ? view.total_inicial : view.honorarios_total)}.
        </label>
        {error && <div className="alert error" role="alert"><TriangleAlert size={17} />{error}</div>}
        <button className="primary aceite-submit" disabled={busy || nome.trim().length < 3 || !ciencia}>
          {busy ? 'Registrando aceite…' : 'Aceitar proposta'}
        </button>
      </form>}

      <p className="coleta-seguranca"><ShieldCheck size={15} /> Link pessoal e temporário{info?.link_expira_em ? ', válido até ' + new Date(info.link_expira_em).toLocaleDateString('pt-BR') : ''}. Não compartilhe: quem tiver o link consegue aceitar em nome da sua empresa. Este é um aceite simples, com registro de nome e data; não é assinatura eletrônica qualificada (ICP-Brasil) e o escritório pode pedir contrato ou assinatura formal depois.</p>
    </section>
  </main>;
}
