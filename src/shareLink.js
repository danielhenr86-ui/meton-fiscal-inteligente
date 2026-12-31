import {supabase} from './supabase';

// Bloco 1 (auditoria 27/12/2026): link de compartilhamento externo curto e registrado.
// Antes: 7 dias (604800s), sem registro. Agora: 4 horas, com log em document_share_log.
// Se o registro falhar (ex.: migration ainda não aplicada), o link NÃO é entregue:
// compartilhar documento de cliente sem trilha é exatamente o risco que o bloco fecha.
export const SHARE_LINK_TTL_SECONDS=4*60*60;
export const SHARE_LINK_TTL_LABEL='válido por 4 horas';

export async function createRegisteredShareLink({org,path,title,source}){
 if(!path)throw Error('Documento sem arquivo associado.');
 const {data:link,error}=await supabase.storage.from('documentos').createSignedUrl(path,SHARE_LINK_TTL_SECONDS);
 if(error)throw error;
 const expiresAt=new Date(Date.now()+SHARE_LINK_TTL_SECONDS*1000).toISOString();
 const {error:logError}=await supabase.from('document_share_log').insert({
  org_id:org,
  storage_path:path,
  titulo:title||null,
  origem:source||null,
  expires_at:expiresAt
 });
 if(logError)throw Error('Link não compartilhado: não foi possível registrar o envio ('+logError.message+'). Aplique a migration do Bloco 1 antes de compartilhar.');
 return link.signedUrl;
}
