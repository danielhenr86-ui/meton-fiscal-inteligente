-- STAGING ONLY: daily retention cleanup for expired proposal PDFs.
-- This endpoint accepts no paths or parameters and deletes only records whose
-- expires_at is already in the past. The publishable key is public by design.
select cron.unschedule(jobid)
from cron.job
where jobname = 'purge-expired-proposal-pdfs';

select cron.schedule(
  'purge-expired-proposal-pdfs',
  '15 3 * * *',
  $job$
    select net.http_post(
      url := 'https://bnegklmctpyihapennsh.supabase.co/functions/v1/purge-expired-proposal-pdfs',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', 'sb_publishable_VOTvA-udaBIZoK1jkinh5Q_lLyYgqSM'
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 30000
    );
  $job$
);
