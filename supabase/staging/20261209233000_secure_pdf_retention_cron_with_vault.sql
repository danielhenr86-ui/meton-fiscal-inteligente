-- STAGING ONLY: Vault-backed secret for the scheduled PDF-retention invocation.
do $$
begin
  if not exists (
    select 1 from vault.decrypted_secrets where name = 'meton_pdf_retention_secret'
  ) then
    perform vault.create_secret(
      encode(gen_random_bytes(32), 'hex'),
      'meton_pdf_retention_secret',
      'Shared secret used only by the staging pg_cron job to invoke expire-proposal-documents'
    );
  end if;
end
$$;

create or replace function private.verify_pdf_retention_secret(candidate text)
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

revoke all on function private.verify_pdf_retention_secret(text) from public, anon, authenticated;
grant execute on function private.verify_pdf_retention_secret(text) to service_role;

select cron.schedule(
  'expire-proposal-documents-daily',
  '15 3 * * *',
  $job$
    select net.http_post(
      url := 'https://bnegklmctpyihapennsh.supabase.co/functions/v1/expire-proposal-documents',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', 'sb_publishable_VOTvA-udaBIZoK1jkinh5Q_lLyYgqSM',
        'x-retention-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'meton_pdf_retention_secret')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 30000
    );
  $job$
);