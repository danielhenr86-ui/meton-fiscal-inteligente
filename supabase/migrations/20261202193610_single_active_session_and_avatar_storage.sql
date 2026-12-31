-- Baseline reconstruída no Bloco 2 (27/12/2026) a partir do schema real de
-- produção. Aplicada em produção em 02/12/2026 sem arquivo no repositório
-- (inclui o schema private e as RPCs de sessão que as migrations de 03/12
-- pressupõem, e o bucket avatars com as policies do dono).

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table if not exists public.active_sessions (
  user_id uuid not null,
  session_id uuid not null,
  client_id uuid not null,
  updated_at timestamp with time zone default now() not null,
  constraint active_sessions_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade,
  constraint active_sessions_pkey primary key (user_id)
);
alter table public.active_sessions enable row level security;
revoke all on public.active_sessions from public, anon, authenticated;
grant all on public.active_sessions to service_role;

create or replace function private.claim_active_session(_client_id text)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
 _uid uuid := auth.uid();
 _sid uuid;
 _cid uuid;
begin
 if _uid is null then return false; end if;
 begin _sid := (auth.jwt()->>'session_id')::uuid; exception when others then return false; end;
 begin _cid := _client_id::uuid; exception when others then return false; end;
 if _sid is null then return false; end if;
 insert into public.active_sessions(user_id,session_id,client_id,updated_at)
 values(_uid,_sid,_cid,now())
 on conflict(user_id) do update set session_id=excluded.session_id,client_id=excluded.client_id,updated_at=now();
 return true;
end;
$function$;

create or replace function private.is_active_session()
 returns boolean
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'auth'
as $function$
 select exists(
  select 1 from public.active_sessions s
  where s.user_id=auth.uid()
    and s.session_id=(auth.jwt()->>'session_id')::uuid
 )
$function$;

create or replace function public.claim_active_session(_client_id text)
 returns boolean
 language sql
 set search_path to 'public', 'private'
as $function$ select private.claim_active_session(_client_id) $function$;

create or replace function public.is_active_session()
 returns boolean
 language sql
 stable
 set search_path to 'public', 'private'
as $function$ select private.is_active_session() $function$;

revoke all on function private.claim_active_session(text) from public, anon;
revoke all on function private.is_active_session() from public, anon;
grant execute on function private.claim_active_session(text) to authenticated;
grant execute on function private.is_active_session() to authenticated;
revoke all on function public.claim_active_session(text) from public, anon;
revoke all on function public.is_active_session() from public, anon;
grant execute on function public.claim_active_session(text) to authenticated, service_role;
grant execute on function public.is_active_session() to authenticated, service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 3145728, array['image/jpeg','image/png','image/webp']::text[])
on conflict (id) do nothing;

drop policy if exists "avatar owner read" on storage.objects;
create policy "avatar owner read" on storage.objects for select to authenticated
  using (((bucket_id = 'avatars'::text) and ((storage.foldername(name))[1] = (auth.uid())::text)));
drop policy if exists "avatar owner insert" on storage.objects;
create policy "avatar owner insert" on storage.objects for insert to authenticated
  with check (((bucket_id = 'avatars'::text) and ((storage.foldername(name))[1] = (auth.uid())::text)));
drop policy if exists "avatar owner update" on storage.objects;
create policy "avatar owner update" on storage.objects for update to authenticated
  using (((bucket_id = 'avatars'::text) and ((storage.foldername(name))[1] = (auth.uid())::text)))
  with check (((bucket_id = 'avatars'::text) and ((storage.foldername(name))[1] = (auth.uid())::text)));
drop policy if exists "avatar owner delete" on storage.objects;
create policy "avatar owner delete" on storage.objects for delete to authenticated
  using (((bucket_id = 'avatars'::text) and ((storage.foldername(name))[1] = (auth.uid())::text)));
