import React,{useState,useEffect} from 'react';
import {supabase} from './supabase';
import {auditUpload,ACCEPT_ATTRIBUTE,contentTypeFor,isPendingReview,wasReviewed,pendingNote,markReviewedNote} from './documentAudit';
import {createRegisteredShareLink,SHARE_LINK_TTL_LABEL} from './shareLink';

const types=['Contrato social','Alteração contratual','Consolidação contratual','Ata','Procuração','Cartão CNPJ','Ficha cadastral','Inscrição estadual','Inscrição municipal','QSA','Alvará','Licença','Certidão','Declaração','Guia','Recibo','Comprovante','Balanço','DRE','Balancete','Escrituração','Documento trabalhista','Contrato de serviços','Outro'];
const pgmeiUrl='https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/pgmei.app/Identificacao';
const digits=s=>String(s||'').replace(/\D/g,'');
export default function CompanyDossier({company,org,data,canWrite,reload}){
 const [busy,B]=useState(false),[error,E]=useState(''),[query,Q]=useState(''),[category,C]=useState(''),[taskFiles,T]=useState([]),[adding,A]=useState(false),[meiMode,MM]=useState(false),[month,M]=useState(''),[copyStatus,CS]=useState(''),[pgmeiOpened,PO]=useState(false);
 useEffect(()=>{let live=true;const ids=data.tasks.filter(t=>t.company_id===company.id).map(t=>t.id);T([]);if(ids.length)supabase.from('task_files').select('*').eq('org_id',org).in('task_id',ids).then(({data,error})=>{if(live){if(error)E(error.message);else T(data||[])}});return()=>{live=false}},[company.id,org,data.tasks]);
 const rows=[...data.documents.filter(d=>d.company_id===company.id).map(d=>({...d,source:'Central documental'})),...data.certidoes.filter(d=>d.company_id===company.id&&d.pdf_path).map(d=>({...d,titulo:d.pdf_nome||d.tipo,tipo:'Certidão',storage_path:d.pdf_path,source:'Certidões'})),...taskFiles.map(d=>({...d,titulo:d.nome,source:'Pendências'}))];
 const filtered=rows.filter(d=>(!category||d.tipo===category)&&[d.titulo,d.tipo,d.source].join(' ').toLowerCase().includes(query.toLowerCase()));
 const duplicate=month&&data.documents.some(d=>d.company_id===company.id&&d.tipo==='Guia'&&String(d.competencia||'').slice(0,7)===month&&(d.observacoes||'').includes('[DAS-MEI]'));
 async function copyCnpj(){try{await navigator.clipboard.writeText(digits(company.cnpj));CS('CNPJ copiado. Cole no PGMEI.')}catch{CS('Não foi possível copiar automaticamente. CNPJ: '+digits(company.cnpj))}}
 function openPGMEI(){if(!month){E('Selecione a competência antes de abrir o PGMEI.');return;}const w=window.open(pgmeiUrl,'_blank');if(!w){E('O navegador bloqueou a nova aba. Autorize pop-ups para este aplicativo e tente novamente.');return;}try{w.opener=null}catch{}PO(true);E('');}
 async function upload(e){
  e.preventDefault();if(busy)return;B(true);E('');
  try{
   const f=new FormData(e.currentTarget),file=f.get('arquivo'),competencia=f.get('competencia')||null,titulo=String(f.get('titulo')||'').trim();
   if(!titulo)throw Error('Informe o título do documento antes de enviar o arquivo.');
   if(!(file instanceof File)||!file.size)throw Error('Selecione o arquivo do documento.');
   if(meiMode){
    if(!month)throw Error('Selecione a competência do DAS-MEI.');
    if(duplicate)throw Error('Já existe um DAS-MEI arquivado para esta empresa e competência. Consulte o dossiê antes de enviar outra via.');
    if(!competencia||competencia.slice(0,7)!==month)throw Error('A competência do documento não corresponde à competência selecionada.');
   }
   const audit=await auditUpload(file,{company,tipo:meiMode?'DAS':f.get('tipo'),competencia});
   const path=org+'/'+company.id+'/'+crypto.randomUUID()+'/'+file.name.replace(/[^a-zA-Z0-9._-]/g,'_').slice(-100);
   const {error:up}=await supabase.storage.from('documentos').upload(path,file,{contentType:contentTypeFor(file),upsert:false});if(up)throw up;
   const notes=[audit.pendente?pendingNote(audit.motivos):null,f.get('observacoes')||null,meiMode?'[DAS-MEI] Emitido manualmente no PGMEI oficial. Pagamento não confirmado.':null].filter(Boolean).join('\n');
   const {error}=await supabase.from('documents').insert({org_id:org,company_id:company.id,titulo,tipo:meiMode?'Guia':f.get('tipo'),competencia,storage_path:path,observacoes:notes||null});
   if(error){await supabase.storage.from('documentos').remove([path]);throw error;}
   A(false);MM(false);PO(false);await reload();
  }catch(e){E(e.message||'Falha no envio.')}finally{B(false)}
 }
 async function markReviewed(d){
  if(!canWrite||busy||d.source!=='Central documental')return;
  if(!window.confirm('Confirma que conferiu manualmente "'+d.titulo+'" (titular, competência e conteúdo)?'))return;
  B(true);E('');
  try{
   const {error}=await supabase.from('documents').update({observacoes:markReviewedNote(d.observacoes)}).eq('id',d.id).eq('org_id',org);
   if(error)throw error;
   await reload();
  }catch(e){E(e.message||'Não foi possível marcar como conferido.')}finally{B(false)}
 }
 async function share(d){try{if(!canWrite)throw Error('Seu perfil é somente leitura e não pode compartilhar documentos.');const signedUrl=await createRegisteredShareLink({org,path:d.storage_path,title:d.titulo,source:'dossie'});const msg='Olá! Segue o documento '+d.titulo+' da empresa '+company.razao_social+'. Link privado ('+SHARE_LINK_TTL_LABEL+'): '+signedUrl;const channel=window.prompt('Digite W para WhatsApp ou E para e-mail:','W');if(String(channel||'').toUpperCase()==='W'){const phone=window.prompt('Informe WhatsApp com DDI e DDD:',company.telefone||'');if(phone)window.open('https://wa.me/'+phone.replace(/\D/g,'')+'?text='+encodeURIComponent(msg),'_blank','noopener,noreferrer');}else if(String(channel||'').toUpperCase()==='E'){const email=window.prompt('Informe o e-mail do cliente:',company.email_cadastral||'');if(email)window.location.href='mailto:'+encodeURIComponent(email)+'?subject='+encodeURIComponent('Documento fiscal — MetOn')+'&body='+encodeURIComponent(msg);}}catch(e){E('Falha ao preparar compartilhamento: '+e.message)}}
 async function access(d,download){E('');const ext=(/\.([a-z0-9]+)$/i.exec(d.storage_path||'')||[])[1];const filename=ext&&!(d.titulo||'').toLowerCase().endsWith('.'+ext.toLowerCase())?(d.titulo||'documento')+'.'+ext.toLowerCase():(d.titulo||'documento');const {data,error}=await supabase.storage.from('documentos').createSignedUrl(d.storage_path,120,download?{download:filename}:{});if(error){E(error.message);return;}const a=document.createElement('a');a.href=data.signedUrl;a.target='_blank';a.rel='noopener noreferrer';if(download)a.download=filename;document.body.appendChild(a);a.click();a.remove();}
 return <div className="knowledge">
  {company.regime==='MEI'&&canWrite&&<section className="panel">
   <h3>Emissão e arquivamento do DAS-MEI</h3>
   <p>Emissão gratuita pelo portal oficial. O operador realiza a verificação humana no PGMEI; o MetOn organiza e arquiva o PDF.</p>
   <div className="form-grid">
    <label className="field"><span>CNPJ da empresa</span><input readOnly value={company.cnpj||''}/></label>
    <label className="field"><span>Competência</span><input type="month" value={month} onChange={e=>{M(e.target.value);E('');PO(false)}}/></label>
   </div>
   {duplicate&&<p className="alert error" role="alert">Já há um DAS-MEI identificado para esta competência no dossiê. Verifique o documento existente antes de emitir outra via.</p>}
   <div className="inline-actions">
    <button type="button" className="secondary" onClick={copyCnpj}>Copiar CNPJ</button>
    <button type="button" className="primary" disabled={!month} onClick={openPGMEI}>Abrir PGMEI oficial <span aria-hidden="true">↗</span></button>
    <button type="button" className="secondary" disabled={!month||!!duplicate} onClick={()=>{E('');MM(true);A(true)}}>Anexar DAS emitido</button>
   </div>
   {copyStatus&&<p role="status" className="note">{copyStatus}</p>}
   {pgmeiOpened&&<p role="status" className="note">PGMEI aberto em outra aba. Informe o CNPJ, conclua o captcha, selecione a competência e baixe o PDF. Depois retorne a esta tela para anexar a guia.</p>}
   <ol className="note"><li>Selecione a competência.</li><li>Copie o CNPJ e abra o PGMEI oficial.</li><li>Faça a validação humana e gere a guia.</li><li>Baixe o PDF e retorne ao MetOn para anexá-lo.</li></ol>
   <p className="note">O arquivamento confere o CNPJ e o conteúdo textual do PDF; se não localizar, o DAS entra como pendente de conferência em vez de ser recusado. Não confirma quitação, autenticidade da arrecadação ou compensação bancária.</p>
  </section>}
  <h3>Dossiê digital empresarial</h3><p>{rows.length} documento(s) vinculados · CNPJ {company.cnpj}</p>
  <div className="list-controls multi"><input placeholder="Buscar documento" value={query} onChange={e=>Q(e.target.value)}/><select value={category} onChange={e=>C(e.target.value)}><option value="">Todos os tipos</option>{[...new Set(rows.map(d=>d.tipo))].map(x=><option key={x}>{x}</option>)}</select>{canWrite&&<button className="primary" onClick={()=>{MM(false);A(!adding)}}>{adding?'Cancelar':'Enviar documento'}</button>}</div>
  {adding&&<form key={meiMode?'mei-'+month:'manual'} className="form" onSubmit={upload}>
   <label className="field"><span>Título</span><input required name="titulo" defaultValue={meiMode?'DAS-MEI '+month:''}/></label>
   {!meiMode&&<label className="field"><span>Tipo</span><select name="tipo" defaultValue={types[0]}>{types.map(t=><option key={t}>{t}</option>)}</select></label>}
   <label className="field"><span>Competência ou data de referência</span><input type="date" name="competencia" defaultValue={meiMode&&month?month+'-01':''} required={meiMode}/></label>
   <label className="field"><span>{meiMode?'Arquivo PDF do DAS':'Arquivo (PDF, CSV, XLSX, OFX, JPG, PNG, TXT ou DOCX)'}</span><input required type="file" accept={meiMode?'.pdf,application/pdf':ACCEPT_ATTRIBUTE} name="arquivo"/></label>
   <label className="field"><span>Observações</span><textarea name="observacoes" defaultValue={meiMode?'Emitido manualmente no PGMEI oficial. Pagamento não confirmado.':''}/></label>
   <p className="note">Até 12 MB. Documento escaneado, sem CNPJ localizado ou de outro titular não é recusado: entra como pendente de conferência manual. Para DAS-MEI, o sistema confere o CNPJ da empresa e solicita confirmação antes do arquivamento.</p>
   <div className="inline-actions"><button type="button" className="secondary" onClick={()=>{A(false);MM(false)}}>Cancelar</button><button className="primary" disabled={busy||!!(meiMode&&duplicate)}>{busy?'Conferindo e arquivando...':'Conferir e arquivar'}</button></div>
  </form>}
  {error&&<p role="alert" className="alert error">{error}</p>}
  {filtered.map(d=><div className="panel" key={d.source+d.id}><b>{d.titulo}</b>{isPendingReview(d.observacoes)&&<span className="pill pendente" style={{marginLeft:8}}>Conferência pendente</span>}{wasReviewed(d.observacoes)&&<span className="pill verificada" style={{marginLeft:8}}>Conferido</span>}<p>{d.tipo} · {d.source} · {(d.created_at||d.emissao||'').slice(0,10)}</p>{d.observacoes&&<p>{d.observacoes}</p>}<div className="inline-actions"><button onClick={()=>access(d,false)}>Abrir</button><button onClick={()=>access(d,true)}>Baixar</button>{canWrite&&d.source==='Central documental'&&isPendingReview(d.observacoes)&&<button onClick={()=>markReviewed(d)}>Marcar conferido</button>}{canWrite&&<button onClick={()=>share(d)}>Compartilhar</button>}</div></div>)}
  {!filtered.length&&<p>Nenhum documento encontrado.</p>}
 </div>;
}
