import * as pdfjs from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
pdfjs.GlobalWorkerOptions.workerSrc=worker;
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
const digits=s=>String(s||'').replace(/\D/g,'');
export async function auditUpload(file,{company,competencia,tipo,vencimento}={}){
 if(!file.size||file.size>12*1024*1024)throw Error('Arquivo vazio ou superior a 12 MB.');
 if(!/\.pdf$/i.test(file.name))throw Error('Auditoria de conteúdo disponível apenas para PDF. Converta o documento para PDF antes de arquivar.');
 const bytes=await file.arrayBuffer();if(new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw Error('Arquivo não é um PDF válido.');
 const doc=await pdfjs.getDocument({data:bytes,isEvalSupported:false,stopAtErrors:true}).promise;
 let text='';try{if(doc.numPages>100)throw Error('PDF acima de 100 páginas: divida para auditoria.');for(let i=1;i<=doc.numPages;i++){const page=await doc.getPage(i);text+=(await page.getTextContent()).items.map(x=>x.str||'').join(' ')+'\n';}}finally{await doc.destroy();}
 if(text.trim().length<30)throw Error('PDF sem texto legível. Gere uma versão pesquisável antes de arquivar.');
 const cnpjs=[...new Set((text.match(/\b\d{2}\s*\.?\s*\d{3}\s*\.?\s*\d{3}\s*\/?\s*\d{4}\s*-?\s*\d{2}\b/g)||[]).map(digits))];
 const expected=digits(company?.cnpj);if(expected&&!cnpjs.includes(expected))throw Error(cnpjs.length?'CNPJ do documento não corresponde à empresa.':'CNPJ não localizado no PDF. Arquivamento bloqueado.');
 const warnings=[];if(!expected)warnings.push('Empresa não vinculada: CNPJ não conferido.');if(cnpjs.length>1)warnings.push('Há múltiplos CNPJs: confirme o titular do documento.');
 const n=norm(text);const patterns={DARF:/\bDARF\b|DOCUMENTO DE ARRECADACAO DE RECEITAS FEDERAIS/,DAS:/\bDAS\b|DOCUMENTO DE ARRECADACAO DO SIMPLES NACIONAL/,GNRE:/\bGNRE\b/,DAE:/\bDAE\b/,BOLETO:/BOLETO|LINHA DIGITAVEL/,CERTIDAO:/CERTIDAO/};
 const k=norm(tipo);const pattern=patterns[k]||(k.includes('CERTIDAO')||k.includes('CND')?patterns.CERTIDAO:null);if(pattern&&!pattern.test(n))throw Error('Tipo de documento não identificado como '+tipo+'.');if(!pattern)warnings.push('Tipo documental requer conferência humana.');
 if(competencia){const [y,m]=competencia.split('-');if(!n.includes(m+'/'+y)&&!n.includes(m+'-'+y)&&!n.includes(y+'-'+m))warnings.push('Competência não localizada com segurança: '+m+'/'+y);}
 if(vencimento){const [y,m,d]=vencimento.split('-');if(!n.includes(d+'/'+m+'/'+y)&&!n.includes(vencimento))warnings.push('Vencimento registrado não localizado no PDF.');}
 if(company?.razao_social&&!n.includes(norm(company.razao_social)))warnings.push('Razão social não localizada literalmente.');
 warnings.push('Confira titular, competência, valor, órgão emissor e autenticidade. A leitura textual não valida assinatura ou pagamento.');
 if(!window.confirm('Conferência documental:\n'+(expected?'CNPJ localizado: '+expected+'\n':'')+warnings.join('\n')+'\n\nConfirma o arquivamento?'))throw Error('Arquivamento cancelado para revisão.');
}
