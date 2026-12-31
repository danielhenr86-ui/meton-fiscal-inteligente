import React,{useEffect,useMemo,useRef,useState} from 'react';
import {supabase} from './supabase';
import {exportMessage} from './proposalCycle.js';
import {exportStamp,issuedLine} from './exportStamp.js';
import {sendToClient} from './communication.js';
import {advanceFrom,advanceIntoTabContent} from './guidedFlow.js';
import BrandMark from './BrandMark';
import {Plus,Trash2,Download,Printer,RotateCcw,Calculator,Copy,Save,AlertTriangle,FolderOpen,RefreshCw,FilePlus2} from 'lucide-react';
import {SERVICE_TYPES,METON_CONTACT_LINE,accountantText,applyCnaeLookup,benefitText,blankCosts,blankForm,budgetFromPayload,budgetPayload,buildContent,buildTimeline,commercialTerms,duplicateDraft,fatorR,formatCnae,lookupCnae,nextMotivationalPhrase,normalizeSecondaryList,referenceCosts,regimeComparison,secondaryLine,totals,upsertDraft,validateBudget} from './budgetProposal.js';
const money=v=>Number(String(v??'').replace(',','.'))>0||v===0||v==='0'?Number(String(v).replace(',','.')).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'a informar';
const moneyOrZero=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export default function BudgetProposal({org,canWrite,notify,showError,companies=[],initialProposal,onSaved}){
 const key='meton-budget-draft-v3-'+(org||'local'); // v3: nasce limpo e neutro, sem valores pré-definidos
 const normalizeForm=f=>{const out={...blankForm(),...(f||{})};out.cnaesSecundarios=normalizeSecondaryList(out.cnaesSecundarios);
   if(!out.contatoMeton)out.contatoMeton=METON_CONTACT_LINE;if(!out.fraseMotivadora)out.fraseMotivadora=nextMotivationalPhrase('');return out};
 const [form,setForm]=useState(()=>{try{return normalizeForm(JSON.parse(localStorage.getItem(key)||'{}').form)}catch{return blankForm()}});
 const [costs,setCosts]=useState(()=>{try{return JSON.parse(localStorage.getItem(key)||'{}').costs||blankCosts(blankForm())}catch{return blankCosts(blankForm())}});
 const [extras,setExtras]=useState(()=>{try{return JSON.parse(localStorage.getItem(key)||'{}').extras||[]}catch{return[]}});
 const [touchedCosts,setTouchedCosts]=useState(false);
 const draftsKey='meton-budget-drafts-'+(org||'local');
 const [drafts,setDrafts]=useState(()=>{try{return JSON.parse(localStorage.getItem(draftsKey)||'[]')}catch{return[]}});
 const [draftName,setDraftName]=useState('');
 // Bloco B: orçamento no funil. clientKey identifica este rascunho no
 // banco (reenvio atualiza a mesma proposta, nunca duplica).
 const [clientKey,setClientKey]=useState(()=>{try{return JSON.parse(localStorage.getItem(key)||'{}').clientKey||crypto.randomUUID()}catch{return crypto.randomUUID()}});
 const [linkedCompanyId,setLinkedCompanyId]=useState('');
 const [savedProposal,setSavedProposal]=useState(null);
 const [savingFunnel,setSavingFunnel]=useState(false);
 const [funnelUnavailable,setFunnelUnavailable]=useState(false);
 const [exportText,setExportText]=useState('');
 const [exportTouched,setExportTouched]=useState(false);
 const savingRef=useRef(false);
 useEffect(()=>{if(!initialProposal?.budget_payload)return;
   const loaded=budgetFromPayload(initialProposal.budget_payload);
   if(loaded){setForm(normalizeForm(loaded.form));setCosts(loaded.costs);setExtras(loaded.extras);setTouchedCosts(true);}
   if(initialProposal.client_key)setClientKey(initialProposal.client_key);
   setLinkedCompanyId(initialProposal.company_id||'');
   setSavedProposal(initialProposal);
   // eslint-disable-next-line react-hooks/exhaustive-deps
 },[initialProposal?.id]);
 useEffect(()=>{try{localStorage.setItem(draftsKey,JSON.stringify(drafts))}catch{}},[draftsKey,drafts]);
 useEffect(()=>{try{localStorage.setItem(key,JSON.stringify({form,costs,extras,clientKey}))}catch{}},[key,form,costs,extras,clientKey]);
 const content=useMemo(()=>buildContent(form),[form]);
 useEffect(()=>{if(exportTouched)return;
   const dias=Number(form.validadeDias)||10;const d=new Date();d.setDate(d.getDate()+dias);
   setExportText(exportMessage({proposal:{kind:'orcamento',budget_type:form.tipo,
     budget_total_inicial:totals(form,costs,extras).totalInicial,
     honorarios_total:totals(form,costs,extras).honorarios,
     expires_on:d.toISOString().slice(0,10)},
     companyName:form.cliente,contactName:form.cliente}));
 },[form,costs,extras,exportTouched]);
 const total=useMemo(()=>totals(form,costs,extras),[form,costs,extras]);
 const fr=useMemo(()=>fatorR(form),[form]);
 const comparison=useMemo(()=>regimeComparison(form),[form]);
 const terms=useMemo(()=>commercialTerms(form),[form]);
 const timeline=useMemo(()=>buildTimeline(form),[form]);
 const accountant=useMemo(()=>accountantText(form),[form]);
 const benefit=useMemo(()=>benefitText(form),[form]);
 const warnings=useMemo(()=>validateBudget(form,costs),[form,costs]);
 const today=new Date().toLocaleDateString('pt-BR');
 const budgetNumber=form.numeroOrcamento||('ORC-'+new Date().toISOString().slice(0,10).replace(/-/g,''));
 const validUntil=useMemo(()=>{const dias=Number(form.validadeDias);if(!dias)return 'a definir';const d=new Date();d.setDate(d.getDate()+dias);return d.toLocaleDateString('pt-BR')},[form.validadeDias]);
 const set=(field,value)=>setForm(old=>{
   const next={...old,[field]:value};
   if(['tipo','cnaePrincipal','uf','conselho'].includes(field))
     setCosts(prev=>{const typed=Object.fromEntries(prev.map(r=>[r.id,r.amount]));
       return blankCosts(next).map(r=>({...r,amount:typed[r.id]??''}))});
   return next;
 });
 // CNAE: digitar só o número preenche a descrição oficial automaticamente
 // (principal e secundárias), sem apagar descrição editada manualmente.
 const setCnaePrincipal=value=>setForm(old=>{
   const r=applyCnaeLookup(old.cnaeDescricao,old.cnaeDescricaoAuto,value);
   const next={...old,cnaePrincipal:value,cnaeDescricao:r.descricao,cnaeDescricaoAuto:r.descricaoAuto};
   setCosts(prev=>{const typed=Object.fromEntries(prev.map(row=>[row.id,row.amount]));
     return blankCosts(next).map(row=>({...row,amount:typed[row.id]??''}))});
   return next;
 });
 const setSecondary=(index,patch)=>setForm(old=>({...old,
   cnaesSecundarios:normalizeSecondaryList(old.cnaesSecundarios).map((r,i)=>{
     if(i!==index)return r;
     if(patch.codigo!==undefined){const a=applyCnaeLookup(r.descricao,r.descricaoAuto,patch.codigo);
       return{codigo:patch.codigo,descricao:a.descricao,descricaoAuto:a.descricaoAuto}}
     return{...r,...patch};
   })}));
 const addSecondary=()=>setForm(old=>({...old,cnaesSecundarios:[...normalizeSecondaryList(old.cnaesSecundarios),{codigo:'',descricao:'',descricaoAuto:''}]}));
 const removeSecondary=index=>setForm(old=>({...old,cnaesSecundarios:normalizeSecondaryList(old.cnaesSecundarios).filter((_,i)=>i!==index)}));
 const cnaeLookup=useMemo(()=>lookupCnae(form.cnaePrincipal),[form.cnaePrincipal]);
 const setCost=(id,field,value)=>{setTouchedCosts(true);setCosts(old=>old.map(r=>r.id===id?{...r,[field]:value}:r))};
 const applyReference=()=>{setTouchedCosts(true);setCosts(referenceCosts(form));notify?.('Valores de referência aplicados como sugestão. Confira cada um na guia do órgão.')};
 const clear=()=>{setClientKey(crypto.randomUUID());setSavedProposal(null);setLinkedCompanyId('');const fresh=blankForm();fresh.fraseMotivadora=nextMotivationalPhrase(form.fraseMotivadora);setForm(fresh);setExtras([]);setTouchedCosts(false);setCosts(blankCosts(fresh));setDraftName('');notify?.('Nova proposta limpa, com frase nova.');};
 const saveDraft=()=>{const name=draftName.trim()||form.cliente.trim()||'Orçamento sem nome';
   const draft={id:crypto.randomUUID(),name,updatedAt:new Date().toISOString(),form,costs,extras};
   setDrafts(old=>upsertDraft(old,draft));notify?.('Rascunho salvo neste navegador: '+name);};
 const loadDraft=d=>{setForm(normalizeForm(d.form));setCosts(d.costs||blankCosts(d.form));setExtras(d.extras||[]);setTouchedCosts(true);setDraftName(d.name);notify?.('Rascunho aberto: '+d.name);};
 const saveToFunnel=async()=>{
  if(savingRef.current||!canWrite)return;
  if(!form.cliente.trim()){showError?.('Informe o cliente/prospecto antes de salvar o orçamento no funil.');return;}
  savingRef.current=true;setSavingFunnel(true);
  try{
   const {data,error}=await supabase.rpc('save_budget_proposal',{
     _org_id:org,_client_key:clientKey,
     _payload:budgetPayload(form,costs,extras),
     _company_id:linkedCompanyId||null});
   if(error)throw error;
   setSavedProposal(data);setFunnelUnavailable(false);
   notify?.(data?.created?'Orçamento salvo no funil comercial (código '+(data.id||'').slice(0,8).toUpperCase()+'). Emita, gere o link de aceite e acompanhe o follow-up no ciclo abaixo.'
     :'Orçamento atualizado no funil, sem duplicar (código '+(data?.id||'').slice(0,8).toUpperCase()+').');
   onSaved?.(data);
  }catch(error){
   if(error?.code==='PGRST202'||/Could not find the function|function .* does not exist/i.test(error?.message||'')){
     setFunnelUnavailable(true);
     showError?.('A migration do Bloco B ainda não foi aplicada neste banco: o orçamento continua salvo neste navegador, mas ainda não entra no funil.');
   }else showError?.(error?.message||'Não foi possível salvar o orçamento no funil.');
  }finally{savingRef.current=false;setSavingFunnel(false);}
 };
 const exportJson=()=>{
  const blob=new Blob([JSON.stringify({emitido_em:exportStamp(),form,costs,extras,content,total,validUntil},null,2)],{type:'application/json'});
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
   <p className="muted">Formulário limpo e neutro: nada vem pré-definido. Conteúdo e totais se montam do que você preencher. Ao escolher uma opção definida, o foco avança para o próximo item; voltar e navegar livremente continua possível. Rascunho salvo neste navegador e, ao salvar no funil, proposta de verdade no banco.</p></div>
   <div className="inline-actions"><button className="secondary" onClick={clear}><FilePlus2 size={15}/> Nova proposta</button></div></div>
   <div className="segmented budget-type" role="tablist" aria-label="Tipo de serviço">
    {Object.entries(SERVICE_TYPES).map(([id,item])=><button key={id} type="button" role="tab" aria-selected={form.tipo===id}
      className={form.tipo===id?'selected':''} onClick={e=>{set('tipo',id);advanceIntoTabContent(e.currentTarget);}}>{item.label}</button>)}
   </div>
   {warnings.length>0&&<div className="budget-warnings" role="alert" aria-live="polite">
     <b><AlertTriangle size={15}/> Confira antes de enviar (não bloqueia a geração)</b>
     <ul>{warnings.map(w=><li key={w}>{w}</li>)}</ul></div>}
   <div className="form-grid budget-grid">
    {field('Cliente / prospect','cliente',{placeholder:'Nome do cliente ou da empresa'})}
    {field('CPF/CNPJ (opcional)','documento')}
    {field('Contato (WhatsApp/e-mail)','contato')}
    <label className="field">Empresa já cadastrada (opcional)<select value={linkedCompanyId} disabled={!canWrite}
      onChange={e=>setLinkedCompanyId(e.target.value)}>
      <option value="">Sem empresa vinculada (prospecto)</option>
      {companies.filter(c=>c.status==='ativa'&&!c.is_demo).map(c=><option key={c.id} value={c.id}>{c.razao_social} · {c.cnpj}</option>)}
    </select><small>Abertura pode ficar sem vínculo; a empresa é vinculada na conversão, após o aceite.</small></label>
    <label className="field">Natureza jurídica<select value={form.natureza} disabled={!canWrite} onChange={e=>{set('natureza',e.target.value);advanceFrom(e.currentTarget);}}>
      {['','SLU — Sociedade Limitada Unipessoal','LTDA — Sociedade Limitada','Empresário Individual','MEI','Sociedade Simples','Outra'].map(v=><option key={v||'vazio'} value={v}>{v||'Selecione'}</option>)}</select></label>
    <label className="field">Porte<select value={form.porte} disabled={!canWrite} onChange={e=>{set('porte',e.target.value);advanceFrom(e.currentTarget);}}>
      {['','MEI','ME — Microempresa','EPP — Empresa de Pequeno Porte','Demais'].map(v=><option key={v||'vazio'} value={v}>{v||'Selecione'}</option>)}</select></label>
    <label className="field">Regime tributário pretendido<select value={form.regime} disabled={!canWrite} onChange={e=>{set('regime',e.target.value);advanceFrom(e.currentTarget);}}>
      {['','Simples Nacional','Lucro Presumido','Lucro Real','MEI / Simei','A definir'].map(v=><option key={v||'vazio'} value={v}>{v||'Selecione'}</option>)}</select></label>
    <label className="field">CNAE principal<input value={form.cnaePrincipal} disabled={!canWrite}
      placeholder="0000-0/00" inputMode="numeric" onChange={e=>setCnaePrincipal(e.target.value)}/>
      <small>{cnaeLookup.found?'Descrição oficial (IBGE) preenchida automaticamente — editável ao lado.'
        :cnaeLookup.digits.length===7?'CNAE não encontrado na tabela oficial: confira o número ou preencha a descrição manualmente.'
        :'Digite só o número, com ou sem pontuação: a descrição é preenchida automaticamente.'}</small></label>
    {field('Descrição da atividade principal','cnaeDescricao',{placeholder:'Preenchida pelo número do CNAE; editável'})}
    {field('Município','municipio')}{field('UF','uf',{maxLength:2})}
    {field('Nº de sócios','socios',{type:'number',min:0})}
    <label className="field">Funcionários<select value={form.funcionarios} disabled={!canWrite} onChange={e=>{set('funcionarios',e.target.value);advanceFrom(e.currentTarget);}}>
      <option value="">Selecione</option><option value="nao">Não</option><option value="sim">Sim</option></select></label>
    {field('Conselho de classe (se houver)','conselho',{placeholder:'Se houver conselho de classe'})}
    {field('Honorários MetOn — '+SERVICE_TYPES[form.tipo].verb+' (R$)','honorarioServico',{type:'number',min:0,step:'0.01'})}
    {field('Mensalidade contábil (R$/mês, se houver)','mensalidade',{type:'number',min:0,step:'0.01'})}
    {field('Validade da proposta (dias)','validadeDias',{type:'number',min:1})}
   </div>
   <div className="panel-title budget-subtitle"><div><h3>CNAEs secundários</h3>
    <p className="muted">Adicione quantos forem necessários: digitar só o número preenche a descrição oficial automaticamente, editável.</p></div>
    <button className="secondary" disabled={!canWrite} onClick={addSecondary}><Plus size={15}/> Adicionar CNAE secundário</button></div>
   {normalizeSecondaryList(form.cnaesSecundarios).map((row,index)=>{
     const look=lookupCnae(row.codigo);
     return <div className="budget-secondary" key={index}>
      <label className="field">CNAE secundário {index+1}<input value={row.codigo} disabled={!canWrite}
        placeholder="0000-0/00" inputMode="numeric" onChange={e=>setSecondary(index,{codigo:e.target.value})}/>
        <small>{look.found?'Descrição oficial (IBGE) preenchida automaticamente — editável.'
          :look.digits.length===7?'Não encontrado na tabela oficial: confira o número ou preencha manualmente.'
          :'Só o número, com ou sem pontuação.'}</small></label>
      <label className="field">Descrição da atividade secundária<input value={row.descricao} disabled={!canWrite}
        placeholder="Preenchida pelo número do CNAE; editável" onChange={e=>setSecondary(index,{descricao:e.target.value})}/></label>
      <button className="icon-button" aria-label={'Remover CNAE secundário '+(index+1)} disabled={!canWrite}
        onClick={()=>removeSecondary(index)}><Trash2 size={16}/></button>
     </div>})}
   <div className="panel-title budget-subtitle"><div><h3>Fator R e comparativo de regimes</h3>
    <p className="muted">Para atividades sujeitas ao Fator R, o pró-labore mínimo de 28% é calculado do faturamento estimado.</p></div></div>
   <div className="form-grid budget-grid">
    {field('Faturamento mensal estimado (R$)','faturamentoEstimado',{type:'number',min:0,step:'0.01',placeholder:'Valor mensal estimado'})}
    {field('Pró-labore mensal planejado (R$)','proLabore',{type:'number',min:0,step:'0.01',placeholder:'Valor mensal planejado'})}
    {field('ISS estimado p/ comparativo (%)','aliquotaIss',{type:'number',min:0,step:'0.1'})}
    <label className="field">Quadro do Fator R na proposta<select value={form.incluirFatorR} disabled={!canWrite} onChange={e=>{set('incluirFatorR',e.target.value);advanceFrom(e.currentTarget);}}>
      <option value="auto">Automático pela atividade</option><option value="sim">Incluir</option><option value="nao">Não incluir</option></select></label>
    <label className="field">Comparativo de regimes na proposta<select value={form.incluirComparativo} disabled={!canWrite} onChange={e=>{set('incluirComparativo',e.target.value);advanceFrom(e.currentTarget);}}>
      <option value="sim">Incluir (simulação ilustrativa)</option><option value="nao">Não incluir</option></select></label>
   </div>
   {fr.aplica&&<p className={'budget-fatorr '+(fr.anexo==='V'?'risk':'ok')} aria-live="polite">
     Fator R: pró-labore mínimo de <b>{moneyOrZero(fr.proLaboreMinimo)}/mês</b> (28% de {moneyOrZero(fr.faturamento)}).
     {fr.percentual!==null?' Informado: '+(fr.percentual*100).toLocaleString('pt-BR',{maximumFractionDigits:1})+'% → Anexo '+fr.anexo+'.':''} {fr.alerta}</p>}
   <div className="panel-title budget-subtitle"><div><h3>Condições comerciais e identidade</h3>
    <p className="muted">Pagamento, incluído/não incluído, documentos e próximos passos entram na proposta automaticamente.</p></div></div>
   <div className="form-grid budget-grid">
    <label className="field">Forma de pagamento dos honorários<select value={form.formaPagamento} disabled={!canWrite} onChange={e=>{set('formaPagamento',e.target.value);advanceFrom(e.currentTarget);}}>
      <option value="">Selecione</option><option value="avista">À vista na aprovação</option><option value="parcelado">Parcelado</option><option value="entrada">Entrada + parcelas</option></select></label>
    {field('Nº de parcelas','parcelas',{type:'number',min:1})}
    {field('Entrada (%)','entradaPercentual',{type:'number',min:0,max:100})}
    {field('Nº do orçamento','numeroOrcamento',{placeholder:budgetNumber})}
    {field('Contato MetOn na proposta','contatoMeton',{placeholder:METON_CONTACT_LINE})}
   </div>
   <div className="panel-title budget-subtitle"><div><h3>Contador responsável</h3>
    <p className="muted">Nome e CRC aparecem descritos na proposta. Nada vem pré-preenchido.</p></div></div>
   <div className="form-grid budget-grid">
    {field('Nome do contador responsável','contadorNome',{placeholder:'Nome completo'})}
    {field('CRC','contadorCrc',{placeholder:'Ex.: CRC-GO 000000/O-0'})}
   </div>
   <label className="field">Papel do contador responsável neste serviço<textarea value={form.contadorPapel} disabled={!canWrite}
     onChange={e=>set('contadorPapel',e.target.value)} placeholder="Em branco, entra a descrição padrão do papel. Edite se quiser personalizar."/></label>
   <div className="panel-title budget-subtitle"><div><h3>Benefício e frase da proposta</h3>
    <p className="muted">A proposta abre pelo benefício/valor; o investimento vem depois. A frase muda a cada nova proposta.</p></div></div>
   <label className="field">Texto de benefício (editável)<textarea value={form.beneficio} disabled={!canWrite}
     onChange={e=>set('beneficio',e.target.value)} placeholder={benefit}/></label>
   <div className="budget-draft-save">
     <label className="field">Frase motivadora<input value={form.fraseMotivadora} disabled={!canWrite}
       onChange={e=>set('fraseMotivadora',e.target.value)}/></label>
     <button className="secondary" disabled={!canWrite}
       onClick={()=>set('fraseMotivadora',nextMotivationalPhrase(form.fraseMotivadora))}><RefreshCw size={15}/> Trocar frase</button>
   </div>
   <label className="field">Observações para a proposta<textarea value={form.observacoes} disabled={!canWrite}
     onChange={e=>set('observacoes',e.target.value)} placeholder="Condições de pagamento, prazo estimado, documentos necessários..."/></label>

   <div className="panel-title budget-subtitle"><div><h3>Custas estimadas por órgão</h3>
    <p className="muted">Valores nascem em branco para você preencher. A referência é só uma sugestão opcional, acionada por você.</p></div>
    <button className="secondary" onClick={applyReference}><Calculator size={15}/> Usar valores de referência (opcional)</button></div>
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
   <div className="panel-title budget-subtitle"><div><h3>Funil comercial</h3>
    <p className="muted">Salvar no funil grava este orçamento como proposta no banco: entra no ciclo abaixo com emissão, link de aceite, follow-up no 7º e no 9º dia e conversão. Salvar de novo atualiza a mesma proposta, sem duplicar.</p></div></div>
   {funnelUnavailable&&<div className="budget-warnings" role="alert"><b><AlertTriangle size={15}/> Migration do Bloco B não aplicada</b>
     <p>O orçamento continua salvo neste navegador. Aplicar <code>20261231010000_blocoB_orcamento_funil.sql</code> e publicar a função <code>proposta-aceite</code> ativa o funil para orçamentos.</p></div>}
   {savedProposal&&<p className="proposal-saved" role="status">No funil: código <b>{String(savedProposal.id||'').slice(0,8).toUpperCase()}</b> · status {savedProposal.status||'draft'} · total inicial {moneyOrZero(savedProposal.budget_total_inicial??total.totalInicial)}. Emitir, aceite e follow-up ficam no ciclo comercial abaixo.</p>}
   <div className="budget-actions">
     <button className="primary" disabled={!canWrite||savingFunnel} onClick={saveToFunnel}><Save size={15}/> {savingFunnel?'Salvando no funil...':savedProposal?'Atualizar orçamento no funil':'Salvar orçamento no funil'}</button>
   </div>
   <div className="panel-title budget-subtitle"><div><h3>Rascunhos neste navegador</h3>
    <p className="muted">Vários orçamentos nomeados, duplicáveis, guardados localmente como cópia de trabalho.</p></div></div>
   <div className="budget-draft-save">
     <label className="field">Nome do rascunho<input value={draftName} disabled={!canWrite}
       placeholder={form.cliente||'Nome para identificar o rascunho'} onChange={e=>setDraftName(e.target.value)}/></label>
     <button className="secondary" disabled={!canWrite} onClick={saveDraft}><Save size={15}/> Salvar rascunho</button>
   </div>
   {drafts.length>0&&<ul className="budget-drafts">{drafts.map(d=><li key={d.id}>
     <span><b>{d.name}</b><small>{new Date(d.updatedAt).toLocaleString('pt-BR')}</small></span>
     <span className="inline-actions">
       <button type="button" onClick={()=>loadDraft(d)}><FolderOpen size={14}/> Abrir</button>
       <button type="button" onClick={()=>setDrafts(old=>upsertDraft(old,duplicateDraft(d,crypto.randomUUID(),new Date().toISOString())))}><Copy size={14}/> Duplicar</button>
       <button type="button" aria-label={'Excluir rascunho '+d.name} onClick={()=>setDrafts(old=>old.filter(x=>x.id!==d.id))}><Trash2 size={14}/></button>
     </span></li>)}</ul>}
   <div className="panel-title budget-subtitle"><div><h3>Enviar arquivo + mensagem</h3>
    <p className="muted">O PDF sai objetivo e sem cores (preto, branco e cinza), só o que será feito, valores e condições. Anexe o arquivo e acompanhe com esta mensagem breve — edite se quiser, nada é enviado automaticamente.</p></div></div>
   <label className="field">Mensagem que acompanha o arquivo<textarea value={exportText} rows={4} maxLength={600}
     onChange={e=>{setExportText(e.target.value);setExportTouched(true);}}/></label>
   <div className="budget-actions">
     <button className="secondary" onClick={exportJson}><Download size={15}/> Exportar dados (JSON)</button>
     <button className="primary" onClick={print}><Printer size={16}/> Imprimir / salvar proposta em PDF</button>
     <button className="secondary" onClick={async()=>{try{await navigator.clipboard.writeText(exportText);notify?.('Mensagem copiada.');}catch{showError?.('Não foi possível copiar. Selecione o texto manualmente.');}}}><Copy size={15}/> Copiar mensagem</button>
     <button className="secondary" disabled={!form.contato} onClick={async()=>{
       try{const canal=form.contato.includes('@')?'email':'whatsapp';
         const aviso=await sendToClient({org,companyId:linkedCompanyId||null,contactId:null,canal,
           destino:form.contato,assunto:'Orçamento MetOn — '+SERVICE_TYPES[form.tipo].label,
           mensagem:exportText,contexto:'proposta_exportacao',referenciaId:savedProposal?.id||null});
         notify?.(aviso||'Mensagem aberta no aplicativo. Anexe o PDF e envie por lá; o sistema não envia sozinho.');
       }catch(e){showError?.(e.message||'Não foi possível abrir o aplicativo de envio.');}
     }}>Abrir WhatsApp/e-mail</button>
   </div>
  </section>

  <article className="panel budget-print" aria-label="Prévia da proposta">
   <header className="budget-print-head"><div className="budget-print-brand"><BrandMark className="brand-mark-print"/><div><span className="eyebrow">METON INTELIGÊNCIA CONTÁBIL</span>
     <h3>Proposta de {SERVICE_TYPES[form.tipo].label.toLowerCase()}</h3>
     <p>Preparada para <b>{form.cliente||'cliente a informar'}</b>{form.documento?' · '+form.documento:''}</p></div></div>
     <div className="budget-valid"><small>{budgetNumber} · {issuedLine()}</small><b>Validade até {validUntil}</b>
     <small>{form.contatoMeton||METON_CONTACT_LINE}</small></div></header>
   <div className="budget-benefit"><h4>O que você ganha com este serviço</h4><p>{benefit}</p>
     {form.fraseMotivadora&&<p className="budget-phrase">“{form.fraseMotivadora}”</p>}</div>
   {(()=>{const parts=[form.natureza,form.porte,form.regime,
     form.cnaePrincipal?'CNAE '+formatCnae(form.cnaePrincipal)+(form.cnaeDescricao?' — '+form.cnaeDescricao:''):'',
     [form.municipio,form.uf].filter(Boolean).join('/'),
     form.socios?form.socios+' sócio(s)':'',
     form.funcionarios==='sim'?'com funcionários':form.funcionarios==='nao'?'sem funcionários':''].filter(Boolean);
     return parts.length>0&&<p className="budget-structure">{parts.join(' · ')}
       {secondaryLine(form.cnaesSecundarios)&&<><br/>CNAEs secundários: {secondaryLine(form.cnaesSecundarios)}</>}</p>})()}
   <h4>Linha do tempo — como o serviço avança</h4>
   <ol className="budget-timeline">{timeline.map((step,i)=><li key={step.titulo+i}>
     <span className="budget-step-dot" aria-hidden="true">{i+1}</span>
     <div><b>{step.titulo}</b>
       <span className={'budget-owner owner-'+step.responsavel}>{step.responsavel==='contabilidade'?'Contabilidade':step.responsavel==='cliente'?'Cliente':'Juntos'}</span>
       <p>{step.descricao}</p></div></li>)}</ol>
   <div className="budget-obligations">
    <section className="budget-obligation accounting"><h4>Serviços e obrigações da contabilidade</h4><p className="budget-obligation-note">Serviços na linha do tempo acima; rotina e obrigações abaixo.</p>
      <ul>{content.contabilidade.map(i=><li key={i}>{i}</li>)}</ul></section>
    <section className="budget-obligation client"><h4>Obrigações do cliente</h4>
      <ul>{content.cliente.map(i=><li key={i}>{i}</li>)}</ul>
      <h4 className="budget-obligation-sub">Obrigatoriedades da atividade</h4>
      <ul>{content.obrigatoriedades.map(i=><li key={i}>{i}</li>)}</ul></section>
   </div>
   {fr.aplica&&fr.faturamento>0&&<p className="budget-fator-line"><b>Fator R:</b> faturamento estimado {moneyOrZero(fr.faturamento)}/mês ·
    pró-labore mínimo de <b>{moneyOrZero(fr.proLaboreMinimo)}/mês</b> (28%, só pró-labore bruto) para tender ao Anexo III
    {fr.proLaboreInformado>0?' · planejado '+moneyOrZero(fr.proLaboreInformado)+' ('+(fr.percentual*100).toLocaleString('pt-BR',{maximumFractionDigits:1})+'%) → Anexo '+fr.anexo:''}.
    Manter desde o 1º mês (janela de 12 meses) evita o Anexo V.</p>}
   {form.incluirComparativo==='sim'&&comparison.rows.length>0&&<><h4>Comparativo ilustrativo de regimes (tributo mensal estimado)</h4>
    <div className="table-scroll"><table className="budget-table budget-compare"><thead><tr>
     <th>Cenário</th><th>Faturamento/mês</th><th>Simples{comparison.comercio?' Anexo I':' Anexo III'}</th>
     {!comparison.comercio&&<th>Simples Anexo V</th>}<th>Lucro Presumido</th>{!comparison.comercio&&<th>Autônomo / CNPJ técnico</th>}
    </tr></thead><tbody>
     {comparison.rows.map(r=><tr key={r.label}><td>{r.label}</td><td>{moneyOrZero(r.monthly)}</td><td>{moneyOrZero(r.simplesIII)}</td>
       {!comparison.comercio&&<td>{moneyOrZero(r.simplesV)}</td>}<td>{moneyOrZero(r.presumido)}</td>
       {!comparison.comercio&&<td>{moneyOrZero(r.autonomo)}</td>}</tr>)}
    </tbody></table></div>
    <p className="budget-disclaimer">Simulação ilustrativa, faturamento estável, tabelas do Simples de 2026; premissas completas no estudo de enquadramento. Não inclui honorários, anuidades nem folha.</p></>}
   <div className="budget-sections">
    <section><h4>Está incluído</h4><ul>{terms.incluido.map(i=><li key={i}>{i}</li>)}</ul></section>
    <section><h4>Não está incluído</h4><ul>{terms.naoIncluido.map(i=><li key={i}>{i}</li>)}</ul></section>
    <section><h4>Documentos necessários do cliente</h4><ul>{terms.documentos.map(i=><li key={i}>{i}</li>)}</ul></section>
    <section><h4>Próximos passos</h4><ul>{terms.proximosPassos.map(i=><li key={i}>{i}</li>)}</ul></section>
   </div>
   <h4>Investimento</h4>
   <table className="budget-table"><tbody>
    {costs.map(r=><tr key={r.id}><td>{r.label}{r.confirm?' (a confirmar)':''}</td><td>{money(r.amount)}</td></tr>)}
    <tr className="budget-subtotal"><td>Subtotal de custas estimadas</td><td>{moneyOrZero(total.custas)}</td></tr>
    <tr><td>Honorários MetOn — {SERVICE_TYPES[form.tipo].verb}</td><td>{money(form.honorarioServico)}</td></tr>
    {extras.filter(r=>r.label||Number(r.amount)>0).map(r=><tr key={r.id}><td>{r.label||'Custa honorária adicional'}</td><td>{money(r.amount)}</td></tr>)}
    <tr className="budget-total"><td>Total inicial estimado</td><td>{moneyOrZero(total.totalInicial)}</td></tr>
    {total.mensalidade>0&&<tr><td>Mensalidade contábil · primeiro mês (inicial + mensalidade)</td>
      <td>{moneyOrZero(total.mensalidade)}/mês · {moneyOrZero(total.primeiroMes)}</td></tr>}
   </tbody></table>
   <div className="budget-accountant"><h4>Contador responsável</h4>
     <p><b>{accountant.nome}</b> · {accountant.crc}</p><p>{accountant.papel}</p></div>
   <p className="budget-obs"><b>Forma de pagamento:</b> {form.formaPagamento?terms.pagamento:'a definir na aprovação da proposta; custas de órgãos pagas nas guias, nas datas de cada protocolo.'}</p>
   {form.observacoes&&<p className="budget-obs">{form.observacoes}</p>}
   <div className="budget-sign"><span>{accountant.completo?accountant.nome+' · '+accountant.crc:'MetOn Inteligência Contábil'}</span>
     <small>MetOn Inteligência Contábil</small></div>
   <p className="budget-disclaimer">Valores informados nesta proposta; custas de órgãos só fecham na guia, na data do protocolo
     {total.aConfirmar>0?' ('+total.aConfirmar+' item(ns) a confirmar)':''}. Tributos mensais da empresa não estão neste total.</p>
   <footer className="budget-print-foot">MetOn Inteligência Contábil · {form.contatoMeton||METON_CONTACT_LINE} · {issuedLine()}</footer>
  </article>
 </div>;
}
