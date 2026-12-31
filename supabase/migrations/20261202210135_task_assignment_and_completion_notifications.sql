-- Baseline reconstruída no Bloco 2 (27/12/2026) a partir do schema real de
-- produção. Consolida as migrations aplicadas em 02/12/2026 sem arquivo no
-- repositório: 20261202210135 (notificações), 20261202210220 (update só em
-- read_at), 20261202210331 e 20261202210338 (tasks.assigned_by). Policies
-- com helpers public.* da época; 20261203022000/022526 convertem e otimizam.

alter table public.tasks add column if not exists assigned_by uuid references auth.users(id) on delete set null;

create table if not exists public.task_notifications (
  id uuid default gen_random_uuid() not null,
  org_id uuid not null,
  task_id uuid not null,
  recipient_id uuid not null,
  actor_id uuid,
  event_type text not null,
  title text not null,
  message text not null,
  priority text default 'normal'::text not null,
  due_date date,
  read_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  constraint task_notifications_event_type_check check ((event_type = any (array['task_assigned'::text, 'task_reassigned'::text, 'task_completed'::text]))),
  constraint task_notifications_actor_id_fkey foreign key (actor_id) references auth.users(id) on delete set null,
  constraint task_notifications_org_id_fkey foreign key (org_id) references public.organizations(id) on delete cascade,
  constraint task_notifications_recipient_id_fkey foreign key (recipient_id) references auth.users(id) on delete cascade,
  constraint task_notifications_task_id_fkey foreign key (task_id) references public.tasks(id) on delete cascade,
  constraint task_notifications_pkey primary key (id)
);
create index if not exists task_notifications_recipient_created_idx on public.task_notifications using btree (recipient_id, created_at desc);
alter table public.task_notifications enable row level security;

drop policy if exists "usuario le suas notificacoes de tarefas" on public.task_notifications;
create policy "usuario le suas notificacoes de tarefas" on public.task_notifications for select to authenticated
  using (((recipient_id = (select auth.uid() as uid)) and (select public.is_member(task_notifications.org_id) as is_member)));
drop policy if exists "usuario marca suas notificacoes" on public.task_notifications;
create policy "usuario marca suas notificacoes" on public.task_notifications for update to authenticated
  using (((recipient_id = (select auth.uid() as uid)) and (select public.is_member(task_notifications.org_id) as is_member)))
  with check (((recipient_id = (select auth.uid() as uid)) and (select public.is_member(task_notifications.org_id) as is_member)));

-- Quem insere é o trigger security definer; authenticated só lê e marca lida.
revoke all on public.task_notifications from public, anon, authenticated;
grant select on public.task_notifications to authenticated;
grant update (read_at) on public.task_notifications to authenticated;
grant all on public.task_notifications to service_role;

create or replace function private.set_task_creator()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
 if new.created_by is null then new.created_by:=auth.uid(); end if;
 if tg_op='INSERT' and new.responsavel_id is not null then new.assigned_by:=auth.uid(); end if;
 if tg_op='UPDATE' and new.responsavel_id is distinct from old.responsavel_id then new.assigned_by:=auth.uid(); end if;
 return new;
end $function$;

create or replace function private.notify_task_assignment_and_completion()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
 _actor uuid:=auth.uid();
 _company text;
 _title text;
 _due text;
 _priority text;
 _recipient uuid;
begin
 select coalesce(razao_social,'empresa não identificada') into _company from public.companies where id=new.company_id;
 _title:=coalesce(nullif(new.titulo,''),'Tarefa');
 _due:=case when new.vencimento is null then 'Prazo não informado' else 'Prazo: '||to_char(new.vencimento,'DD/MM/YYYY') end;
 _priority:=case new.prioridade when 'alta' then 'ALTA' when 'baixa' then 'BAIXA' else 'NORMAL' end;

 if tg_op='INSERT' then
  if new.responsavel_id is not null then
   insert into public.task_notifications(org_id,task_id,recipient_id,actor_id,event_type,title,message,priority,due_date)
   values(new.org_id,new.id,new.responsavel_id,_actor,'task_assigned','Nova tarefa atribuída: '||_title,
    'Você recebeu a tarefa "'||_title||'" — '||coalesce(_company,'Escritório')||'. '||_due||'. Importância: '||_priority||'.',
    coalesce(new.prioridade,'normal'),new.vencimento);
  end if;
 elsif tg_op='UPDATE' then
  if new.responsavel_id is not null and new.responsavel_id is distinct from old.responsavel_id then
   insert into public.task_notifications(org_id,task_id,recipient_id,actor_id,event_type,title,message,priority,due_date)
   values(new.org_id,new.id,new.responsavel_id,_actor,'task_reassigned','Tarefa atribuída a você: '||_title,
    'Você foi definido como responsável pela tarefa "'||_title||'" — '||coalesce(_company,'Escritório')||'. '||_due||'. Importância: '||_priority||'.',
    coalesce(new.prioridade,'normal'),new.vencimento);
  end if;
  if new.status='concluida' and old.status is distinct from 'concluida' then
   _recipient:=coalesce(new.assigned_by,new.created_by);
   if _recipient is not null then
    insert into public.task_notifications(org_id,task_id,recipient_id,actor_id,event_type,title,message,priority,due_date)
    values(new.org_id,new.id,_recipient,_actor,'task_completed','Tarefa concluída: '||_title,
     'A tarefa "'||_title||'" foi marcada como concluída pelo responsável. '||_due||'. Importância: '||_priority||'.',
     coalesce(new.prioridade,'normal'),new.vencimento);
   end if;
  end if;
 end if;
 return new;
end $function$;

revoke all on function private.set_task_creator() from public, anon, authenticated;
revoke all on function private.notify_task_assignment_and_completion() from public, anon, authenticated;

drop trigger if exists trg_set_task_creator on public.tasks;
create trigger trg_set_task_creator before insert or update of responsavel_id on public.tasks
  for each row execute function private.set_task_creator();
drop trigger if exists trg_notify_task_assignment_completion on public.tasks;
create trigger trg_notify_task_assignment_completion after insert or update of responsavel_id, status on public.tasks
  for each row execute function private.notify_task_assignment_and_completion();
