create table public.team_chat (id uuid primary key default gen_random_uuid(),org_id uuid not null references public.organizations(id),sender_id uuid not null default auth.uid() references auth.users(id),body text not null default '',file_path text,file_name text,created_at timestamptz not null default now(),check(length(body)<=4000),check(length(trim(body))>0 or file_path is not null),check(file_path is null or (split_part(file_path,'/',1)=org_id::text and split_part(file_path,'/',2)='chat' and split_part(file_path,'/',3)=sender_id::text)));
alter table public.team_chat enable row level security;
grant select,insert on public.team_chat to authenticated;
create policy chat_read on public.team_chat for select to authenticated using(public.is_member(org_id));
create policy chat_send on public.team_chat for insert to authenticated with check(public.is_member(org_id) and sender_id=auth.uid());
create index team_chat_org_time on public.team_chat(org_id,created_at desc);