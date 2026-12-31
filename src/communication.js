import {supabase} from './supabase';

// Bloco 5 (auditoria 27/12/2026): log de todo envio ao cliente.
// WhatsApp/e-mail abrem fora do sistema (wa.me/mailto), então o registro é
// honesto: status 'aberto_no_app' significa que a mensagem foi preparada e o
// aplicativo foi aberto — não confirma que o cliente recebeu. O log é
// imutável no banco (só insert/select) e a falha ao registrar nunca bloqueia
// o envio em si; ela é devolvida para a tela avisar.
export function whatsappDigits(raw){
 let digits=String(raw||'').replace(/\D/g,'');
 if(digits.length===10||digits.length===11)digits='55'+digits;
 return digits.length>=12&&digits.length<=15?digits:'';
}
export function validEmail(raw){return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(raw||'').trim());}

export async function logCommunication({org,companyId,contactId,canal,destino,assunto,mensagem,contexto,referenciaId}){
 try{
  const {error}=await supabase.from('communication_log').insert({
   org_id:org,
   company_id:companyId||null,
   contact_id:contactId||null,
   canal,
   destino:destino||null,
   assunto:assunto||null,
   mensagem:mensagem||null,
   contexto:contexto||null,
   referencia_id:referenciaId||null,
   status:'aberto_no_app'
  });
  return error?error.message:null;
 }catch(e){return e.message||'falha ao registrar';}
}

// Abre WhatsApp ou e-mail e registra o envio. Retorna aviso (string) se o
// registro falhou, ou null. Lança erro se o destino for inválido.
export async function sendToClient({org,companyId,contactId,canal,destino,assunto,mensagem,contexto,referenciaId}){
 if(canal==='whatsapp'){
  const digits=whatsappDigits(destino);
  if(!digits)throw Error('WhatsApp inválido: informe DDD e número (o DDI 55 é acrescentado se faltar).');
  window.open('https://wa.me/'+digits+'?text='+encodeURIComponent(mensagem||''),'_blank','noopener,noreferrer');
 }else if(canal==='email'){
  if(!validEmail(destino))throw Error('E-mail inválido.');
  window.location.href='mailto:'+destino.trim()+'?subject='+encodeURIComponent(assunto||'MetOn')+'&body='+encodeURIComponent(mensagem||'');
 }else throw Error('Canal não suportado: '+canal);
 const logError=await logCommunication({org,companyId,contactId,canal,destino,assunto,mensagem,contexto,referenciaId});
 return logError?'Mensagem aberta, mas o registro do envio falhou ('+logError+'). Aplique a migration do Bloco 5 para ativar o log.':null;
}

// Token do link público de coleta: 32 bytes aleatórios em base64url.
// No banco fica só o SHA-256; o link puro aparece uma única vez, na criação
// ou regeneração. Perdeu o link, regenera (o anterior morre na hora).
export function newCollectionToken(){
 const bytes=new Uint8Array(32);
 crypto.getRandomValues(bytes);
 let binary='';bytes.forEach(b=>{binary+=String.fromCharCode(b);});
 return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
export async function hashToken(token){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
export function collectionLink(token){return window.location.origin+'/coleta/'+token;}

// Bloco 7: mesmo token de 32 bytes/hash para o link público de aceite da
// proposta (/aceite/<token>). Reutiliza newCollectionToken/hashToken acima;
// o nome genérico evita duplicar a geração em outro módulo.
export const newLinkToken = newCollectionToken;
export function acceptanceLink(token){return window.location.origin+'/aceite/'+token;}
