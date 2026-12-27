-- Baseline reconstruída no Bloco 2 (27/12/2026) a partir do schema real de
-- produção. Aplicada em produção em 09/12/2026 sem arquivo no repositório.
-- Reproduz o teto de expiração e as extensões do cron. O job de cron em si
-- NÃO é reproduzido aqui: o job atual de produção está quebrado (GET sem o
-- segredo de retenção e com token em texto claro no comando). A correção
-- está preparada em 20261227020000_retencao_pdf_rpc_e_cron.sql, para aplicar
-- só com aprovação específica.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create or replace function private.cap_proposal_document_expiry()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  new.expires_at := least(new.expires_at, coalesce(new.created_at, now()) + interval '7 days');
  return new;
end;
$function$;

revoke all on function private.cap_proposal_document_expiry() from public, anon, authenticated;

drop trigger if exists proposal_documents_cap_expiry on public.proposal_documents;
create trigger proposal_documents_cap_expiry before insert or update of expires_at on public.proposal_documents
  for each row execute function private.cap_proposal_document_expiry();
