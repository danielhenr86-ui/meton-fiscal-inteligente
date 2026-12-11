-- STAGING ONLY: expose the verifier through PostgREST to service_role only.
create or replace function public.verify_pdf_retention_secret(candidate text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select candidate is not null
     and length(candidate) >= 32
     and exists (
       select 1
       from vault.decrypted_secrets
       where name = 'meton_pdf_retention_secret'
         and decrypted_secret = candidate
     );
$$;

revoke all on function public.verify_pdf_retention_secret(text) from public, anon, authenticated;
grant execute on function public.verify_pdf_retention_secret(text) to service_role;