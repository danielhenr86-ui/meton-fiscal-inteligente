-- MetOn Fiscal Inteligente: integridade entre empresas e organizações
-- Aplicar após 0001_lovable_schema.sql no Supabase EXCLUSIVO do CRM.
-- Não contém dados de clientes.
insert into storage.buckets (id,name,public,file_size_limit)
values ('documentos','documentos',false,12582912)
on conflict (id) do update set public=false, file_size_limit=excluded.file_size_limit;

create or replace function public.guard_org_integrity()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  relation_name text;
  field_name text;
  target_id uuid;
  target_org uuid;
begin
  if tg_op = 'UPDATE' and new.org_id is distinct from old.org_id then
    raise exception 'Não é permitido transferir registros entre escritórios por atualização';
  end if;

  for field_name,relation_name in
    select v.field, v.relation from (
      values
        ('company_id','companies'),
        ('obligation_id','obligations'),
        ('rule_id','rules'),
        ('news_id','legislative_news'),
        ('checklist_id','audit_checklists')
    ) as v(field,relation)
  loop
    if (
      (tg_table_name='contacts' and field_name='company_id')
      or (tg_table_name='rules' and field_name='obligation_id')
      or (tg_table_name='news_companies' and field_name in ('company_id','news_id'))
      or (tg_table_name='tasks' and field_name in ('company_id','obligation_id','rule_id','news_id'))
      or (tg_table_name='audit_checklists' and field_name='company_id')
      or (tg_table_name='audit_items' and field_name='checklist_id')
      or (tg_table_name='certidoes' and field_name='company_id')
      or (tg_table_name='documents' and field_name='company_id')
    ) then
      target_id := nullif(to_jsonb(new)->>field_name, '')::uuid;
      if target_id is not null then
        execute format('select org_id from public.%I where id = $1',relation_name)
          into target_org using target_id;
        if target_org is distinct from new.org_id then
          raise exception 'Vínculo % em % não pertence ao mesmo escritório',field_name,tg_table_name;
        end if;
      end if;
    end if;
  end loop;
  return new;
end $$;
revoke all on function public.guard_org_integrity() from public,anon,authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'companies','contacts','obligations','rules','legislative_news','news_companies',
    'tasks','audit_checklists','audit_items','certidoes','documents'
  ] loop
    execute format('create trigger trg_org_integrity_%I before insert or update on public.%I for each row execute function public.guard_org_integrity()', t,t);
  end loop;
end $$;

-- Regras editadas deixam de ser consideradas verificadas.
create or replace function public.invalidate_changed_rule()
returns trigger language plpgsql set search_path=public as $$
begin
  if old.status='verificada'
     and (
       new.obligation_id is distinct from old.obligation_id
       or new.vigencia_inicio is distinct from old.vigencia_inicio
       or new.vigencia_fim is distinct from old.vigencia_fim
       or new.regimes is distinct from old.regimes
       or new.cnaes is distinct from old.cnaes
       or new.fatos_geradores is distinct from old.fatos_geradores
       or new.uf is distinct from old.uf
       or new.municipio is distinct from old.municipio
       or new.excecoes is distinct from old.excecoes
       or new.dia_vencimento is distinct from old.dia_vencimento
       or new.meses_apos_competencia is distinct from old.meses_apos_competencia
       or new.fonte_oficial_url is distinct from old.fonte_oficial_url
     )
  then
    new.status:='rascunho';
    new.verificado_por:=null;
    new.verificado_em:=null;
  end if;
  return new;
end $$;
create trigger trg_rule_invalidation before update on public.rules
for each row execute function public.invalidate_changed_rule();

alter table public.tasks
add constraint task_confirmed_deadline_requires_evidence
check (not prazo_definitivo or (vencimento is not null and length(trim(coalesce(evidencias,'')))>0));

-- RLS de objetos já foi instalado na migração 0001; verificar que bucket permanece privado.
