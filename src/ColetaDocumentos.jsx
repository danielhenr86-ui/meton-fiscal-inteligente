import React,{useMemo,useState} from 'react';
import {advanceIntoTabContent} from './guidedFlow.js';
import {supabase} from './supabase';
import {collectionLink,hashToken,logCommunication,newCollectionToken,sendToClient,validEmail,whatsappDigits} from './communication';
import {CheckCircle2,Copy,Link2,Mail,MessageCircle,Plus,RefreshCw,Send,TriangleAlert,Users,X} from 'lucide-react';

// Bloco 5 (auditoria 27/12/2026): contatos do cliente + coleta de documentos.
// Solicitação rastreável por empresa/competência com checklist, link público
// de upload com token (no banco só o hash), lembrete de faltante e log de
// todo envio. O link puro só existe na criação/regeneração: perdeu, regenera.
const TEMPLATES=[
 {id:'mensal',nome:'Fechamento mensal',descricao:'Extrato, notas e folha da competência',itens:['Extrato bancário (OFX ou PDF)','Notas fiscais emitidas','Notas fiscais recebidas / compras','Folha de pagamento e ponto','Comprovantes de pagamento de guias']},
 {id:'admissao',nome:'Admissão de funcionário',descricao:'Documentos para registrar empregado',itens:['RG e CPF do funcionário','CTPS / PIS','Comprovante de residência','Exame admissional','Dados bancários para salário']},
 {id:'abertura',nome:'Abertura / alteração',descricao:'Contrato e documentos dos sócios',itens:['RG e CPF dos sócios','Comprovante de residência dos sócios','IPTU / contrato do imóvel da sede','Certidão de casamento dos sócios (se houver)']},
 {id:'avulso',nome:'Pedido avulso',descricao:'Checklist livre, um item por linha',itens:[]}
];
const STATUS_LABEL={pendente:'Aguardando envio',parcial:'Parcial',recebida:'Recebida',cancelada:'Cancelada'};
const fmtDate=value=>value?new Date(String(value).slice(0,10)+'T12:00:00').toLocaleDateString('pt-BR'):'—';
const fmtCompetencia=value=>{if(!value)return '—';const [y,m]=String(value).slice(0,7).split('-');return m&&y?m+'/'+y:'—';};
const todayISO=()=>new Date().toISOString().slice(0,10);

function Modal({title,onClose,children}){
 return <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-label={title}><header><h3>{title}</h3><button onClick={onClose} aria-label="Fechar"><X size={18}/></button></header>{children}</section></div>;
}

export default function ColetaDocumentos({data,org,canWrite,reload,notify,showError}){
 const [tab,setTab]=useState('solicitacoes');
 const [filter,setFilter]=useState('abertas');
 const [creating,setCreating]=useState(false);
 const [editingContact,setEditingContact]=useState(null);
 const [freshLink,setFreshLink]=useState(null); // {requestId,url} só nesta sessão
 const [busy,setBusy]=useState(false);
 const [formError,setFormError]=useState('');
 const [templateId,setTemplateId]=useState('mensal');
 const [companyId,setCompanyId]=useState('');

 const companies=useMemo(()=>(data.companies||[]).filter(c=>!c.is_demo&&c.status!=='inativa'),[data.companies]);
 const contacts=data.contacts||[];
 const requests=data.document_requests||[];
 const items=data.document_request_items||[];
 const logs=data.communication_log||[];
 const migrationMissing=data.__missingTables?.includes('document_requests');
 const companyName=id=>data.companies?.find(c=>c.id===id)?.razao_social||'Empresa';
 const contactOf=id=>contacts.find(c=>c.id===id);
 const itemsOf=requestId=>items.filter(i=>i.request_id===requestId);
 const missingOf=request=>itemsOf(request.id).filter(i=>i.obrigatorio&&i.status==='pendente');

 const open=requests.filter(r=>['pendente','parcial'].includes(r.status));
 const dueSoon=open.filter(r=>r.prazo&&r.prazo>=todayISO()&&r.prazo<=new Date(Date.now()+3*864e5).toISOString().slice(0,10));
 const missingTotal=open.reduce((sum,r)=>sum+missingOf(r).length,0);
 const receivedMonth=requests.filter(r=>r.status==='recebida'&&(r.completed_at||'').slice(0,7)===todayISO().slice(0,7)).length;
 const visible=requests.filter(r=>filter==='todas'||(filter==='abertas'?['pendente','parcial'].includes(r.status):r.status===filter))
  .sort((a,b)=>String(a.prazo||'9999').localeCompare(String(b.prazo||'9999')));

 async function guard(fn){
  if(busy)return;setBusy(true);setFormError('');
  try{await fn();}
  catch(e){setFormError(e.message||'Não foi possível concluir.');showError(e.message||'Não foi possível concluir.');}
  finally{setBusy(false);}
 }

 async function createRequest(e){
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.currentTarget));
  await guard(async()=>{
   if(!f.company_id)throw Error('Selecione a empresa.');
   const rotulos=String(f.itens||'').split('\n').map(s=>s.trim()).filter(Boolean);
   if(!rotulos.length)throw Error('Liste ao menos um documento solicitado, um por linha.');
   const token=newCollectionToken();
   const expires=new Date(Date.now()+Number(f.validade_dias||14)*864e5).toISOString();
   const {data:request,error}=await supabase.from('document_requests').insert({
    org_id:org,company_id:f.company_id,contact_id:f.contact_id||null,
    titulo:f.titulo?.trim()||'Documentos da competência '+fmtCompetencia(f.competencia),
    instrucoes:f.instrucoes?.trim()||null,
    competencia:f.competencia?f.competencia+'-01':null,
    prazo:f.prazo||null,token_hash:await hashToken(token),expires_at:expires
   }).select('*').single();
   if(error)throw error;
   const {error:itemsError}=await supabase.from('document_request_items').insert(rotulos.map(rotulo=>({org_id:org,request_id:request.id,rotulo})));
   if(itemsError)throw itemsError;
   setFreshLink({requestId:request.id,url:collectionLink(token)});
   setCreating(false);
   notify('Solicitação criada. Copie ou envie o link agora: ele não fica salvo em texto puro.');
   await reload();
  });
 }

 async function regenerateLink(request){
  await guard(async()=>{
   const token=newCollectionToken();
   const {error}=await supabase.from('document_requests')
    .update({token_hash:await hashToken(token),revoked_at:null,expires_at:new Date(Date.now()+14*864e5).toISOString(),updated_at:new Date().toISOString()})
    .eq('id',request.id).eq('org_id',org);
   if(error)throw error;
   setFreshLink({requestId:request.id,url:collectionLink(token)});
   notify('Link novo gerado. O link anterior parou de funcionar.');
   await reload();
  });
 }

 async function revokeLink(request){
  if(!window.confirm('Revogar o link de "'+request.titulo+'"? O cliente não conseguirá mais enviar por ele.'))return;
  await guard(async()=>{
   const {error}=await supabase.from('document_requests').update({revoked_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('id',request.id).eq('org_id',org);
   if(error)throw error;
   if(freshLink?.requestId===request.id)setFreshLink(null);
   notify('Link revogado.');
   await reload();
  });
 }

 async function cancelRequest(request){
  if(!window.confirm('Cancelar a solicitação "'+request.titulo+'"?'))return;
  await guard(async()=>{
   const {error}=await supabase.from('document_requests').update({status:'cancelada',revoked_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('id',request.id).eq('org_id',org);
   if(error)throw error;
   notify('Solicitação cancelada.');
   await reload();
  });
 }

 async function toggleItem(item){
  await guard(async()=>{
   const next=item.status==='pendente'?'dispensado':'pendente';
   const {error}=await supabase.from('document_request_items').update({status:next}).eq('id',item.id).eq('org_id',org);
   if(error)throw error;
   // Reabrir/dispensar reflete no status da solicitação: dispensar o último
   // faltante fecha como recebida; reabrir item de solicitação recebida
   // volta para parcial (o link antigo continua encerrado; gere um novo).
   const request=requests.find(r=>r.id===item.request_id);
   if(request&&request.status!=='cancelada'){
    const updated=itemsOf(request.id).map(i=>i.id===item.id?{...i,status:next}:i);
    const obrigatorios=updated.filter(i=>i.obrigatorio);
    const completo=obrigatorios.length>0&&obrigatorios.every(i=>i.status!=='pendente');
    const algumRecebido=updated.some(i=>i.status==='recebido');
    const status=completo?'recebida':algumRecebido?'parcial':'pendente';
    if(status!==request.status){
     const {error:statusError}=await supabase.from('document_requests')
      .update({status,completed_at:completo?new Date().toISOString():null,updated_at:new Date().toISOString()})
      .eq('id',request.id).eq('org_id',org);
     if(statusError)throw statusError;
    }
   }
   await reload();
  });
 }

 function requestMessage(request,url,reminder){
  const missing=missingOf(request);
  const contact=contactOf(request.contact_id);
  const lines=[
   'Olá'+(contact?.nome?', '+contact.nome.split(' ')[0]:'')+'! Aqui é da MetOn Contabilidade.',
   reminder?'Passando para lembrar dos documentos que ainda faltam':'Precisamos dos documentos abaixo',
   'Empresa: '+companyName(request.company_id)+(request.competencia?' · competência '+fmtCompetencia(request.competencia):''),
   ...(missing.length?['Faltando:',...missing.map(i=>'• '+i.rotulo)]:[]),
   request.prazo?'Prazo: '+fmtDate(request.prazo):'',
   url?'Envie por este link seguro (sem login): '+url:'Se o link anterior venceu, me avise que gero um novo.',
   'Não envie certificado digital nem senha por esse link.'
  ].filter(Boolean);
  return lines.join('\n');
 }

 async function sendRequest(request,canal,reminder){
  const contact=contactOf(request.contact_id);
  const company=data.companies?.find(c=>c.id===request.company_id);
  const destino=canal==='whatsapp'?(contact?.telefone||company?.telefone||''):((contact?.email||company?.email_cadastral||''));
  if(canal==='whatsapp'&&!whatsappDigits(destino)){showError('Sem WhatsApp válido: cadastre o contato da empresa na aba Contatos.');return;}
  if(canal==='email'&&!validEmail(destino)){showError('Sem e-mail válido: cadastre o contato da empresa na aba Contatos.');return;}
  const url=freshLink?.requestId===request.id?freshLink.url:null;
  if(!url&&!reminder){showError('O link puro não fica salvo. Regenere o link para enviar de novo (o anterior morre).');return;}
  await guard(async()=>{
   const aviso=await sendToClient({
    org,companyId:request.company_id,contactId:request.contact_id,canal,destino,
    assunto:'Documentos solicitados — MetOn Contabilidade',
    mensagem:requestMessage(request,url,reminder),
    contexto:reminder?'coleta_lembrete':'coleta_solicitacao',referenciaId:request.id
   });
   const {error}=await supabase.from('document_requests').update({
    last_sent_at:new Date().toISOString(),
    reminder_count:(request.reminder_count||0)+(reminder?1:0),
    updated_at:new Date().toISOString()
   }).eq('id',request.id).eq('org_id',org);
   if(error)throw error;
   notify(aviso||(reminder?'Lembrete aberto no aplicativo e registrado no log de envios.':'Solicitação aberta no aplicativo e registrada no log de envios.'));
   await reload();
  });
 }

 async function saveContact(e){
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.currentTarget));
  await guard(async()=>{
   if(!f.company_id)throw Error('Selecione a empresa do contato.');
   if(!f.nome?.trim())throw Error('Informe o nome do contato.');
   if(f.telefone&&!whatsappDigits(f.telefone))throw Error('Telefone inválido: informe DDD e número.');
   if(f.email&&!validEmail(f.email))throw Error('E-mail inválido.');
   if(!f.telefone&&!f.email)throw Error('Informe ao menos WhatsApp ou e-mail.');
   const payload={
    org_id:org,company_id:f.company_id,nome:f.nome.trim(),cargo:f.cargo?.trim()||null,
    email:f.email?.trim()||null,telefone:f.telefone?.trim()||null,
    principal:f.principal==='on',recebe_documentos:f.recebe_documentos==='on',
    recebe_cobranca:f.recebe_cobranca==='on',ativo:true,
    observacoes:f.observacoes?.trim()||null,updated_at:new Date().toISOString()
   };
   if(payload.principal){
    // Um principal por empresa: rebaixa o anterior antes de salvar o novo.
    await supabase.from('contacts').update({principal:false}).eq('org_id',org).eq('company_id',f.company_id).eq('principal',true);
   }
   const q=editingContact?.id
    ?supabase.from('contacts').update(payload).eq('id',editingContact.id).eq('org_id',org)
    :supabase.from('contacts').insert(payload);
   const {error}=await q;
   if(error)throw error;
   setEditingContact(null);
   notify('Contato salvo.');
   await reload();
  });
 }

 async function deactivateContact(contact){
  if(!window.confirm('Desativar o contato '+contact.nome+'? Ele sai das listas de envio, sem apagar o histórico.'))return;
  await guard(async()=>{
   const {error}=await supabase.from('contacts').update({ativo:false,principal:false,updated_at:new Date().toISOString()}).eq('id',contact.id).eq('org_id',org);
   if(error)throw error;
   notify('Contato desativado.');
   await reload();
  });
 }

 const template=TEMPLATES.find(t=>t.id===templateId)||TEMPLATES[0];
 const companyContacts=contacts.filter(c=>c.company_id===companyId&&c.ativo!==false);

 return <>
  <div className="section-head"><div><span className="eyebrow">CLIENTES</span><h2>Coleta de documentos</h2><p>Contatos vinculados à empresa, solicitação rastreável com link de upload e lembrete do que falta — sem vai-e-vem de WhatsApp solto.</p></div>
  {canWrite&&tab==='solicitacoes'&&<button className="primary section-action" onClick={()=>setCreating(true)}><Plus size={16}/> Nova solicitação</button>}
  {canWrite&&tab==='contatos'&&<button className="primary section-action" onClick={()=>setEditingContact({})}><Plus size={16}/> Novo contato</button>}</div>

  {migrationMissing&&<div className="alert error" role="alert"><TriangleAlert size={17}/> A migration do Bloco 5 ainda não foi aplicada neste banco: contatos novos e solicitações ficam indisponíveis até aplicar <code>20261227050000_bloco5_contatos_coleta.sql</code> e deployar a função <code>coleta-documentos</code>.</div>}

  <div className="metrics">
   <div className="metric">Solicitações abertas<strong>{open.length}</strong></div>
   <div className="metric">Vencendo em até 3 dias<strong>{dueSoon.length}</strong></div>
   <div className="metric">Documentos faltando<strong>{missingTotal}</strong></div>
   <div className="metric">Recebidas neste mês<strong>{receivedMonth}</strong></div>
  </div>

  <div className="coleta-tabs" role="tablist" aria-label="Coleta de documentos">
   {[['solicitacoes','Solicitações'],['contatos','Contatos'],['envios','Log de envios']].map(([id,label])=>
    <button key={id} role="tab" aria-selected={tab===id} className={tab===id?'primary':'secondary'} onClick={e=>{setTab(id);advanceIntoTabContent(e.currentTarget);}}>{label}</button>)}
  </div>

  {tab==='solicitacoes'&&<>
   <div className="list-controls">
    <select value={filter} onChange={e=>setFilter(e.target.value)} aria-label="Filtrar solicitações">
     <option value="abertas">Abertas</option><option value="pendente">Aguardando envio</option>
     <option value="parcial">Parciais</option><option value="recebida">Recebidas</option>
     <option value="cancelada">Canceladas</option><option value="todas">Todas</option>
    </select>
   </div>
   {!visible.length&&<section className="panel"><p>Nenhuma solicitação neste filtro. Crie a primeira com um modelo pronto: o cliente recebe um link, envia sem login e cada arquivo cai na Central de Documentos como conferência pendente.</p></section>}
   <div className="coleta-grid">
    {visible.map((request,index)=>{
     const reqItems=itemsOf(request.id);
     const obrigatorios=reqItems.filter(i=>i.obrigatorio);
     const done=obrigatorios.filter(i=>i.status!=='pendente').length;
     const pct=obrigatorios.length?Math.round(done/obrigatorios.length*100):0;
     const expired=request.expires_at&&new Date(request.expires_at)<new Date();
     const linkAlive=!request.revoked_at&&!expired&&['pendente','parcial'].includes(request.status);
     return <section key={request.id} className="panel coleta-card" style={{animationDelay:Math.min(index*0.05,0.3)+'s'}}>
      <header className="coleta-card-head">
       <div><h3>{request.titulo}</h3><p className="note">{companyName(request.company_id)} · competência {fmtCompetencia(request.competencia)} · prazo {fmtDate(request.prazo)}</p></div>
       <span className={'coleta-pill status-'+request.status}>{STATUS_LABEL[request.status]||request.status}</span>
      </header>
      <div className="coleta-progress" role="progressbar" aria-valuenow={pct} aria-valuemin="0" aria-valuemax="100" aria-label="Progresso da solicitação"><div style={{width:pct+'%'}}/></div>
      <p className="note">{done} de {obrigatorios.length} obrigatório(s) · {request.uploads_count||0} arquivo(s) enviado(s){request.last_sent_at?' · último envio '+new Date(request.last_sent_at).toLocaleDateString('pt-BR'):''}{request.reminder_count?' · '+request.reminder_count+' lembrete(s)':''}</p>
      <ul className="coleta-checklist">
       {reqItems.map(item=><li key={item.id} className={item.status!=='pendente'?'done':''}>
        <span>{item.status==='recebido'?<CheckCircle2 size={15}/>:null}{item.rotulo}{item.status==='dispensado'?' (dispensado)':''}</span>
        {canWrite&&item.status!=='recebido'&&<button className="secondary coleta-mini" disabled={busy} onClick={()=>toggleItem(item)}>{item.status==='pendente'?'Dispensar':'Reabrir'}</button>}
       </li>)}
      </ul>
      {freshLink?.requestId===request.id&&<div className="coleta-freshlink coleta-pop">
       <label>Link do cliente (copie agora, não fica salvo)<input readOnly value={freshLink.url} onFocus={e=>e.target.select()}/></label>
       <button className="secondary" onClick={async()=>{await navigator.clipboard.writeText(freshLink.url);notify('Link copiado.');}}><Copy size={15}/> Copiar link</button>
      </div>}
      <p className="note">{request.revoked_at?'Link revogado.':expired?'Link expirado em '+new Date(request.expires_at).toLocaleDateString('pt-BR')+'.':'Link válido até '+(request.expires_at?new Date(request.expires_at).toLocaleDateString('pt-BR'):'—')+'.'}</p>
      {canWrite&&['pendente','parcial'].includes(request.status)&&<div className="inline-actions">
       <button className="primary" disabled={busy} onClick={()=>sendRequest(request,'whatsapp',false)}><MessageCircle size={15}/> WhatsApp</button>
       <button className="secondary" disabled={busy} onClick={()=>sendRequest(request,'email',false)}><Mail size={15}/> E-mail</button>
       <button className="secondary" disabled={busy||!missingOf(request).length} onClick={()=>sendRequest(request,'whatsapp',true)}><Send size={15}/> Lembrar faltantes</button>
       <button className="secondary" disabled={busy} onClick={()=>regenerateLink(request)}><RefreshCw size={15}/> {linkAlive?'Regenerar link':'Gerar link novo'}</button>
       {linkAlive&&<button className="secondary" disabled={busy} onClick={()=>revokeLink(request)}><Link2 size={15}/> Revogar</button>}
       <button className="secondary" disabled={busy} onClick={()=>cancelRequest(request)}>Cancelar</button>
      </div>}
     </section>;
    })}
   </div>
  </>}

  {tab==='contatos'&&<>
   {!contacts.filter(c=>c.ativo!==false).length&&<section className="panel"><p><Users size={16}/> Nenhum contato cadastrado. Cadastre quem recebe pedido de documento e cobrança em cada empresa: os envios passam a usar esse cadastro, sem digitar telefone a cada vez.</p></section>}
   <div className="coleta-grid">
    {contacts.filter(c=>c.ativo!==false).sort((a,b)=>companyName(a.company_id).localeCompare(companyName(b.company_id))||String(a.nome).localeCompare(String(b.nome))).map((contact,index)=>
     <section key={contact.id} className="panel coleta-card" style={{animationDelay:Math.min(index*0.05,0.3)+'s'}}>
      <header className="coleta-card-head"><div><h3>{contact.nome}{contact.principal?' ★':''}</h3><p className="note">{companyName(contact.company_id)}{contact.cargo?' · '+contact.cargo:''}</p></div></header>
      <p className="note">{contact.telefone||'Sem WhatsApp'} · {contact.email||'Sem e-mail'}</p>
      <p className="note">{[contact.principal?'Principal':null,contact.recebe_documentos?'Recebe documentos':null,contact.recebe_cobranca?'Recebe cobrança':null].filter(Boolean).join(' · ')||'Sem função de envio marcada'}</p>
      {canWrite&&<div className="inline-actions">
       <button className="secondary" onClick={()=>setEditingContact(contact)}>Editar</button>
       <button className="secondary" disabled={busy} onClick={()=>deactivateContact(contact)}>Desativar</button>
      </div>}
     </section>)}
   </div>
  </>}

  {tab==='envios'&&<section className="panel">
   <h3>Log de envios ao cliente</h3>
   <p className="note">Registro imutável do que foi preparado e aberto no WhatsApp/e-mail. “Aberto no app” não confirma entrega: quem confirma é a resposta do cliente.</p>
   {!logs.length&&<p>Nenhum envio registrado ainda.</p>}
   {[...logs].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,50).map(log=>
    <div className="activity-item" key={log.id}>
     <span><b>{log.canal==='whatsapp'?'WhatsApp':log.canal==='email'?'E-mail':log.canal}</b> · {companyName(log.company_id)} · {log.destino||'—'}<br/><small>{new Date(log.created_at).toLocaleString('pt-BR')} · {log.contexto||'envio'} · {log.assunto||''}</small></span>
    </div>)}
  </section>}

  {creating&&<Modal title="Nova solicitação de documentos" onClose={()=>!busy&&setCreating(false)}>
   <form className="form" onSubmit={createRequest}>
    <div className="coleta-templates" role="radiogroup" aria-label="Modelo de solicitação">
     {TEMPLATES.map((t,index)=><button type="button" key={t.id} role="radio" aria-checked={templateId===t.id}
      className={'coleta-template'+(templateId===t.id?' selected':'')} style={{animationDelay:(index*0.05)+'s'}}
      onClick={()=>setTemplateId(t.id)}><b>{t.nome}</b><small>{t.descricao}</small></button>)}
    </div>
    <label>Empresa<select name="company_id" required value={companyId} onChange={e=>setCompanyId(e.target.value)}>
     <option value="">Selecione</option>{companies.map(c=><option key={c.id} value={c.id}>{c.razao_social}</option>)}
    </select></label>
    <label>Contato que recebe<select name="contact_id" defaultValue="">
     <option value="">Telefone/e-mail cadastral da empresa</option>
     {companyContacts.map(c=><option key={c.id} value={c.id}>{c.nome}{c.principal?' (principal)':''} — {c.telefone||c.email}</option>)}
    </select></label>
    <div className="form-grid">
     <label>Competência<input name="competencia" type="month" defaultValue={todayISO().slice(0,7)}/></label>
     <label>Prazo para o cliente<input name="prazo" type="date"/></label>
     <label>Validade do link (dias)<input name="validade_dias" type="number" min="1" max="60" defaultValue="14"/></label>
    </div>
    <label>Título<input name="titulo" placeholder="Ex.: Documentos de dezembro/2026"/></label>
    <label>Documentos solicitados (um por linha)<textarea key={templateId} name="itens" rows={6} required defaultValue={template.itens.join('\n')} placeholder={'Extrato bancário (OFX ou PDF)\nNotas emitidas'}/></label>
    <label>Instruções ao cliente (opcional)<textarea name="instrucoes" rows={2} placeholder="Ex.: envie o extrato em OFX se o banco permitir."/></label>
    {formError&&<p role="alert" className="alert error">{formError}</p>}
    <div className="modal-actions"><button type="button" className="secondary" onClick={()=>setCreating(false)}>Cancelar</button>
    <button className="primary" disabled={busy}>{busy?'Criando…':'Criar e gerar link'}</button></div>
   </form>
  </Modal>}

  {editingContact&&<Modal title={editingContact.id?'Editar contato':'Novo contato'} onClose={()=>!busy&&setEditingContact(null)}>
   <form className="form" onSubmit={saveContact}>
    <label>Empresa<select name="company_id" required defaultValue={editingContact.company_id||''}>
     <option value="">Selecione</option>{companies.map(c=><option key={c.id} value={c.id}>{c.razao_social}</option>)}
    </select></label>
    <div className="form-grid">
     <label>Nome<input name="nome" required defaultValue={editingContact.nome||''}/></label>
     <label>Cargo/função<input name="cargo" defaultValue={editingContact.cargo||''} placeholder="Sócio, financeiro, DP…"/></label>
     <label>WhatsApp (DDD + número)<input name="telefone" defaultValue={editingContact.telefone||''} placeholder="62 99999-9999"/></label>
     <label>E-mail<input name="email" type="email" defaultValue={editingContact.email||''}/></label>
    </div>
    <label className="checklabel"><input name="principal" type="checkbox" defaultChecked={!!editingContact.principal}/> Contato principal da empresa</label>
    <label className="checklabel"><input name="recebe_documentos" type="checkbox" defaultChecked={editingContact.recebe_documentos!==false}/> Recebe pedido de documentos</label>
    <label className="checklabel"><input name="recebe_cobranca" type="checkbox" defaultChecked={!!editingContact.recebe_cobranca}/> Recebe cobrança de honorários</label>
    <label>Observações<textarea name="observacoes" rows={2} defaultValue={editingContact.observacoes||''}/></label>
    {formError&&<p role="alert" className="alert error">{formError}</p>}
    <div className="modal-actions"><button type="button" className="secondary" onClick={()=>setEditingContact(null)}>Cancelar</button>
    <button className="primary" disabled={busy}>{busy?'Salvando…':'Salvar contato'}</button></div>
   </form>
  </Modal>}
 </>;
}
