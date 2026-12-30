import React,{useEffect,useMemo,useState} from 'react';
import {Plus,Trash2,Download,Printer,RotateCcw,Calculator} from 'lucide-react';
import {SERVICE_TYPES,buildContent,defaultCosts,totals} from './budgetProposal';
const money=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const blank={tipo:'abertura',cliente:'',documento:'',contato:'',natureza:'SLU — Sociedade Limitada Unipessoal',porte:'ME — Microempresa',regime:'Simples Nacional',cnaePrincipal:'',cnaeDescricao:'',cnaesSecundarios:'',municipio:'Anápolis',uf:'GO',socios:'1',funcionarios:'nao',conselho:'',honorarioServico:'',mensalidade:'',validadeDias:'10',observacoes:''};
export default function BudgetProposal({org,canWrite,notify}){
 const key='meton-budget-draft-'+(org||'local');
 const [form,setForm]=useState(()=>{try{return{...blank,...JSON.parse(localStorage.getItem(key)||'{}').form}}catch{return blank}});
 const [costs,setCosts]=useState(()=>{try{return JSON.parse(localStorage.getItem(key)||'{}').costs||defaultCosts(blank)}catch{return defaultCosts(blank)}});
 const [extras,setExtras]=useState(()=>{try{return JSON.parse(localStorage.getItem(key)||'{}').extras||[]}catch{return[]}});
 const [touchedCosts,setTouchedCosts]=useState(false);
 useEffect(()=>{try{localStorage.setItem(key,JSON.stringify({form,costs,extras}))}catch{}},[key,form,costs,extras]);
 const content=useMemo(()=>buildContent(form),[form]);
 const total=useMemo(()=>totals(form,costs,extras),[form,costs,extras]);
 const validUntil=useMemo(()=>{const d=new Date();d.setDate(d.getDate()+(Number(form.validadeDias)||10));return d.toLocaleDateString('pt-BR')},[form.validadeDias]);
 const set=(field,value)=>setForm(old=>{
   const next={...old,[field]:value};
   if(['tipo','cnaePrincipal','uf','conselho'].includes(field)&&!touchedCosts)setCosts(defaultCosts(next));
   return next;
 });
 const setCost=(id,field,value)=>{setTouchedCosts(true);setCosts(old=>old.map(r=>r.id===id?{...r,[field]:value}:r))};
 const resetCosts=()=>{setTouchedCosts(false);setCosts(defaultCosts(form));notify?.('Custas recalculadas pela tabela de referência.')};
 const clear=()=>{setForm(blank);setExtras([]);setTouchedCosts(false);setCosts(defaultCosts(blank));};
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
   <div className="budget-actions">
     <button className="secondary" onClick={exportJson}><Download size={15}/> Exportar dados (JSON)</button>
     <button className="primary" onClick={print}><Printer size={16}/> Imprimir / salvar proposta em PDF</button>
   </div>
  </section>

  <article className="panel budget-print" aria-label="Prévia da proposta">
   <header className="budget-print-head"><div><span className="eyebrow">METON INTELIGÊNCIA CONTÁBIL</span>
     <h3>Proposta de {SERVICE_TYPES[form.tipo].label.toLowerCase()}</h3>
     <p>Preparada para <b>{form.cliente||'cliente a informar'}</b>{form.documento?' · '+form.documento:''}</p></div>
     <div className="budget-valid"><small>Validade</small><b>até {validUntil}</b></div></header>
   <p className="budget-structure">{form.natureza} · {form.porte} · {form.regime} · CNAE {form.cnaePrincipal||'a informar'}
     {form.cnaeDescricao?' — '+form.cnaeDescricao:''} · {form.municipio}/{form.uf} · {form.socios} sócio(s) ·
     {form.funcionarios==='sim'?' com funcionários':' sem funcionários'}</p>
   <div className="budget-sections">
    <section><h4>O que será feito</h4><ul>{content.escopo.map(i=><li key={i}>{i}</li>)}</ul></section>
    <section><h4>Obrigatoriedades da atividade</h4><ul>{content.obrigatoriedades.map(i=><li key={i}>{i}</li>)}</ul></section>
    <section><h4>Obrigações do cliente</h4><ul>{content.cliente.map(i=><li key={i}>{i}</li>)}</ul></section>
    <section><h4>Obrigações da contabilidade</h4><ul>{content.contabilidade.map(i=><li key={i}>{i}</li>)}</ul></section>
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
   {form.observacoes&&<p className="budget-obs">{form.observacoes}</p>}
   <p className="budget-disclaimer">Custas de órgãos são estimativas de referência e podem variar conforme município, CNAE, metragem,
     capital social e tabela vigente na data do protocolo; o valor final é o da guia emitida. {total.aConfirmar>0?
     total.aConfirmar+' item(ns) marcado(s) como “a confirmar” ainda dependem dessa conferência.':''}
     Tributos mensais da empresa não estão incluídos neste total, salvo a mensalidade contábil quando informada.</p>
  </article>
 </div>;
}
