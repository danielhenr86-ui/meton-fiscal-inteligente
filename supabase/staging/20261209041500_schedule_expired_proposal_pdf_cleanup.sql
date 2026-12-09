-- STAGING ONLY: daily retention cleanup for expired proposal PDFs.
-- The publishable key is public by design. The endpoint accepts no paths and
-- only removes expired Storage objects while preserving metadata for audit.
select cron.unschedule(jobid)
from cron.job
where jobname = 'purge-expired-proposal-pdfs';

select cron.schedule(
  'purge-expired-proposal-pdfs',
  '15 3 * * *',
  $job$
    select net.http_post(
      url := 'https://bnegklmctpyihapennsh.supabase.co/functions/v1/expire-proposal-documents',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', 'sb_publishable_VOTvA-udaBIZoK1jkinh5Q_lLyYgqSM'
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 30000
    );
  $job$
);
