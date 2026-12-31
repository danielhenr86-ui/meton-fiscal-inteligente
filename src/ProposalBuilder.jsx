import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {advanceIntoTabContent} from './guidedFlow.js';
import ProposalPrint from './ProposalPrint';
import ProposalCycle from './ProposalCycle';
import BudgetProposal from './BudgetProposal';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {supabase} from './supabase';
import {createWorker} from 'tesseract.js';
import {FileUp,FileText,Plus,Trash2,RefreshCw,CheckCircle2,AlertTriangle,Download,CalendarDays,Calculator,LockKeyhole} from 'lucide-react';
const BUCKET='proposal-pdfs';
pdfjsLib.GlobalWorkerOptions.workerSrc=pdfWorker;
const MAX_BYTES=10*1024*1024;
const today=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10)};
const money=value=>Number(value||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const normalizeCnpj=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
function isValidCnpj(value){
 const code=normalizeCnpj(value);
 if(!/^[A-Z0-9]{12}\d{2}$/.test(code)||/^([A-Z0-9])\1{13}$/.test(code))return false;
 const calc=base=>{const weights=base.length===12?[5,4,3,2,9,8,7,6,5,4,3,2]:[6,5,4,3,2,9,8,7,6,5,4,3,2];const sum=[...base].reduce((total,char,i)=>total+(char.charCodeAt(0)-48)*weights[i],0);const rest=sum%11;return rest<2?0:11-rest;};
 return calc(code.slice(0,12))===Number(code[12])&&calc(code.slice(0,13))===Number(code[13]);
}
function assertPdfCompanyMatch(parsed,company){
 if(!parsed||!parsed.text?.trim())throw new Error('Não foi possível ler o texto do PDF. Importação bloqueada: não foi possível confirmar o CNPJ.');
 const found=parsed.cnpjs||[];
 if(found.length===0)throw new Error('Nenhum CNPJ foi identificado no PDF. Importação bloqueada; utilize um PDF legível que contenha o CNPJ da empresa.');
 if(found.length>1)throw new Error('O PDF contém mais de um CNPJ ('+found.join(', ')+'). Importação bloqueada para evitar vinculação à empresa incorreta.');
 const detected=found[0];
 if(!isValidCnpj(detected))throw new Error('O CNPJ identificado no PDF é inválido. Importação bloqueada.');
 const registered=normalizeCnpj(company?.cnpj);
 if(!registered||!isValidCnpj(registered))throw new Error('O CNPJ cadastrado para a empresa selecionada está ausente ou inválido. Corrija o cadastro antes de importar.');
 if(detected!==registered)throw new Error('CNPJ divergente: o PDF contém '+detected+', mas a empresa selecionada está cadastrada com '+registered+'. Importação bloqueada.');
 return detected;
}
const monthLabel=value=>{if(!value)return 'Selecione a competência';const [y,m]=value.split('-');return m+'/'+y};
const statusName={draft:'Rascunho',review:'Em revisão',issued:'Emitida',accepted:'Aceita',rejected:'Rejeitada',cancelled:'Cancelada'};
// Identifica o conteúdo do PDF (empresa + hash) para barrar reenvio acidental do mesmo documento.
async function fileFingerprint(file,companyId){
 try{
  if(crypto?.subtle){const hash=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());return companyId+'|'+[...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('');}
 }catch{}
 return companyId+'|'+file.name+'|'+file.size+'|'+file.lastModified;
}
// Não cruzar automaticamente várias declarações com todas as competências do PDF.
// Só sugerir linhas quando há uma única obrigação identificada sem ambiguidade.
function suggestionsFromExtraction(parsed){
 if(!parsed||parsed.declarations.length!==1)return [];
 const declaration=parsed.declarations[0];
 return [...new Set(parsed.competences)].map(competence=>({key:crypto.randomUUID(),declaration_code:declaration.declaration_code,competence}));
}

async function extractPdf(file,priceItems){
 const bytes=new Uint8Array(await file.arrayBuffer());
 const pdf=await pdfjsLib.getDocument({data:bytes}).promise;
 if(pdf.numPages>200)throw new Error('O PDF possui mais de 200 páginas. Divida o documento para continuar.');
 const pages=[];
 for(let pageNo=1;pageNo<=pdf.numPages;pageNo++){
  const page=await pdf.getPage(pageNo);
  const content=await page.getTextContent();
  pages.push({page,text:content.items.map(item=>item.str||'').join(' ')});
 }
 const ocrTargets=pages.filter(item=>item.text.trim().length<80);
 let ocrText='';
 if(ocrTargets.length){
  if(ocrTargets.length>20)throw new Error('O PDF possui mais de 20 páginas que exigem OCR. Divida o documento em arquivos menores.');
  let worker;
  try{
   worker=await createWorker('por');
   for(const target of ocrTargets){
    const viewport=target.page.getViewport({scale:1.7});
    const canvas=document.createElement('canvas');
    canvas.width=Math.ceil(viewport.width);
    canvas.height=Math.ceil(viewport.height);
    const context=canvas.getContext('2d');
    if(!context)throw new Error('Não foi possível preparar a página para OCR.');
    await target.page.render({canvasContext:context,viewport}).promise;
    const {data}=await worker.recognize(canvas);
    target.ocrText=data.text||'';
    ocrText+='\n'+target.ocrText;
    canvas.width=0;
    canvas.height=0;
   }
  }catch(error){
   console.error('OCR local falhou:',error);
   throw new Error('Não foi possível executar o OCR no navegador. Verifique a conexão e tente novamente ou informe os dados manualmente.');
  }finally{
   if(worker)await worker.terminate();
  }
 }
 const text=pages.map(item=>[item.text,item.ocrText||''].filter(Boolean).join('\n')).join('\n');
 const normalized=normalize(text);
 const cnpjs=[...new Set((text.match(/\b[A-Z0-9]{2}[.\s]?[A-Z0-9]{3}[.\s]?[A-Z0-9]{3}[\/\s]?[A-Z0-9]{4}[-\s]?\d{2}\b/gi)||[]).map(normalizeCnpj).filter(v=>v.length===14))];
 const found=new Set();
 // Captura competências sem confundir datas completas (DD/MM/AAAA) com MM/AAAA.
 const periodRegex=/(?<![\/\d])\b(0?[1-9]|1[0-2])\s*[\/.-]\s*((?:19|20)\d{2})\b|\b((?:19|20)\d{2})\s*[-/]\s*(0[1-9]|1[0-2])\b/g;
 let match;
 while((match=periodRegex.exec(text))!==null){
  const year=match[2]||match[3],month=String(match[1]||match[4]).padStart(2,'0');
  found.add(year+'-'+month);
 }
 // O relatório da Receita apresenta omissões de PGDAS-D como ano seguido de siglas dos meses.
 const monthNumbers={JAN:'01',FEV:'02',MAR:'03',ABR:'04',MAI:'05',JUN:'06',JUL:'07',AGO:'08',SET:'09',OUT:'10',NOV:'11',DEZ:'12'};
 const monthNames='JAN(?:EIRO)?|FEV(?:EREIRO)?|MAR(?:CO|ÇO)?|ABR(?:IL)?|MAI(?:O)?|JUN(?:HO)?|JUL(?:HO)?|AGO(?:STO)?|SET(?:EMBRO)?|OUT(?:UBRO)?|NOV(?:EMBRO)?|DEZ(?:EMBRO)?';
 const omissionSection=text.match(/Omiss[aã]o\s+de\s+PGDAS[- ]?D([\s\S]*?)(?=Diagn[oó]stico|Pend[eê]ncia|$)/i);
 const monthSource=omissionSection?.[1]||'';
 const yearMatch=monthSource.match(/\b((?:19|20)\d{2})\b/);
 if(yearMatch){
  const monthPattern=new RegExp('\\b('+monthNames+')\\b','gi');
  for(const monthMatch of monthSource.matchAll(monthPattern)){
   const token=monthMatch[1].normalize('NFD').replace(/[\u0300-\u036f]/g,'').slice(0,3).toUpperCase();
   if(monthNumbers[token])found.add(yearMatch[1]+'-'+monthNumbers[token]);
  }
 }
 const aliases={
  dctfweb:['dctf web','declaracao de debitos e creditos tributarios federais web'],
  efd_reinf:['efd reinf','reinf'],
  esocial:['e social','esocial'],
  pgdas_d:['pgdas d','pgdas'],
  dasn_simei:['dasn simei','declaracao anual do simples nacional do mei'],
  defis:['defis','declaracao de informacoes socioeconomicas e fiscais'],
  efd_contribuicoes:['efd contribuicoes','sped contribuicoes'],
  efd_icms_ipi:['efd icms ipi','sped fiscal'],
  ecf:['escrituracao contabil fiscal','ecf'],
  ecd:['escrituracao contabil digital','ecd'],
  dctf:['dctf mensal','dctf'],
  gfip:['gfip sefip','gfip'],
  dirf:['dirf'],
  rais:['rais']
 };
 const declarations=priceItems.filter(item=>{
  const terms=[item.declaration_name,item.declaration_code.replace(/_/g,' '),...(aliases[item.declaration_code]||[])].map(normalize).filter(v=>v.length>=3);
  return terms.some(term=>normalized.includes(term));
 });
 return {text,ocrText,ocrUsed:ocrTargets.length>0,ocrPages:ocrTargets.length,pages:pdf.numPages,cnpjs,competences:[...found].sort(),declarations};
}

export default function ProposalBuilder({org,role,session,data,canWrite,notify,showError,setPage,reload}){
 const [mode,setMode]=useState('regularizacao');
 const [budgetProposal,setBudgetProposal]=useState(null);
 const [cycleSignal,setCycleSignal]=useState(0);
 const [tables,setTables]=useState([]);
 const [selectedTable,setSelectedTable]=useState(null);
 const [priceItems,setPriceItems]=useState([]);
 const [activePriceItems,setActivePriceItems]=useState([]);
 const [loadingPrices,setLoadingPrices]=useState(true);
 const [proposals,setProposals]=useState([]);
 const [companyId,setCompanyId]=useState('');
 const [file,setFile]=useState(null);
 const [urgency,setUrgency]=useState(false);
 const [busy,setBusy]=useState(false);
 const [uploadPending,setUploadPending]=useState(false);
 const [current,setCurrent]=useState(null);
 const [documentMeta,setDocumentMeta]=useState(null);
 const [extraction,setExtraction]=useState(null);
 const [rows,setRows]=useState([]);
 const [saved,setSaved]=useState(false);
 const [result,setResult]=useState(null);
 const [downloadBusy,setDownloadBusy]=useState(false);
 const [submitting,setSubmitting]=useState(false);
 const [createdInfo,setCreatedInfo]=useState(null);
 const [duplicateWarning,setDuplicateWarning]=useState(false);
 const [extractionStale,setExtractionStale]=useState(false);
 const [fileInputKey,setFileInputKey]=useState(0);
 const submittingRef=useRef(false);
 const lastCreatedRef=useRef(null);
 const duplicateConfirmedRef=useRef(false);
 const allCompanies=data.companies||[];
 // Só empresas ativas e reais podem receber proposta: demo, suspensa e inativa ficam fora da seleção.
 const companies=useMemo(()=>(data.companies||[]).filter(c=>c.status==='ativa'&&!c.is_demo),[data.companies]);
 const activeTable=tables[0]||null;
 const totalPreview=useMemo(()=>rows.reduce((sum,row)=>sum+Number(row.unit_price??priceItems.find(p=>p.declaration_code===row.declaration_code)?.price_per_competence??0),0),[rows,priceItems]);
 const editable=Boolean(current&&['draft','review'].includes(current.status));
 const canCreate=canWrite&&Boolean(activeTable)&&activePriceItems.length>0&&!loadingPrices&&Boolean(companyId)&&companies.some(c=>c.id===companyId)&&Boolean(file)&&!busy&&!submitting&&!uploadPending&&!createdInfo;

 const load=useCallback(async()=>{
  if(!org)return;
  setLoadingPrices(true);
  const date=today();
  const {data:tableRows,error:tableError}=await supabase.from('pricing_tables').select('*').eq('org_id',org).eq('status','active').lte('valid_from',date).or('valid_until.is.null,valid_until.gte.'+date).order('version',{ascending:false}).limit(1);
  if(tableError){showError('Falha ao consultar tabela vigente: '+tableError.message);setTables([]);setActivePriceItems([]);if(!current){setPriceItems([]);setSelectedTable(null);}setLoadingPrices(false);return;}
  const nextTable=tableRows?.[0]||null;
  setTables(nextTable?[nextTable]:[]);
  if(nextTable){
   const {data:items,error}=await supabase.from('pricing_items').select('*').eq('org_id',org).eq('pricing_table_id',nextTable.id).order('declaration_name');
   if(error){showError('Falha ao carregar preços: '+error.message);setActivePriceItems([]);if(!current)setPriceItems([]);}else{setActivePriceItems(items||[]);if(!current){setPriceItems(items||[]);setSelectedTable(nextTable);}}
  }else{setActivePriceItems([]);if(!current){setPriceItems([]);setSelectedTable(null);}}
  setLoadingPrices(false);
  const {data:proposalRows,error:proposalError}=await supabase.from('proposals').select('*').eq('org_id',org).order('created_at',{ascending:false}).limit(30);
  if(proposalError)showError('Falha ao carregar propostas: '+proposalError.message);else setProposals(proposalRows||[]);
 },[org,showError,current]);

 useEffect(()=>{load()},[load]);

 function addRow(code='',competence=''){
  setRows(old=>[...old,{key:crypto.randomUUID(),declaration_code:code,competence}]);setSaved(false);setResult(null);setExtractionStale(false);
 }
 function updateRow(key,field,value){
  setRows(old=>old.map(row=>row.key===key?{...row,[field]:value,...(field==='declaration_code'?{unit_price:undefined,declaration_name:undefined}:{})}:row));setSaved(false);setResult(null);setExtractionStale(false);
 }
 function removeRow(key){setRows(old=>old.filter(row=>row.key!==key));setSaved(false);setResult(null);setExtractionStale(false);}

 // Nova extração substitui linhas e invalida qualquer total salvo/impresso anterior.
 function applyExtraction(parsed){
  setExtraction(parsed);setRows(suggestionsFromExtraction(parsed));setSaved(false);setResult(null);setExtractionStale(false);
 }
 // Leitura trocada/falha: o total antigo deixa de valer até o usuário revisar as linhas.
 function invalidateComposition(message){
  setSaved(false);setResult(null);setExtractionStale(true);
  if(message)showError(message);
 }
 function startNewProposal(){
  setCreatedInfo(null);setCompanyId('');setFile(null);setDuplicateWarning(false);duplicateConfirmedRef.current=false;setFileInputKey(key=>key+1);
 }
 async function createProposal(event){
  event?.preventDefault();
  if(submittingRef.current)return;
  if(!canCreate)return;
  if(file.type!=='application/pdf'&&!file.name.toLowerCase().endsWith('.pdf')){showError('Envie um arquivo PDF.');return;}
  if(file.size>MAX_BYTES){showError('O PDF excede o limite de 10 MB.');return;}
  if(file.size===0){showError('O arquivo está vazio.');return;}
  const selectedCompany=companies.find(company=>company.id===companyId);
  if(!selectedCompany){showError('Selecione uma empresa ativa (não demo, suspensa ou inativa) antes de importar.');return;}
  submittingRef.current=true;setSubmitting(true);setBusy(true);
  try{
   const fingerprint=await fileFingerprint(file,selectedCompany.id);
   if(lastCreatedRef.current?.fingerprint===fingerprint&&!duplicateConfirmedRef.current){
    setDuplicateWarning(true);
    showError('Este mesmo PDF já gerou a proposta '+lastCreatedRef.current.proposalId.slice(0,8).toUpperCase()+' para esta empresa nesta sessão. Nada foi criado; se for intencional, confirme no aviso do formulário.');
    return;
   }
   const parsed=await extractPdf(file,activePriceItems);
   const form=new FormData();
   form.append('file',file);
   form.append('org_id',org);
   form.append('company_id',selectedCompany.id);
   form.append('pricing_table_id',activeTable.id);
   if(parsed.ocrText)form.append('ocr_text',parsed.ocrText);
   const {data:result,error}=await supabase.functions.invoke('validate-and-upload-proposal-pdf',{body:form});
   if(error){
    let message=error.message||'Falha na validação do servidor.';
    try{const response=error.context;if(response&&typeof response.clone==='function'){const payload=await response.clone().json();if(payload?.error)message=payload.error;}}catch{}
    throw new Error(message);
   }
   if(!result?.proposal||!result?.document)throw new Error('O servidor não confirmou a proposta e o documento.');
   lastCreatedRef.current={fingerprint,proposalId:result.proposal.id};
   duplicateConfirmedRef.current=false;setDuplicateWarning(false);
   setCurrent(result.proposal);setUploadPending(false);setUrgency(false);
   setSelectedTable(activeTable);setPriceItems(activePriceItems);setDocumentMeta(result.document);
   applyExtraction(parsed);
   // Limpa e bloqueia o formulário: segundo clique não cria outra proposta.
   setCreatedInfo({id:result.proposal.id,companyName:selectedCompany.razao_social});
   setCompanyId('');setFile(null);setFileInputKey(key=>key+1);
   notify((parsed.ocrUsed?'CNPJ comparado no servidor com texto obtido por OCR local. Revise o documento original e todas as sugestões.':'CNPJ validado no servidor. PDF enviado; revise todas as sugestões antes de salvar a composição.')+' Proposta criada; o formulário foi limpo e bloqueado para não duplicar.');
   await load();
  }catch(error){
   showError(error.message||'Não foi possível criar a proposta.');
   await load();
  }finally{submittingRef.current=false;setSubmitting(false);setBusy(false);}
 }
 async function retryUpload(){
  if(!current||!file||!uploadPending||busy||submittingRef.current)return;
  if(file.type!=='application/pdf'&&!file.name.toLowerCase().endsWith('.pdf')){showError('Envie um arquivo PDF.');return;}
  if(file.size<=0||file.size>MAX_BYTES){showError('O PDF deve possuir até 10 MB e não pode estar vazio.');return;}
  submittingRef.current=true;setSubmitting(true);setBusy(true);
  try{
   const parsed=await extractPdf(file,priceItems);
   const form=new FormData();
   form.append('file',file);
   form.append('org_id',org);
   form.append('company_id',current.company_id);
   form.append('proposal_id',current.id);
   if(parsed.ocrText)form.append('ocr_text',parsed.ocrText);
   const {data:result,error}=await supabase.functions.invoke('validate-and-upload-proposal-pdf',{body:form});
   if(error){
    let message=error.message||'Falha na validação do servidor.';
    try{const response=error.context;if(response&&typeof response.clone==='function'){const payload=await response.clone().json();if(payload?.error)message=payload.error;}}catch{}
    throw new Error(message);
   }
   if(!result?.document)throw new Error('O servidor não confirmou o documento.');
   setDocumentMeta(result.document);setUploadPending(false);
   // PDF trocado: linhas e total recalculam da nova extração; total impresso antigo é descartado.
   applyExtraction(parsed);
   notify((parsed.ocrUsed?'CNPJ comparado no servidor com texto obtido por OCR local. Revise o documento original e as sugestões.':'CNPJ validado no servidor. PDF enviado; revise as sugestões.')+' Linhas e total foram recalculados a partir do novo PDF; salve a composição para gerar o total impresso.');
  }catch(error){invalidateComposition((error.message||'Não foi possível anexar o PDF ao rascunho.')+' As linhas e o total anteriores foram invalidados e não devem ser usados para este documento.');}
  finally{submittingRef.current=false;setSubmitting(false);setBusy(false);}
 }
 async function saveComposition(){
  if(!current||!canWrite||!editable||busy||saved||submittingRef.current)return;
  if(extractionStale){showError('A leitura do PDF mudou ou falhou. Revise as linhas ou refaça a leitura antes de salvar; o total anterior foi invalidado.');return;}
  if(!rows.length){showError('Adicione ao menos uma declaração e competência.');return;}
  const clean=rows.map(row=>({declaration_code:row.declaration_code,competence:row.competence}));
  if(clean.some(row=>!row.declaration_code||!/^\d{4}-(0[1-9]|1[0-2])$/.test(row.competence))){showError('Selecione o tipo de declaração e informe todas as competências no formato mês/ano.');return;}
  const keys=clean.map(row=>row.declaration_code+'|'+row.competence);
  if(new Set(keys).size!==keys.length){showError('Há declarações repetidas para a mesma competência. Remova as duplicidades.');return;}
  submittingRef.current=true;setSubmitting(true);setBusy(true);
  try{
   const {data:calculation,error}=await supabase.rpc('save_proposal_composition',{
    _proposal_id:current.id,_items:clean,_urgency_applied:urgency
   });
   if(error){showError('Falha ao salvar a composição: '+error.message);return;}
   setSaved(true);setResult(calculation);setExtractionStale(false);notify('Composição salva com cálculo e trilha de auditoria.');await load();
  }catch(error){showError('Falha ao salvar a composição: '+(error.message||'erro inesperado'));}
  finally{submittingRef.current=false;setSubmitting(false);setBusy(false);}
 }

 function printProposal(){
  if(!current)return;
  if(extractionStale||!saved||!result){showError('Salve a composição atual antes de imprimir; não há total válido para o PDF/linhas atuais.');return;}
  const company=allCompanies.find(c=>c.id===current.company_id);
  if(!company){showError('Não foi possível identificar a empresa desta proposta.');return;}
  const issued=current.created_at||new Date().toISOString();
  const datePart=new Date(issued).toLocaleDateString('pt-BR').replace(/\//g,'-');
  const safeName=String(company.razao_social||'Empresa').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9 -]/g,'').trim().replace(/\s+/g,' ');
  const originalTitle=document.title;
  document.title='Proposta '+safeName+' '+datePart;
  const restore=()=>{document.title=originalTitle;window.removeEventListener('afterprint',restore);};
  window.addEventListener('afterprint',restore,{once:true});
  window.print();
  setTimeout(restore,60000);
 }

 async function downloadSource(){
  if(!documentMeta?.storage_path||downloadBusy)return;
  setDownloadBusy(true);
  const {data:blob,error}=await supabase.storage.from(BUCKET).download(documentMeta.storage_path);
  setDownloadBusy(false);
  if(error){showError('Não foi possível baixar o PDF: '+error.message);return;}
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=file?.name||'documento-receita-federal.pdf';document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
 }

 function selectHistory(proposal){
  if(proposal?.kind==='orcamento'){setBudgetProposal(proposal);setMode('orcamento');return;}
  setCurrent(proposal);setResult(null);setSaved(false);setRows([]);setExtractionStale(false);setDuplicateWarning(false);setUrgency(Boolean(proposal.urgency_applied));
  setExtraction(null);setDocumentMeta(null);
  (async()=>{
   const [{data:docs},{data:storedItems},{data:tableItems},{data:tableRow}]=await Promise.all([
    supabase.from('proposal_documents').select('*').eq('org_id',org).eq('proposal_id',proposal.id).order('created_at',{ascending:false}).limit(1),
    supabase.from('proposal_items').select('*').eq('org_id',org).eq('proposal_id',proposal.id),
    supabase.from('pricing_items').select('*').eq('org_id',org).eq('pricing_table_id',proposal.pricing_table_id),
    supabase.from('pricing_tables').select('*').eq('org_id',org).eq('id',proposal.pricing_table_id).maybeSingle()
   ]);
   setDocumentMeta(docs?.[0]||null);setPriceItems(tableItems||[]);setSelectedTable(tableRow||null);
   if(storedItems?.length){setRows(storedItems.map(item=>({key:item.id,declaration_code:item.declaration_code,declaration_name:item.declaration_name,competence:item.competence,unit_price:Number(item.unit_price)})));setSaved(true);setResult({subtotal:proposal.subtotal,urgency_fee:proposal.urgency_fee,honorarios_total:proposal.honorarios_total,item_count:storedItems.length});}
  })();
 }

 async function reextract(){
  if(!documentMeta?.storage_path||busy||submittingRef.current)return;
  submittingRef.current=true;setSubmitting(true);setBusy(true);
  try{
   const {data:blob,error}=await supabase.storage.from(BUCKET).download(documentMeta.storage_path);
   if(error)throw new Error(error.message);
   const pdfFile=new File([blob],'documento.pdf',{type:'application/pdf'});
   const parsed=await extractPdf(pdfFile,priceItems);
   // Linhas/total passam a vir só da nova extração; total impresso anterior é descartado.
   applyExtraction(parsed);
   if(!parsed.text.trim())showError('Nenhum texto selecionável foi encontrado na nova leitura. As linhas e o total anteriores foram descartados; preencha manualmente.');
   else notify('Leitura refeita: linhas e total recalculados da nova extração. Confira as sugestões e salve a composição.');
  }catch(error){invalidateComposition((error.message||'Falha na leitura do PDF.')+' As linhas e o total anteriores foram invalidados; revise manualmente ou tente refazer a leitura.');}
  finally{submittingRef.current=false;setSubmitting(false);setBusy(false);}
 }

 const companyName=id=>allCompanies.find(c=>c.id===id)?.razao_social||'Empresa não identificada';
 return <div className="proposal-builder">
  <div className="section-head"><div><span className="eyebrow">MÓDULO 1 · SIMULADOR DE PROPOSTA</span><h2>Compor proposta</h2><p>{mode==='orcamento'?'Orçamento de abertura, alteração ou baixa com custas e conteúdo automáticos.':'Envie o PDF, revise os dados extraídos e monte os honorários por competência.'}</p></div>{mode==='regularizacao'&&<button className="secondary" onClick={load}><RefreshCw size={15}/> Atualizar</button>}</div>
  <div className="segmented proposal-mode" role="tablist" aria-label="Tipo de proposta">
   <button type="button" role="tab" aria-selected={mode==='regularizacao'} className={mode==='regularizacao'?'selected':''} onClick={e=>{setMode('regularizacao');advanceIntoTabContent(e.currentTarget);}}>Regularização por competência</button>
   <button type="button" role="tab" aria-selected={mode==='orcamento'} className={mode==='orcamento'?'selected':''} onClick={e=>{setMode('orcamento');advanceIntoTabContent(e.currentTarget);}}>Orçamento de abertura / alteração / baixa</button>
  </div>
  {mode==='orcamento'&&<BudgetProposal org={org} canWrite={canWrite} notify={notify} showError={showError} companies={allCompanies} initialProposal={budgetProposal} onSaved={p=>{setBudgetProposal(p);setCycleSignal(v=>v+1);reload?.();}}/>}
  {mode==='regularizacao'&&<>
  {!canWrite&&<div className="note"><LockKeyhole size={15}/> Seu perfil tem acesso somente à consulta. A composição de propostas exige perfil administrador ou analista.</div>}
  {!activeTable&&<div className="panel"><div className="empty"><AlertTriangle size={30}/><strong>Não existe tabela de preços vigente</strong><span>Configure e ative uma tabela antes de iniciar uma proposta.</span><button className="primary" onClick={()=>setPage('proposal-pricing')}>Abrir precificação</button></div></div>}
  {activeTable&&<section className="panel">
   <div className="panel-title"><div><span className="eyebrow">TABELA VIGENTE · V{activeTable.version}</span><h3>{activeTable.name}</h3><p className="muted">{priceItems.length} tipos de declaração disponíveis · Urgência {money(activeTable.urgency_fee)}</p></div><span className="pricing-status active">Vigente</span></div>
   {loadingPrices?<div className="note">Consultando a tabela vigente e os preços cadastrados...</div>:!activePriceItems.length?<div className="note"><AlertTriangle size={16}/> A tabela vigente ainda não possui tipos de declaração com preço. Configure os preços antes de iniciar uma proposta. <button className="secondary" onClick={()=>setPage('proposal-pricing')}>Configurar preços</button></div>:!companies.length?<div className="note">Nenhuma empresa ativa disponível para proposta. Empresas demo, suspensas ou inativas não aparecem aqui; cadastre ou reative uma empresa no módulo Empresas.</div>:createdInfo?<div className="proposal-saved" role="status"><CheckCircle2 size={18}/><span>Proposta criada para <b>{createdInfo.companyName}</b> (código {createdInfo.id.slice(0,8).toUpperCase()}). O formulário foi limpo e bloqueado para evitar duplicidade; revise a composição abaixo.</span><button type="button" className="secondary" onClick={startNewProposal}><Plus size={15}/> Nova proposta</button></div>:<form className="form proposal-start-form" onSubmit={createProposal} aria-busy={submitting}>
    <label className="field">Empresa<select required value={companyId} disabled={submitting} onChange={e=>{setCompanyId(e.target.value);setDuplicateWarning(false);duplicateConfirmedRef.current=false;}}><option value="">Selecione a empresa...</option>{companies.map(c=><option key={c.id} value={c.id}>{c.razao_social} · {c.cnpj}</option>)}</select></label>
    <label className="field">PDF da Receita Federal<input key={fileInputKey} type="file" accept="application/pdf,.pdf" disabled={submitting} onChange={e=>{setFile(e.target.files?.[0]||null);setDuplicateWarning(false);duplicateConfirmedRef.current=false;}} required/><small>PDF privado, até 10 MB. Após o prazo de 7 dias, o arquivo é removido na rotina diária; o registro de auditoria permanece.</small></label>
    {file&&<div className="proposal-file-selected"><FileText size={18}/><span>{file.name}<small>{(file.size/1024/1024).toFixed(2)} MB</small></span><button type="button" disabled={submitting} onClick={()=>{setFile(null);setDuplicateWarning(false);duplicateConfirmedRef.current=false;setFileInputKey(key=>key+1);}} aria-label="Remover arquivo">×</button></div>}
    {duplicateWarning&&<div className="note" role="alert"><AlertTriangle size={16}/> Mesmo PDF e mesma empresa de uma proposta já criada nesta sessão. Nada foi criado agora. <button type="button" className="secondary" disabled={submitting} onClick={()=>{duplicateConfirmedRef.current=true;setDuplicateWarning(false);createProposal();}}>É intencional: criar outra proposta</button></div>}
    <div className="proposal-start-footer"><span>Honorários serão calculados com a tabela vigente. Multas oficiais permanecem separadas.</span><button className="primary" disabled={!canCreate}><FileUp size={16}/>{submitting?'Criando proposta...':busy?'Processando PDF...':'Criar proposta e ler PDF'}</button></div>
   </form>}
  </section>}
  {current&&<section className="panel proposal-review">
   <div className="panel-title"><div><span className="eyebrow">PROPOSTA · {(statusName[current.status]||'Rascunho').toUpperCase()}</span><h3>{companyName(current.company_id)}</h3><p className="muted">{current.issued_at?'Emitida':'Criada'} em {new Date(current.issued_at||current.created_at).toLocaleDateString('pt-BR')} · Válida até {current.expires_on?new Date(current.expires_on+'T12:00:00').toLocaleDateString('pt-BR'):'—'} · {current.id.slice(0,8).toUpperCase()}</p></div><span className={'proposal-pill status-'+current.status}>{statusName[current.status]||'Rascunho'}</span></div>
   {uploadPending&&<div className="note"><AlertTriangle size={16}/> O rascunho existe, mas o PDF ainda não foi anexado. Tente novamente com o arquivo selecionado. <button className="secondary" onClick={retryUpload} disabled={busy||submitting}>{submitting?'Enviando PDF...':'Tentar enviar PDF novamente'}</button></div>}
   {documentMeta&&<div className="proposal-file-selected"><FileText size={18}/><span>PDF da Receita Federal<small>{(Number(documentMeta.file_size_bytes||0)/1024/1024).toFixed(2)} MB · {documentMeta.extraction_status==='expired'?'Arquivo removido após o prazo de retenção':'Expira em '+new Date(documentMeta.expires_at).toLocaleDateString('pt-BR')}</small></span>{documentMeta.extraction_status!=='expired'&&<button type="button" onClick={downloadSource} disabled={downloadBusy}><Download size={15}/></button>}</div>}{documentMeta?.extraction_status==='expired'&&<div className="note"><AlertTriangle size={16}/> O PDF original foi removido automaticamente após sete dias; o registro de auditoria foi preservado. Para reprocessar esta proposta, selecione novamente o documento original.<label className="field">Selecionar novo PDF<input type="file" accept="application/pdf,.pdf" onChange={e=>{const nextFile=e.target.files?.[0]||null;setFile(nextFile);setUploadPending(Boolean(nextFile));if(nextFile){setSaved(false);setResult(null);setExtractionStale(true);}}}/></label></div>}
   {extraction?<div className="extraction-panel"><div className="extraction-heading"><div><b>Leitura do PDF</b><small>{extraction.pages} páginas · {extraction.text.length.toLocaleString('pt-BR')} caracteres</small></div><span className="pricing-status draft">Conferência necessária</span></div><div className="extraction-facts"><div><small>CNPJ(s) identificado(s)</small><strong>{extraction.cnpjs.length?extraction.cnpjs.map(v=>v.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5')).join(', '):'Não identificado'}</strong></div><div><small>Competências sugeridas</small><strong>{extraction.competences.length?extraction.competences.map(monthLabel).join(', '):'Nenhuma encontrada'}</strong></div><div><small>Declarações correspondentes à tabela</small><strong>{extraction.declarations.length}</strong></div></div>{extraction.ocrUsed&&<div className="note">OCR executado localmente no navegador; o documento não é enviado a um serviço externo de OCR. O servidor compara o CNPJ reconhecido com o cadastro, mas o resultado pode conter erros: confira o PDF original antes de salvar.</div>}<details><summary>Visualizar texto extraído</summary><pre className="extracted-text">{extraction.text.slice(0,12000)}{extraction.text.length>12000?'\n\n[Texto truncado na visualização]':''}</pre></details></div>:documentMeta&&documentMeta.extraction_status!=='expired'&&<div className="note"><AlertTriangle size={16}/> O arquivo foi armazenado, mas não há texto extraído nesta sessão. Tente refazer a leitura ou informe os dados manualmente.</div>}
   {documentMeta&&documentMeta.extraction_status!=='expired'&&<div className="inline-actions extraction-actions"><button className="secondary" onClick={reextract} disabled={busy||submitting}><RefreshCw size={15}/> {submitting?'Relendo PDF...':'Refazer leitura'}</button><span className="muted">A extração automática é sugestiva e exige conferência humana.</span></div>}
   {extractionStale&&<div className="note" role="alert"><AlertTriangle size={16}/> A leitura do PDF mudou ou falhou: as linhas e o total anteriores não valem para o documento atual. Revise/edite as linhas ou refaça a leitura antes de salvar ou imprimir.</div>}
   <div className="panel-title proposal-items-title"><div><h3>Declarações e competências</h3><p className="muted">Cada linha representa uma declaração em uma competência mensal.</p></div><button className="secondary" onClick={()=>addRow()} disabled={saved||!editable}><Plus size={15}/> Adicionar linha</button></div>
   {rows.length?<div className="proposal-line-list">{rows.map(row=>{
    const item=priceItems.find(p=>p.declaration_code===row.declaration_code);
    return <div className="proposal-line" key={row.key}><label className="field">Declaração<select value={row.declaration_code} disabled={saved||!editable} onChange={e=>updateRow(row.key,'declaration_code',e.target.value)}><option value="">Selecione...</option>{priceItems.map(p=><option key={p.id} value={p.declaration_code}>{p.declaration_name}</option>)}</select></label><label className="field">Competência<input type="month" value={row.competence} disabled={saved||!editable} onChange={e=>updateRow(row.key,'competence',e.target.value)}/></label><div className="proposal-line-price"><small>Honorário</small><b>{money(row.unit_price??item?.price_per_competence??0)}</b></div>{!saved&&editable&&<button className="icon-button" title="Remover linha" onClick={()=>removeRow(row.key)}><Trash2 size={16}/></button>}</div>
   })}</div>:<div className="empty compact"><CalendarDays size={25}/><strong>Nenhuma linha sugerida</strong><span>Adicione manualmente as declarações e competências que precisam ser regularizadas.</span></div>}
   <label className="proposal-urgency"><input type="checkbox" checked={urgency} disabled={saved||!editable} onChange={e=>setUrgency(e.target.checked)}/> Aplicar taxa fixa de urgência ({money(selectedTable?.urgency_fee||current.urgency_fee||0)})</label>
   <div className="proposal-total-preview"><div><small>Subtotal dos honorários</small><b>{extractionStale?'— revisar':money(totalPreview)}</b></div><div><small>Taxa de urgência</small><b>{extractionStale?'—':money(urgency?(selectedTable?.urgency_fee||current.urgency_fee||0):0)}</b></div><div><small>Total de honorários</small><strong>{extractionStale?'— revisar':money(totalPreview+(urgency?(selectedTable?.urgency_fee||current.urgency_fee||0):0))}</strong></div></div>
   {!saved&&editable?<div className="proposal-save-row"><p>Multas e encargos oficiais não foram calculados nesta etapa e não compõem o total de honorários.</p><button className="primary" onClick={saveComposition} disabled={busy||submitting||extractionStale||!editable||!rows.length}><Calculator size={16}/>{submitting?'Salvando...':'Salvar composição e cálculo'}</button></div>:saved?<div className="proposal-saved"><CheckCircle2 size={18}/><span>Composição salva e registrada no histórico de cálculo. Total: <b>{money(result?.honorarios_total)}</b></span>{editable&&<button className="secondary" onClick={()=>{setSaved(false);setResult(null)}}>Editar composição</button>}<button className="secondary" onClick={printProposal}><Download size={15}/> Salvar proposta em PDF</button></div>:null}
   {!editable&&<p className="note">Esta proposta não está em rascunho ou revisão e não pode ser alterada.</p>}
   <p className="proposal-pricing-disclaimer">Valores sujeitos à conferência do contador responsável. A leitura automática não substitui a análise do documento original.</p>
   {saved&&result&&!extractionStale&&<ProposalPrint proposal={current} company={allCompanies.find(c=>c.id===current.company_id)} pricingTable={selectedTable} rows={rows} priceItems={priceItems} result={result} urgency={urgency}/>}
  </section>}
 </>}
  <ProposalCycle org={org} data={data} session={session} canWrite={canWrite}
   notify={notify} showError={showError} setPage={setPage} reload={reload}
   currentProposal={mode==='orcamento'?budgetProposal:current} onSelectProposal={selectHistory}
   signal={(current?.id||'')+':'+(current?.status||'')+':'+(current?.updated_at||'')+':'+proposals.length+':'+cycleSignal}/>
 </div>;
}
