import React,{useEffect,useRef,useState} from 'react';
import BrandMark from './BrandMark';
import {CheckCircle2,FileUp,LoaderCircle,ShieldCheck,TriangleAlert,UploadCloud} from 'lucide-react';

// Bloco 5: página pública de coleta. O cliente abre /coleta/<token> sem
// login e envia os documentos pedidos. Quem valida token, prazo, formato e
// limite é a edge function coleta-documentos (lado do servidor); esta página
// nunca fala direto com tabelas nem com o Storage.
const SUPABASE_URL=import.meta.env.VITE_SUPABASE_URL;
const ACCEPT='.pdf,.csv,.xlsx,.xls,.ofx,.jpg,.jpeg,.png,.txt,.docx,.xml';
const MAX_BYTES=12*1024*1024;

async function callFunction(payload,formData){
 const response=await fetch(SUPABASE_URL+'/functions/v1/coleta-documentos',{
  method:'POST',
  headers:formData?undefined:{'Content-Type':'application/json'},
  body:formData||JSON.stringify(payload)
 });
 let body=null;
 try{body=await response.json();}catch{/* resposta sem JSON */}
 if(!response.ok)throw Error(body?.error||'Não foi possível concluir. Tente novamente em instantes.');
 return body;
}
const fmtDate=value=>value?new Date(String(value).slice(0,10)+'T12:00:00').toLocaleDateString('pt-BR'):'';
const fmtCompetencia=value=>{
 if(!value)return '';
 const [y,m]=String(value).slice(0,7).split('-');
 return m&&y?m+'/'+y:'';
};

export default function ColetaPublica({token}){
 const [info,setInfo]=useState(null);
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(true);
 const [selectedItem,setSelectedItem]=useState('');
 const [busy,setBusy]=useState(false);
 const [dragging,setDragging]=useState(false);
 const [sent,setSent]=useState([]);
 const inputRef=useRef(null);

 async function refresh(){
  const data=await callFunction({action:'info',token});
  setInfo(data);
  const firstPending=(data.itens||[]).find(i=>i.status==='pendente');
  setSelectedItem(old=>old||firstPending?.id||'');
  return data;
 }
 useEffect(()=>{
  let live=true;
  (async()=>{
   try{await refresh();}
   catch(e){if(live)setError(e.message);}
   finally{if(live)setLoading(false);}
  })();
  return()=>{live=false;};
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[token]);

 async function uploadFiles(fileList){
  const files=[...(fileList||[])];
  if(!files.length||busy)return;
  setBusy(true);setError('');
  try{
   for(const file of files){
    if(!file.size)throw Error('O arquivo "'+file.name+'" está vazio.');
    if(file.size>MAX_BYTES)throw Error('O arquivo "'+file.name+'" passa de 12 MB. Divida ou compacte antes de enviar.');
    const form=new FormData();
    form.append('token',token);
    if(selectedItem)form.append('item_id',selectedItem);
    form.append('file',file);
    const result=await callFunction(null,form);
    setSent(old=>[...old,file.name]);
    if(result?.itens&&info)setInfo({...info,itens:result.itens,status:result.status,uploads_count:result.uploads_count??info.uploads_count});
   }
   await refresh().catch(()=>{});
  }catch(e){setError(e.message);}
  finally{setBusy(false);if(inputRef.current)inputRef.current.value='';}
 }

 if(loading)return <main className="coleta-shell"><section className="coleta-card coleta-enter"><LoaderCircle className="rotating" size={30}/><p>Abrindo sua solicitação de documentos…</p></section></main>;
 if(error&&!info)return <main className="coleta-shell"><section className="coleta-card coleta-enter"><TriangleAlert size={34} className="coleta-warn-icon"/><h1>Link indisponível</h1><p>{error}</p><p className="note">Se você recebeu este link do seu escritório de contabilidade, peça um link novo pelo WhatsApp ou e-mail de sempre.</p></section></main>;

 const itens=info.itens||[];
 const obrigatorios=itens.filter(i=>i.obrigatorio);
 const recebidos=obrigatorios.filter(i=>i.status!=='pendente').length;
 const completo=obrigatorios.length>0&&recebidos===obrigatorios.length;
 const pct=obrigatorios.length?Math.round(recebidos/obrigatorios.length*100):0;

 return <main className="coleta-shell">
  <section className="coleta-card coleta-enter">
   <div className="brand coleta-brand"><BrandMark/><span>METON <b>FISCAL</b></span></div>
   <span className="eyebrow">ENVIO DE DOCUMENTOS</span>
   <h1>{info.titulo||'Documentos solicitados'}</h1>
   <p className="coleta-empresa">{info.empresa}{info.competencia?' · competência '+fmtCompetencia(info.competencia):''}{info.prazo?' · enviar até '+fmtDate(info.prazo):''}</p>
   {info.instrucoes&&<p className="coleta-instrucoes">{info.instrucoes}</p>}
   {obrigatorios.length>0&&<>
    <div className="coleta-progress" role="progressbar" aria-valuenow={pct} aria-valuemin="0" aria-valuemax="100" aria-label="Documentos obrigatórios recebidos"><div style={{width:pct+'%'}}/></div>
    <p className="note">{recebidos} de {obrigatorios.length} documento(s) obrigatório(s) recebido(s).</p>
   </>}
   {completo
    ?<div className="coleta-done coleta-pop"><CheckCircle2 size={40}/><h2>Tudo recebido. Obrigado!</h2><p>Seu escritório já consegue ver os arquivos enviados e este link se encerra. Se precisar mandar algo a mais, peça um link novo pelo canal de sempre.</p></div>
    :<p>Toque em um item da lista para indicar o que você está enviando, depois escolha o arquivo. Pode enviar um de cada vez.</p>}
   <ul className="coleta-itens">
    {itens.map((item,index)=><li key={item.id} style={{animationDelay:(index*0.05)+'s'}} className={'coleta-item '+(item.status!=='pendente'?'done':'')+(selectedItem===item.id?' selected':'')}>
     <button type="button" disabled={item.status!=='pendente'} onClick={()=>setSelectedItem(item.id)} aria-pressed={selectedItem===item.id}>
      <span className="coleta-item-check">{item.status!=='pendente'?<CheckCircle2 size={20}/>:<FileUp size={20}/>}</span>
      <span className="coleta-item-text"><b>{item.rotulo}</b><small>{item.status==='recebido'?'Recebido':item.status==='dispensado'?'Dispensado pelo escritório':(item.obrigatorio?'Obrigatório':'Opcional')+(item.tipo_esperado?' · '+item.tipo_esperado:'')}</small></span>
     </button>
    </li>)}
   </ul>
   <div
    className={'coleta-drop'+(dragging?' dragging':'')+(busy?' busy':'')}
    onDragOver={e=>{e.preventDefault();setDragging(true);}}
    onDragLeave={()=>setDragging(false)}
    onDrop={e=>{e.preventDefault();setDragging(false);uploadFiles(e.dataTransfer.files);}}
   >
    <UploadCloud size={34} className="coleta-drop-icon"/>
    <p>{busy?'Enviando… não feche esta página.':'Arraste o arquivo para cá ou'}</p>
    <button type="button" className="primary" disabled={busy} onClick={()=>inputRef.current?.click()}>{busy?'Enviando…':'Escolher arquivo'}</button>
    <input ref={inputRef} type="file" accept={ACCEPT} multiple hidden onChange={e=>uploadFiles(e.target.files)}/>
    <small>PDF, planilha, OFX, foto ou XML · até 12 MB por arquivo</small>
   </div>
   {sent.length>0&&<div className="alert good coleta-pop" role="status"><CheckCircle2 size={17}/> Enviado(s) nesta visita: {sent.join(', ')}</div>}
   {error&&<div className="alert error" role="alert"><TriangleAlert size={17}/>{error}</div>}
   <p className="coleta-seguranca"><ShieldCheck size={15}/> Link pessoal e temporário{info.expires_at?', válido até '+new Date(info.expires_at).toLocaleDateString('pt-BR'):''}. Não compartilhe: quem tiver o link consegue enviar arquivos em nome da sua empresa. Nunca envie certificado digital nem senha por aqui.</p>
  </section>
 </main>;
}
