-- STAGING ONLY: daily retention cleanup for expired proposal PDFs.
-- The anon key is publishable. The function accepts no user-supplied paths and
-- only removes records whose expires_at is already in the past.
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
        'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJuZWdrbG1jdHB5aWhhcGVubnNoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY2ODc0MDQsImV4cCI6MjExMjI2MzQwNH0.WL3BOoteeXU2zO075W8W-2-t7i3bE619S_6RyPoaynE',
        'apikey', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJuZWdrbG1jdHB5aWhhcGVubnNoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY2ODc0MDQsImV4cCI6MjExMjI2MzQwNH0.WL3BOoteeXU2zO075W8W-2-t7i3bE619S_6RyPoaynE'
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 30000
    );
  $job$
);
