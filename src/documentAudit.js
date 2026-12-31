// Bloco 9: pdfjs sob demanda. Ele só é necessário ao auditar um PDF, então
// sai do carregamento inicial; se o chunk falhar, a auditoria cai no fluxo
// de conferência manual que já existe no catch abaixo.
let pdfjsPromise=null;
function loadPdfjs(){
 if(!pdfjsPromise){
  pdfjsPromise=Promise.all([
   import('pdfjs-dist'),
   import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]).then(([pdfjs,worker])=>{
   pdfjs.GlobalWorkerOptions.workerSrc=worker.default;
   return pdfjs;
  });
 }
 return pdfjsPromise;
}
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
const digits=s=>String(s||'').replace(/\D/g,'');

// Bloco 3 (auditoria 27/12/2026, bug 4): a Central de Documentos promete
// PDF, CSV, XLSX, OFX, JPG, PNG, TXT e DOCX, mas a auditoria rejeitava tudo
// que não fosse PDF pesquisável com o CNPJ exato. Agora os formatos
// prometidos são aceitos e salvos; o que não passa na conferência automática
// (PDF escaneado/sem texto, CNPJ ausente ou divergente, tipo não
// identificado, formato sem leitura automática) entra na fila de
// conferência manual em vez de ser bloqueado. Rejeição só para formato fora
// da lista prometida, arquivo vazio ou acima do limite do bucket (12 MB).
export const ACCEPTED_EXTENSIONS=['pdf','csv','xlsx','xls','ofx','jpg','jpeg','png','txt','docx'];
export const ACCEPT_ATTRIBUTE='.pdf,.csv,.xlsx,.xls,.ofx,.jpg,.jpeg,.png,.txt,.docx';
export const MAX_UPLOAD_BYTES=12*1024*1024;

// A tabela documents não tem coluna de status de conferência; a pendência é
// registrada no início de observacoes com este marcador, que as telas leem
// para mostrar a fila e o botão "Marcar conferido". Migration futura
// recomendada: coluna conferencia_status/conferido_por/conferido_em.
export const PENDING_MARKER='[CONFERÊNCIA PENDENTE]';
export const REVIEWED_MARKER='[CONFERIDO]';
export const isPendingReview=observacoes=>String(observacoes||'').includes(PENDING_MARKER);
export const wasReviewed=observacoes=>String(observacoes||'').includes(REVIEWED_MARKER);
export function pendingNote(motivos){return PENDING_MARKER+' '+(motivos||[]).join(' ');}
export function stripReviewMarkers(observacoes){
 return String(observacoes||'').split('\n').filter(line=>!line.includes(PENDING_MARKER)&&!line.includes(REVIEWED_MARKER)).join('\n').trim();
}
export function markReviewedNote(observacoes){
 const rest=stripReviewMarkers(observacoes);
 const stamp=new Date().toLocaleDateString('pt-BR');
 return [REVIEWED_MARKER+' Conferência manual registrada em '+stamp+'.',rest].filter(Boolean).join('\n');
}

// MIME enviado ao bucket documentos. A allowlist atual do bucket
// (migration 20261209033053) não inclui text/plain nem application/x-ofx,
// então TXT/OFX seriam recusados pelo Storage; como são arquivos de texto,
// sobem como text/csv (a extensão no caminho é preservada) até uma migration
// acrescentar 'text/plain' e 'application/x-ofx' à allowlist.
const MIME_BY_EXT={pdf:'application/pdf',csv:'text/csv',txt:'text/csv',ofx:'text/csv',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',xls:'application/vnd.ms-excel',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png'};
export function fileExtension(file){const m=/\.([a-z0-9]+)$/i.exec(file?.name||'');return m?m[1].toLowerCase():'';}
export function contentTypeFor(file){return MIME_BY_EXT[fileExtension(file)]||file?.type||'application/octet-stream';}

// Retorna {pendente, motivos, formato}. Lança erro apenas nos casos de
// rejeição acima ou se o usuário cancelar na confirmação.
export async function auditUpload(file,{company,competencia,tipo,vencimento}={}){
 if(!file||!file.size)throw Error('Selecione um arquivo para arquivar.');
 if(file.size>MAX_UPLOAD_BYTES)throw Error('Arquivo superior a 12 MB (limite do armazenamento). Divida ou compacte antes de arquivar.');
 const ext=fileExtension(file);
 if(!ACCEPTED_EXTENSIONS.includes(ext))throw Error('Formato não aceito. Envie PDF, CSV, XLSX, OFX, JPG, PNG, TXT ou DOCX. Certificados digitais e chaves privadas nunca devem ser arquivados.');
 const motivos=[],warnings=[];
 let cnpjLocalizado='';
 if(ext!=='pdf'){
  motivos.push('Formato '+ext.toUpperCase()+' sem conferência automática de conteúdo: confira titular, competência e valores manualmente.');
 }else{
  let text='';
  try{
   const bytes=await file.arrayBuffer();
   if(new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw Error('cabecalho');
   const pdfjs=await loadPdfjs();
   const doc=await pdfjs.getDocument({data:bytes,isEvalSupported:false,stopAtErrors:true}).promise;
   try{
    if(doc.numPages>100)motivos.push('PDF acima de 100 páginas: conferência automática não realizada.');
    else for(let i=1;i<=doc.numPages;i++){const page=await doc.getPage(i);text+=(await page.getTextContent()).items.map(x=>x.str||'').join(' ')+'\n';}
   }finally{await doc.destroy();}
  }catch{
   motivos.push('PDF não pôde ser lido automaticamente (arquivo danificado ou protegido): confira manualmente.');
  }
  if(!motivos.length&&text.trim().length<30){
   motivos.push('PDF sem texto legível (provavelmente escaneado): confira manualmente.');
  }
  if(text.trim().length>=30){
   const cnpjs=[...new Set((text.match(/\b\d{2}\s*\.?\s*\d{3}\s*\.?\s*\d{3}\s*\/?\s*\d{4}\s*-?\s*\d{2}\b/g)||[]).map(digits))];
   const expected=digits(company?.cnpj);
   if(expected&&cnpjs.includes(expected))cnpjLocalizado=expected;
   else if(expected)motivos.push(cnpjs.length?'CNPJ do documento não corresponde à empresa selecionada: confira o titular antes de usar.':'CNPJ não localizado no PDF: confira o titular manualmente.');
   if(!expected)warnings.push('Empresa não vinculada: CNPJ não conferido.');
   if(cnpjs.length>1)warnings.push('Há múltiplos CNPJs: confirme o titular do documento.');
   const n=norm(text);const patterns={DARF:/\bDARF\b|DOCUMENTO DE ARRECADACAO DE RECEITAS FEDERAIS/,DAS:/\bDAS\b|DOCUMENTO DE ARRECADACAO DO SIMPLES NACIONAL/,GNRE:/\bGNRE\b/,DAE:/\bDAE\b/,BOLETO:/BOLETO|LINHA DIGITAVEL/,CERTIDAO:/CERTIDAO/};
   const k=norm(tipo);const pattern=patterns[k]||(k.includes('CERTIDAO')||k.includes('CND')?patterns.CERTIDAO:null);
   if(pattern&&!pattern.test(n))motivos.push('Tipo de documento não identificado como '+tipo+' no conteúdo: confira manualmente.');
   if(!pattern)warnings.push('Tipo documental requer conferência humana.');
   if(competencia){const [y,m]=String(competencia).slice(0,7).split('-');if(m&&y&&!n.includes(m+'/'+y)&&!n.includes(m+'-'+y)&&!n.includes(y+'-'+m))warnings.push('Competência não localizada com segurança: '+m+'/'+y);}
   if(vencimento){const [y,m,d]=String(vencimento).slice(0,10).split('-');if(d&&!n.includes(d+'/'+m+'/'+y)&&!n.includes(vencimento))warnings.push('Vencimento registrado não localizado no PDF.');}
   if(company?.razao_social&&!n.includes(norm(company.razao_social)))warnings.push('Razão social não localizada literalmente.');
  }
 }
 warnings.push('Confira titular, competência, valor, órgão emissor e autenticidade. A leitura textual não valida assinatura ou pagamento.');
 const pendente=motivos.length>0;
 const resumo='Conferência documental:\n'+(cnpjLocalizado?'CNPJ localizado: '+cnpjLocalizado+'\n':'')+(pendente?'Este documento será arquivado como PENDENTE DE CONFERÊNCIA:\n- '+motivos.join('\n- ')+'\n':'')+warnings.join('\n')+'\n\nConfirma o arquivamento?';
 if(!window.confirm(resumo))throw Error('Arquivamento cancelado para revisão.');
 return {pendente,motivos,formato:ext};
}
