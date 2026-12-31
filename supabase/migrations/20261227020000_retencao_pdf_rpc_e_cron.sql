-- Bloco 2 (27/12/2026) — PREPARADA, NÃO APLICADA. Aplicar só com aprovação
-- específica, nesta ordem:
--   1. Criar o segredo no Vault com o nome 'pdf_retention_secret'
--      (valor aleatório de 32+ caracteres, fora do repositório e do chat).
--   2. Aplicar esta migration (cria a RPC e substitui o job de cron).
--   3. Redeploy da edge function expire-proposal-documents com
--      verify_jwt = false (hoje está true em produção; a autenticação passa
--      a ser só o header x-retention-secret conferido pela RPC).
--   4. Testar uma chamada manual e conferir cron.job_run_details no dia
--      seguinte.
--
-- Contexto: verify_pdf_retention_secret não existe em produção, embora a
-- edge function a chame; o job atual faz GET sem o header e com um token
-- Bearer em texto claro no comando (tratar como exposto e rotacionar). Na
-- prática, a expiração de PDFs de proposta não roda hoje. Esta migration
-- não contém nenhum segredo: o valor vive só no Vault e é lido em tempo de
-- execução pelo job e pela RPC.

create or replace function public.verify_pdf_retention_secret(candidate text)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select candidate is not null
     and length(candidate) >= 32
     and exists (
       select 1
       from vault.decrypted_secrets s
       where s.name = 'pdf_retention_secret'
         and s.decrypted_secret = candidate
     );
$function$;

revoke all on function public.verify_pdf_retention_secret(text) from public, anon, authenticated;
grant execute on function public.verify_pdf_retention_secret(text) to service_role;

-- Substitui o job quebrado (mesmo nome): POST com o segredo do Vault no
-- header, sem token embutido no comando. A URL é a do projeto de produção;
-- em outro ambiente, trocar o ref antes de aplicar.
select cron.schedule(
  'expire-proposal-documents',
  '0 3 * * *',
  $job$
  select net.http_post(
    url := 'https://zbyvordpkamtamedjtqp.supabase.co/functions/v1/expire-proposal-documents',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-retention-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'pdf_retention_secret')
    ),
    body := '{}'::jsonb
  );
  $job$
);
