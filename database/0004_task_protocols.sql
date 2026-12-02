create unique index if not exists tasks_org_protocol_unique on public.tasks(org_id,protocolo) where protocolo is not null;
create or replace function public.generate_task_protocol()
returns trigger language plpgsql set search_path=public as $$
begin
  if new.protocolo is null or btrim(new.protocolo)='' then
    new.protocolo := 'MTF-' || to_char(now() at time zone 'America/Sao_Paulo','YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  end if;
  return new;
end $$;
revoke all on function public.generate_task_protocol() from public,anon,authenticated;
drop trigger if exists trg_generate_task_protocol on public.tasks;
create trigger trg_generate_task_protocol before insert on public.tasks
for each row execute function public.generate_task_protocol();
