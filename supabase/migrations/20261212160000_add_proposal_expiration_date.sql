alter table public.proposals
  add column if not exists expires_on date;

update public.proposals
set expires_on = ((created_at at time zone 'America/Sao_Paulo')::date + 10)
where expires_on is null;

alter table public.proposals
  alter column expires_on set default (((now() at time zone 'America/Sao_Paulo')::date) + 10),
  alter column expires_on set not null;