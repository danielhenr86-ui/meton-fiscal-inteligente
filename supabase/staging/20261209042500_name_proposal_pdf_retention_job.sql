-- STAGING ONLY: daily retention cleanup for expired proposal PDFs.
select cron.unschedule(jobid)
from cron.job
where jobname in ('purge-expired-proposal-pdfs','expire-proposal-documents-daily');

select cron.schedule(
  'expire-proposal-documents-daily',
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