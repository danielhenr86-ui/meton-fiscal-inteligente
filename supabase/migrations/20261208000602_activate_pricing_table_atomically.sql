-- Atomically activate a draft price table and archive the previous active version.
-- The operation runs as the authenticated caller and remains subject to RLS.

create unique index if not exists pricing_items_table_code_uidx
  on public.pricing_items (pricing_table_id, declaration_code);

create or replace function public.activate_pricing_table(_pricing_table_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_org uuid;
begin
  if auth.uid() is null then
    raise exception 'Autenticação obrigatória';
  end if;

  select org_id into target_org
  from public.pricing_tables
  where id = _pricing_table_id;

  if target_org is null then
    raise exception 'Tabela de preços não encontrada';
  end if;

  if not private.has_org_role(target_org, array['admin']::public.org_role[]) then
    raise exception 'Somente administradores podem ativar uma tabela de preços';
  end if;

  if not exists (
    select 1 from public.pricing_tables
    where id = _pricing_table_id
      and org_id = target_org
      and status = 'draft'
  ) then
    raise exception 'Somente uma tabela em rascunho pode ser ativada';
  end if;

  update public.pricing_tables
  set status = 'archived'
  where org_id = target_org
    and status = 'active';

  update public.pricing_tables
  set status = 'active'
  where id = _pricing_table_id
    and org_id = target_org
    and status = 'draft';

  if not found then
    raise exception 'Não foi possível ativar a tabela de preços';
  end if;
end;
$$;

revoke all on function public.activate_pricing_table(uuid) from public, anon;
grant execute on function public.activate_pricing_table(uuid) to authenticated;
