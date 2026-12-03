-- Alertas automáticos para notícias normativas de alto impacto.
create table if not exists public.legislative_notifications (
 id uuid primary key default gen_random_uuid(),
 org_id uuid not null references public.organizations(id) on delete cascade,
 news_id uuid not null references public.legislative_news(id) on delete cascade,
 recipient_id uuid not null references auth.users(id) on delete cascade,
 title text not null,
 message text not null,
 importance text not null check (importance in ('alta','critica')),
 source_url text,
 read_at timestamptz,
 created_at timestamptz not null default now(),
 unique(org_id,news_id,recipient_id)
);
alter table public.legislative_notifications enable row level security;
create policy "membros leem seus alertas normativos" on public.legislative_notifications
 for select to authenticated using (recipient_id=(select auth.uid()) and (select private.is_member(org_id)));
create policy "usuario marca seus alertas normativos" on public.legislative_notifications
 for update to authenticated using (recipient_id=(select auth.uid()) and (select private.is_member(org_id)))
 with check (recipient_id=(select auth.uid()) and (select private.is_member(org_id)));
create index if not exists legislative_notifications_inbox_idx on public.legislative_notifications(org_id,recipient_id,created_at desc);
create or replace function private.notify_high_impact_legislation()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if new.is_demo is true or new.importancia not in ('alta','critica') then return new; end if;
 if tg_op='UPDATE' and old.importancia in ('alta','critica')
    and old.titulo is not distinct from new.titulo
    and old.url is not distinct from new.url then return new; end if;
 insert into public.legislative_notifications(org_id,news_id,recipient_id,title,message,importance,source_url)
 select new.org_id,new.id,m.user_id,
        case when new.importancia='critica' then 'Alerta normativo crítico' else 'Alerta normativo de alto impacto' end,
        coalesce(new.titulo,'Nova alteração normativa')||' — '||coalesce(new.resumo,'Consulte a publicação e avalie os impactos para a carteira.'),
        new.importancia,new.url
 from public.memberships m
 where m.org_id=new.org_id and m.approved=true
 on conflict(org_id,news_id,recipient_id) do nothing;
 return new;
end $$;
drop trigger if exists trg_notify_high_impact_legislation on public.legislative_news;
create trigger trg_notify_high_impact_legislation
 after insert or update of importancia,titulo,url on public.legislative_news
 for each row when (new.importancia in ('alta','critica') and new.is_demo=false)
 execute function private.notify_high_impact_legislation();
