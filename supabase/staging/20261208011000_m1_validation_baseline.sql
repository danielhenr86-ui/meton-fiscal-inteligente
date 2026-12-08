-- STAGING ONLY: minimal CRM/auth dependencies required to validate M1.
-- Do not run this baseline against production. It intentionally creates no production data.
create schema if not exists private;
create type public.org_role as enum ('admin','analista','revisor');

create table public.organizations (
 id uuid primary key default gen_random_uuid(),
 nome text not null,
 created_at timestamptz not null default now(),
 constraint single_meton_org check (id='9a075a36-c237-4980-a6c8-1c6fdfa7d19d'::uuid)
);

create table public.memberships (
 id uuid primary key default gen_random_uuid(),
 org_id uuid not null references public.organizations(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 role public.org_role not null default 'analista',
 created_at timestamptz not null default now(),
 approved boolean not null default false,
 unique(org_id,user_id)
);

create table public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 nome text,
 email text,
 created_at timestamptz not null default now(),
 telefone text,
 cargo text,
 avatar_path text,
 updated_at timestamptz not null default now()
);

create table public.active_sessions (
 user_id uuid primary key references auth.users(id) on delete cascade,
 session_id uuid not null,
 client_id uuid not null,
 updated_at timestamptz not null default now()
);

create table public.companies (
 id uuid primary key default gen_random_uuid(),
 org_id uuid not null references public.organizations(id) on delete cascade,
 is_demo boolean not null default false,
 cnpj text not null,
 razao_social text not null,
 nome_fantasia text,
 cnae_principal text,
 cnaes_secundarios text[] not null default '{}',
 porte text not null default 'ME' check (porte in ('MEI','ME','EPP','Demais')),
 regime text not null default 'SN' check (regime in ('MEI','SN','LP','LR')),
 regime_vigencia_inicio date,
 regime_vigencia_fim date,
 uf text not null default 'GO',
 municipio text not null default 'Anápolis',
 inscricao_estadual text,
 inscricao_municipal text,
 atividades text[] not null default '{}',
 possui_folha boolean not null default false,
 qtd_funcionarios integer,
 retencoes text[] not null default '{}',
 responsavel_id uuid references auth.users(id),
 status text not null default 'ativa',
 observacoes text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 natureza_juridica text,
 situacao_cadastral text,
 data_abertura date,
 logradouro text,
 numero text,
 complemento text,
 bairro text,
 cep text,
 telefone text,
 email_cadastral text,
 consulta_cnpj_em timestamptz,
 consulta_cnpj_fonte text,
 unique(org_id,cnpj)
);

create or replace function public.touch_updated()
returns trigger language plpgsql set search_path=''
as $$ begin new.updated_at:=now(); return new; end $$;

create or replace function private.is_active_session()
returns boolean language sql stable security definer set search_path='pg_catalog','public','auth'
as $$
 select exists(select 1 from public.active_sessions s
  where s.user_id=auth.uid() and s.session_id=(auth.jwt()->>'session_id')::uuid)
$$;

create or replace function private.claim_active_session(_client_id text)
returns boolean language plpgsql security definer set search_path='pg_catalog','public','auth'
as $
declare _uid uuid:=auth.uid(); _sid uuid; _cid uuid;
begin
 if _uid is null then return false; end if;
 begin _sid:=(auth.jwt()->>'session_id')::uuid; exception when others then return false; end;
 begin _cid:=_client_id::uuid; exception when others then return false; end;
 if _sid is null then return false; end if;
 insert into public.active_sessions(user_id,session_id,client_id,updated_at)
 values(_uid,_sid,_cid,now())
 on conflict(user_id) do update set session_id=excluded.session_id,client_id=excluded.client_id,updated_at=now();
 return true;
end $;

create or replace function public.claim_active_session(_client_id text)
returns boolean language sql set search_path='public','private'
as $ select private.claim_active_session(_client_id) $;

create or replace function public.is_active_session()
returns boolean language sql stable set search_path='public','private'
as $ select private.is_active_session() $;

create or replace function private.is_member(_org uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select public.is_active_session() and exists(
  select 1 from public.memberships m
  where m.org_id=_org and m.user_id=auth.uid() and m.approved
 )
$$;

create or replace function private.has_org_role(_org uuid,_roles public.org_role[])
returns boolean language sql stable security definer set search_path=''
as $$
 select public.is_active_session() and exists(
  select 1 from public.memberships m
  where m.org_id=_org and m.user_id=auth.uid() and m.approved and m.role=any(_roles)
 )
$$;

create or replace function private.can_write(_org uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select private.has_org_role(_org,array['admin','analista']::public.org_role[]) $$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path='public'
as $$
declare first_user boolean;
begin
 insert into public.profiles(id,nome,email)
 values(new.id,coalesce(new.raw_user_meta_data->>'nome',split_part(new.email,'@',1)),new.email)
 on conflict(id) do nothing;
 select not exists(select 1 from public.memberships where org_id='9a075a36-c237-4980-a6c8-1c6fdfa7d19d'::uuid and approved)
 into first_user;
 insert into public.memberships(org_id,user_id,role,approved)
 values('9a075a36-c237-4980-a6c8-1c6fdfa7d19d'::uuid,new.id,
  case when first_user then 'admin'::public.org_role else 'analista'::public.org_role end,first_user);
 return new;
end $$;

insert into public.organizations(id,nome)
values('9a075a36-c237-4980-a6c8-1c6fdfa7d19d'::uuid,'MetOn — Homologação')
on conflict(id) do nothing;

create trigger on_auth_user_created_m1_staging after insert on auth.users
for each row execute function public.handle_new_user();

alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.profiles enable row level security;
alter table public.active_sessions enable row level security;
alter table public.companies enable row level security;

create policy "membros veem org" on public.organizations for select to authenticated using(private.is_member(id));
create policy "admin altera org" on public.organizations for update to authenticated using(private.has_org_role(id,array['admin']::public.org_role[]));
create policy membership_self_read on public.memberships for select to authenticated
 using(user_id=(select auth.uid()) or (select private.is_member(org_id)));
create policy "admin altera papéis" on public.memberships for update to authenticated
 using(private.has_org_role(org_id,array['admin']::public.org_role[]))
 with check(private.has_org_role(org_id,array['admin']::public.org_role[]));
create policy "admin remove membros" on public.memberships for delete to authenticated
 using(private.has_org_role(org_id,array['admin']::public.org_role[]) and user_id<>(select auth.uid()));
create policy "perfil próprio ou colegas aprovados" on public.profiles for select to authenticated
 using(id=(select auth.uid()) or exists(
  select 1 from public.memberships mine join public.memberships target on target.org_id=mine.org_id
  where mine.user_id=(select auth.uid()) and mine.approved and target.user_id=profiles.id
  and (target.approved or mine.role='admin'::public.org_role)
 ));
create policy "inserir perfil próprio" on public.profiles for insert to authenticated with check(id=(select auth.uid()));
create policy "editar perfil próprio" on public.profiles for update to authenticated using(id=(select auth.uid())) with check(id=(select auth.uid()));
create policy "membros leem" on public.companies for select to authenticated using(private.is_member(org_id));
create policy "editores inserem" on public.companies for insert to authenticated with check(private.can_write(org_id));
create policy "editores atualizam" on public.companies for update to authenticated using(private.can_write(org_id)) with check(private.can_write(org_id));
create policy "admin exclui" on public.companies for delete to authenticated using(private.has_org_role(org_id,array['admin']::public.org_role[]));

grant usage on schema public,private to authenticated;
grant select,insert,update,delete on public.organizations,public.memberships,public.profiles,public.companies to authenticated;
grant select on public.active_sessions to authenticated;
grant all on public.organizations,public.memberships,public.profiles,public.active_sessions,public.companies to service_role;
revoke all on function private.is_active_session() from public,anon;
revoke all on function private.claim_active_session(text) from public,anon;
revoke all on function private.is_member(uuid) from public,anon;
revoke all on function private.has_org_role(uuid,public.org_role[]) from public,anon;
revoke all on function private.can_write(uuid) from public,anon;
grant execute on function private.is_member(uuid),private.has_org_role(uuid,public.org_role[]),private.can_write(uuid) to authenticated;
grant execute on function public.is_active_session(),public.claim_active_session(text) to authenticated;
grant execute on function private.is_active_session(),private.claim_active_session(text) to authenticated;
revoke all on function public.handle_new_user() from public,anon,authenticated;
