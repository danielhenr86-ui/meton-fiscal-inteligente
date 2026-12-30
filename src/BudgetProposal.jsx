import React,{useEffect,useMemo,useState} from 'react';
import {Plus,Trash2,Download,Printer,RotateCcw,Calculator,Copy,Save,AlertTriangle,FolderOpen} from 'lucide-react';
import {SERVICE_TYPES,PRESETS,buildContent,commercialTerms,defaultCosts,duplicateDraft,fatorR,regimeComparison,totals,upsertDraft,validateBudget} from './budgetProposal';
const money=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const blank={tipo:'abertura',cliente:'',documento:'',contato:'',natureza:'SLU — Sociedade Limitada Unipessoal',porte:'ME — Microempresa',regime:'Simples Nacional',cnaePrincipal:'',cnaeDescricao:'',cnaesSecundarios:'',municipio:'Anápolis',uf:'GO',socios:'1',funcionarios:'nao',conselho:'',honorarioServico:'',mensalidade:'',validadeDias:'10',observacoes:'',faturamentoEstimado:'',proLabore:'',incluirFatorR:'auto',incluirComparativo:'sim',aliquotaIss:'2',formaPagamento:'avista',parcelas:'2',entradaPercentual:'50',numeroOrcamento:'',contatoMeton:'',responsavelMeton:'Daniel Henrique — MetOn Inteligência Contábil'};
export default function BudgetProposal({org,canWrite,notify}){
 const key='meton-budget-draft-'+(org||'local');
 const [form,setForm]=useState(()=>{try{return{...blank,...JSON.parse(localStorage.getItem(key)||'{}').form}}catch{return blank}});
 const [costs,setCosts]=useState(()=>{try{return JSON.parse(localStorage.getItem(key)||'{}').costs||defaultCosts(blank)}catch{return defaultCosts(blank)}});
 const [extras,setExtras]=useState(()=>{try{return JSON.parse(localStorage.getItem(key)||'{}').extras||[]}catch{return[]}});
 const [touchedCosts,setTouchedCosts]=useState(false);
 const draftsKey='meton-budget-drafts-'+(org||'local');
 const [drafts,setDrafts]=useState(()=>{try{return JSON.parse(localStorage.getItem(draftsKey)||'[]')}catch{return[]}});
 const [draftName,setDraftName]=useState('');
 useEffect(()=>{try{localStorage.setItem(draftsKey,JSON.stringify(drafts))}catch{}},[draftsKey,drafts]);
 useEffect(()=>{try{localStorage.setItem(key,JSON.stringify({form,costs,extras}))}catch{}},[key,form,costs,extras]);
 const content=useMemo(()=>buildContent(form),[form]);
 const total=useMemo(()=>totals(form,costs,extras),[form,costs,extras]);
 const fr=useMemo(()=>fatorR(form),[form]);
 const comparison=useMemo(()=>regimeComparison(form),[form]);
 const terms=useMemo(()=>commercialTerms(form),[form]);
 const warnings=useMemo(()=>validateBudget(form,costs),[form,costs]);
 const today=new Date().toLocaleDateString('pt-BR');
 const budgetNumber=form.numeroOrcamento||('ORC-'+new Date().toISOString().slice(0,10).replace(/-/g,''));
 const validUntil=useMemo(()=>{const d=new Date();d.setDate(d.getDate()+(Number(form.validadeDias)||10));return d.toLocaleDateString('pt-BR')},[form.validadeDias]);
 const set=(field,value)=>setForm(old=>{
   const next={...old,[field]:value};
   if(['tipo','cnaePrincipal','uf','conselho'].includes(field)&&!touchedCosts)setCosts(defaultCosts(next));
   return next;
 });
 const setCost=(id,field,value)=>{setTouchedCosts(true);setCosts(old=>old.map(r=>r.id===id?{...r,[field]:value}:r))};
 const resetCosts=()=>{setTouchedCosts(false);setCosts(defaultCosts(form));notify?.('Custas recalculadas pela tabela de referência.')};
 const clear=()=>{setForm(blank);setExtras([]);setTouchedCosts(false);setCosts(defaultCosts(blank));setDraftName('');};
 const applyPreset=preset=>{const next={...form,...preset.form};setForm(next);setTouchedCosts(false);setCosts(defaultCosts(next));notify?.('Modelo aplicado: '+preset.label+'. Tudo continua editável.');};
 const saveDraft=()=>{const name=draftName.trim()||form.cliente.trim()||'Orçamento sem nome';
   const draft={id:crypto.randomUUID(),name,updatedAt:new Date().toISOString(),form,costs,extras};
   setDrafts(old=>upsertDraft(old,draft));notify?.('Rascunho salvo neste navegador: '+name);};
 const loadDraft=d=>{setForm({...blank,...d.form});setCosts(d.costs||defaultCosts(d.form));setExtras(d.extras||[]);setTouchedCosts(true);setDraftName(d.name);notify?.('Rascunho aberto: '+d.name);};
 const exportJson=()=>{
  const blob=new Blob([JSON.stringify({form,costs,extras,content,total,validUntil},null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='orcamento-'+(form.cliente||'cliente').toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.json';
  document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
 };
 const print=()=>{
  const original=document.title;
  document.title='Proposta '+(form.cliente||'MetOn')+' '+new Date().toLocaleDateString('pt-BR').replace(/\//g,'-');
  document.body.classList.add('printing-budget');
  const restore=()=>{document.title=original;document.body.classList.remove('printing-budget');window.removeEventListener('afterprint',restore)};
  window.addEventListener('afterprint',restore,{once:true});window.print();setTimeout(restore,60000);
 };
 const field=(label,name,props={})=><label className="field">{label}<input value={form[name]} disabled={!canWrite} onChange={e=>set(name,e.target.value)} {...props}/></label>;
 return <div className="budget-proposal">
  <section className="panel budget-form-panel">
   <div className="panel-title"><div><span className="eyebrow">ORÇAMENTO · ABERTURA / ALTERAÇÃO / BAIXA</span><h3>Dados do orçamento</h3>
   <p className="muted">Custas, conteúdo e totais atualizam ao digitar. Rascunho salvo neste navegador.</p></div>
   <div className="inline-actions"><button className="secondary" onClick={clear}><RotateCcw size={15}/> Limpar</button></div></div>
   <div className="segmented budget-type" role="tablist" aria-label="Tipo de serviço">
    {Object.entries(SERVICE_TYPES).map(([id,item])=><button key={id} type="button" role="tab" aria-selected={form.tipo===id}
      className={form.tipo===id?'selected':''} onClick={()=>set('tipo',id)}>{item.label}</button>)}
   </div>
   <div className="budget-presets" aria-label="Modelos prontos de orçamento">
    <span>Modelos prontos:</span>
    {PRESETS.map(preset=><button key={preset.id} type="button" className="secondary" disabled={!canWrite}
      onClick={()=>applyPreset(preset)}>{preset.label}</button>)}
   </div>
   {warnings.length>0&&<div className="budget-warnings" role="alert" aria-live="polite">
     <b><AlertTriangle size={15}/> Confira antes de enviar (não bloqueia a geração)</b>
     <ul>{warnings.map(w=><li key={w}>{w}</li>)}</ul></div>}
   <div className="form-grid budget-grid">
    {field('Cliente / prospect','cliente',{placeholder:'Ex.: Camila Romero'})}
    {field('CPF/CNPJ (opcional)','documento')}
    {field('Contato (WhatsApp/e-mail)','contato')}
    <label className="field">Natureza jurídica<select value={form.natureza} disabled={!canWrite} onChange={e=>set('natureza',e.target.value)}>
      {['SLU — Sociedade Limitada Unipessoal','LTDA — Sociedade Limitada','Empresário Individual','MEI','Sociedade Simples','Outra'].map(v=><option key={v}>{v}</option>)}</select></label>
    <label className="field">Porte<select value={form.porte} disabled={!canWrite} onChange={e=>set('porte',e.target.value)}>
      {['MEI','ME — Microempresa','EPP — Empresa de Pequeno Porte','Demais'].map(v=><option key={v}>{v}</option>)}</select></label>
    <label className="field">Regime tributário pretendido<select value={form.regime} disabled={!canWrite} onChange={e=>set('regime',e.target.value)}>
      {['Simples Nacional','Lucro Presumido','Lucro Real','MEI / Simei','A definir'].map(v=><option key={v}>{v}</option>)}</select></label>
    {field('CNAE principal','cnaePrincipal',{placeholder:'Ex.: 8630-5/04'})}
    {field('Descrição da atividade','cnaeDescricao',{placeholder:'Ex.: Atividade odontológica'})}
    {field('CNAEs secundários','cnaesSecundarios',{placeholder:'Separados por vírgula'})}
    {field('Município','municipio')}{field('UF','uf',{maxLength:2})}
    {field('Nº de sócios','socios',{type:'number',min:0})}
    <label className="field">Funcionários<select value={form.funcionarios} disabled={!canWrite} onChange={e=>set('funcionarios',e.target.value)}>
      <option value="nao">Não</option><option value="sim">Sim</option></select></label>
    {field('Conselho de classe (se houver)','conselho',{placeholder:'Ex.: CRO-GO'})}
    {field('Honorários MetOn — '+SERVICE_TYPES[form.tipo].verb+' (R$)','honorarioServico',{type:'number',min:0,step:'0.01'})}
    {field('Mensalidade contábil (R$/mês, se houver)','mensalidade',{type:'number',min:0,step:'0.01'})}
    {field('Validade da proposta (dias)','validadeDias',{type:'number',min:1})}
   </div>
   <div className="panel-title budget-subtitle"><div><h3>Fator R e comparativo de regimes</h3>
    <p className="muted">Para atividades sujeitas ao Fator R, o pró-labore mínimo de 28% é calculado do faturamento estimado.</p></div></div>
   <div className="form-grid budget-grid">
    {field('Faturamento mensal estimado (R$)','faturamentoEstimado',{type:'number',min:0,step:'0.01',placeholder:'Ex.: 20000'})}
    {field('Pró-labore mensal planejado (R$)','proLabore',{type:'number',min:0,step:'0.01',placeholder:'Ex.: 5600'})}
    {field('ISS estimado p/ comparativo (%)','aliquotaIss',{type:'number',min:0,step:'0.1'})}
    <label className="field">Quadro do Fator R na proposta<select value={form.incluirFatorR} disabled={!canWrite} onChange={e=>set('incluirFatorR',e.target.value)}>
      <option value="auto">Automático pela atividade</option><option value="sim">Incluir</option><option value="nao">Não incluir</option></select></label>
    <label className="field">Comparativo de regimes na proposta<select value={form.incluirComparativo} disabled={!canWrite} onChange={e=>set('incluirComparativo',e.target.value)}>
      <option value="sim">Incluir (simulação ilustrativa)</option><option value="nao">Não incluir</option></select></label>
   </div>
   {fr.aplica&&<p className={'budget-fatorr '+(fr.anexo==='V'?'risk':'ok')} aria-live="polite">
     Fator R: pró-labore mínimo de <b>{money(fr.proLaboreMinimo)}/mês</b> (28% de {money(fr.faturamento)}).
     {fr.percentual!==null?' Informado: '+(fr.percentual*100).toLocaleString('pt-BR',{maximumFractionDigits:1})+'% → Anexo '+fr.anexo+'.':''} {fr.alerta}</p>}
   <div className="panel-title budget-subtitle"><div><h3>Condições comerciais e identidade</h3>
    <p className="muted">Pagamento, incluído/não incluído, documentos e próximos passos entram na proposta automaticamente.</p></div></div>
   <div className="form-grid budget-grid">
    <label className="field">Forma de pagamento dos honorários<select value={form.formaPagamento} disabled={!canWrite} onChange={e=>set('formaPagamento',e.target.value)}>
      <option value="avista">À vista na aprovação</option><option value="parcelado">Parcelado</option><option value="entrada">Entrada + parcelas</option></select></label>
    {field('Nº de parcelas','parcelas',{type:'number',min:1})}
    {field('Entrada (%)','entradaPercentual',{type:'number',min:0,max:100})}
    {field('Nº do orçamento','numeroOrcamento',{placeholder:budgetNumber})}
    {field('Contato MetOn na proposta','contatoMeton',{placeholder:'WhatsApp / e-mail'})}
    {field('Responsável / assinatura','responsavelMeton')}
   </div>
   <label className="field">Observações para a proposta<textarea value={form.observacoes} disabled={!canWrite}
     onChange={e=>set('observacoes',e.target.value)} placeholder="Condições de pagamento, prazo estimado, documentos necessários..."/></label>

   <div className="panel-title budget-subtitle"><div><h3>Custas estimadas por órgão</h3>
    <p className="muted">Tabela de referência editável. Item marcado “a confirmar” depende de município/CNAE e só fecha na guia.</p></div>
    <button className="secondary" onClick={resetCosts}><Calculator size={15}/> Recalcular referência</button></div>
   <div className="budget-cost-list">{costs.map(row=><div className="budget-cost" key={row.id}>
     <div><b>{row.label}</b><small>{row.note}{row.confirm?' · a confirmar':''}</small></div>
     <label className="field">Valor (R$)<input type="number" min="0" step="0.01" value={row.amount} disabled={!canWrite}
       onChange={e=>setCost(row.id,'amount',e.target.value)}/></label>
   </div>)}</div>

   <div className="panel-title budget-subtitle"><div><h3>Demais custas honorárias</h3>
    <p className="muted">Ex.: regularização prévia, certificado de sócio, deslocamento, urgência.</p></div>
    <button className="secondary" disabled={!canWrite} onClick={()=>setExtras(old=>[...old,{id:crypto.randomUUID(),label:'',amount:''}])}><Plus size={15}/> Adicionar</button></div>
   {extras.map(row=><div className="budget-cost" key={row.id}>
     <label className="field">Descrição<input value={row.label} disabled={!canWrite} placeholder="Descrição da custa"
       onChange={e=>setExtras(old=>old.map(r=>r.id===row.id?{...r,label:e.target.value}:r))}/></label>
     <label className="field">Valor (R$)<input type="number" min="0" step="0.01" value={row.amount} disabled={!canWrite}
       onChange={e=>setExtras(old=>old.map(r=>r.id===row.id?{...r,amount:e.target.value}:r))}/></label>
     <button className="icon-button" aria-label="Remover custa" onClick={()=>setExtras(old=>old.filter(r=>r.id!==row.id))}><Trash2 size={16}/></button>
   </div>)}
   <div className="panel-title budget-subtitle"><div><h3>Rascunhos neste navegador</h3>
    <p className="muted">Vários orçamentos nomeados, duplicáveis. Ainda não entram no funil de propostas — isso é o bloco seguinte, com migration aprovada.</p></div></div>
   <div className="budget-draft-save">
     <label className="field">Nome do rascunho<input value={draftName} disabled={!canWrite}
       placeholder={form.cliente||'Ex.: Camila Romero — abertura'} onChange={e=>setDraftName(e.target.value)}/></label>
     <button className="secondary" disabled={!canWrite} onClick={saveDraft}><Save size={15}/> Salvar rascunho</button>
   </div>
   {drafts.length>0&&<ul className="budget-drafts">{drafts.map(d=><li key={d.id}>
     <span><b>{d.name}</b><small>{new Date(d.updatedAt).toLocaleString('pt-BR')}</small></span>
     <span className="inline-actions">
       <button type="button" onClick={()=>loadDraft(d)}><FolderOpen size={14}/> Abrir</button>
       <button type="button" onClick={()=>setDrafts(old=>upsertDraft(old,duplicateDraft(d,crypto.randomUUID(),new Date().toISOString())))}><Copy size={14}/> Duplicar</button>
       <button type="button" aria-label={'Excluir rascunho '+d.name} onClick={()=>setDrafts(old=>old.filter(x=>x.id!==d.id))}><Trash2 size={14}/></button>
     </span></li>)}</ul>}
   <div className="budget-actions">
     <button className="secondary" onClick={exportJson}><Download size={15}/> Exportar dados (JSON)</button>
     <button className="primary" onClick={print}><Printer size={16}/> Imprimir / salvar proposta em PDF</button>
   </div>
  </section>

  <article className="panel budget-print" aria-label="Prévia da proposta">
   <header className="budget-print-head"><div><span className="eyebrow">METON INTELIGÊNCIA CONTÁBIL</span>
     <h3>Proposta de {SERVICE_TYPES[form.tipo].label.toLowerCase()}</h3>
     <p>Preparada para <b>{form.cliente||'cliente a informar'}</b>{form.documento?' · '+form.documento:''}</p></div>
     <div className="budget-valid"><small>{budgetNumber} · {today}</small><b>Validade até {validUntil}</b>
     {form.contatoMeton&&<small>{form.contatoMeton}</small>}</div></header>
   <p className="budget-structure">{form.natureza} · {form.porte} · {form.regime} · CNAE {form.cnaePrincipal||'a informar'}
     {form.cnaeDescricao?' — '+form.cnaeDescricao:''} · {form.municipio}/{form.uf} · {form.socios} sócio(s) ·
     {form.funcionarios==='sim'?' com funcionários':' sem funcionários'}</p>
   <div className="budget-sections">
    <section><h4>O que será feito</h4><ul>{content.escopo.map(i=><li key={i}>{i}</li>)}</ul></section>
    <section><h4>Obrigatoriedades da atividade</h4><ul>{content.obrigatoriedades.map(i=><li key={i}>{i}</li>)}</ul></section>
    <section><h4>Obrigações do cliente</h4><ul>{content.cliente.map(i=><li key={i}>{i}</li>)}</ul></section>
    <section><h4>Obrigações da contabilidade</h4><ul>{content.contabilidade.map(i=><li key={i}>{i}</li>)}</ul></section>
   </div>
   {fr.aplica&&fr.faturamento>0&&<><h4>Fator R — pró-labore mínimo</h4>
    <table className="budget-table"><tbody>
     <tr><td>Faturamento mensal estimado</td><td>{money(fr.faturamento)}</td></tr>
     <tr><td>Pró-labore mínimo (28% do faturamento) para tender ao Anexo III</td><td>{money(fr.proLaboreMinimo)}/mês</td></tr>
     {fr.proLaboreInformado>0&&<tr><td>Pró-labore planejado ({(fr.percentual*100).toLocaleString('pt-BR',{maximumFractionDigits:1})}% do faturamento)</td>
       <td>{money(fr.proLaboreInformado)}/mês · Anexo {fr.anexo}</td></tr>}
    </tbody></table>
    <p className="budget-disclaimer">Folha considerada: somente o pró-labore bruto, salvo funcionários contratados.
     O enquadramento olha a janela de 12 meses; manter o percentual desde o primeiro mês evita cair no Anexo V.</p></>}
   {form.incluirComparativo==='sim'&&comparison.rows.length>0&&<><h4>Comparativo ilustrativo de regimes (custo tributário mensal estimado)</h4>
    <div className="table-scroll"><table className="budget-table budget-compare"><thead><tr>
     <th>Cenário</th><th>Faturamento/mês</th><th>Simples{comparison.comercio?' Anexo I':' Anexo III'}</th>
     {!comparison.comercio&&<th>Simples Anexo V</th>}<th>Lucro Presumido</th>{!comparison.comercio&&<th>Autônomo / CNPJ técnico</th>}
    </tr></thead><tbody>
     {comparison.rows.map(r=><tr key={r.label}><td>{r.label}</td><td>{money(r.monthly)}</td><td>{money(r.simplesIII)}</td>
       {!comparison.comercio&&<td>{money(r.simplesV)}</td>}<td>{money(r.presumido)}</td>
       {!comparison.comercio&&<td>{money(r.autonomo)}</td>}</tr>)}
    </tbody></table></div>
    <p className="budget-disclaimer">{comparison.premissas.join(' ')}</p></>}
   <div className="budget-sections">
    <section><h4>Está incluído</h4><ul>{terms.incluido.map(i=><li key={i}>{i}</li>)}</ul></section>
    <section><h4>Não está incluído</h4><ul>{terms.naoIncluido.map(i=><li key={i}>{i}</li>)}</ul></section>
    <section><h4>Documentos necessários do cliente</h4><ul>{terms.documentos.map(i=><li key={i}>{i}</li>)}</ul></section>
    <section><h4>Próximos passos</h4><ul>{terms.proximosPassos.map(i=><li key={i}>{i}</li>)}</ul></section>
   </div>
   <h4>Investimento</h4>
   <table className="budget-table"><tbody>
    {costs.map(r=><tr key={r.id}><td>{r.label}<small>{r.note}</small></td><td>{money(r.amount)}</td></tr>)}
    <tr className="budget-subtotal"><td>Subtotal de custas estimadas</td><td>{money(total.custas)}</td></tr>
    <tr><td>Honorários MetOn — {SERVICE_TYPES[form.tipo].verb}</td><td>{money(form.honorarioServico)}</td></tr>
    {extras.filter(r=>r.label||Number(r.amount)>0).map(r=><tr key={r.id}><td>{r.label||'Custa honorária adicional'}</td><td>{money(r.amount)}</td></tr>)}
    <tr className="budget-total"><td>Total inicial estimado</td><td>{money(total.totalInicial)}</td></tr>
    {total.mensalidade>0&&<><tr><td>Mensalidade contábil</td><td>{money(total.mensalidade)}/mês</td></tr>
    <tr><td>Primeiro mês (total inicial + mensalidade)</td><td>{money(total.primeiroMes)}</td></tr></>}
   </tbody></table>
   <p className="budget-obs"><b>Forma de pagamento:</b> {terms.pagamento}</p>
   {form.observacoes&&<p className="budget-obs">{form.observacoes}</p>}
   <div className="budget-sign"><span>{form.responsavelMeton||'MetOn Inteligência Contábil'}</span>
     <small>{budgetNumber} · emitido em {today} · validade até {validUntil}</small></div>
   <p className="budget-disclaimer">Custas de órgãos são estimativas de referência e podem variar conforme município, CNAE, metragem,
     capital social e tabela vigente na data do protocolo; o valor final é o da guia emitida. {total.aConfirmar>0?
     total.aConfirmar+' item(ns) marcado(s) como “a confirmar” ainda dependem dessa conferência.':''}
     Tributos mensais da empresa não estão incluídos neste total, salvo a mensalidade contábil quando informada.</p>
  </article>
 </div>;
}
