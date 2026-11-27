create type public.org_role as enum ('admin','analista','revisor');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text,
  email text,
  created_at timestamptz not null default now()
);
grant select, insert, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  created_at timestamptz not null default now()
);
grant select, update on public.organizations to authenticated;
grant all on public.organizations to service_role;
alter table public.organizations enable row level security;

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.org_role not null default 'analista',
  created_at timestamptz not null default now(),
  unique (org_id, user_id)
);
grant select, update, delete on public.memberships to authenticated;
grant all on public.memberships to service_role;
alter table public.memberships enable row level security;

create or replace function public.is_member(_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.memberships where org_id=_org and user_id=auth.uid())
$$;
create or replace function public.has_org_role(_org uuid, _roles public.org_role[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.memberships where org_id=_org and user_id=auth.uid() and role = any(_roles))
$$;
create or replace function public.can_write(_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_org_role(_org, array['admin','analista']::public.org_role[])
$$;

create policy "perfil próprio ou colegas" on public.profiles for select to authenticated
  using (id = auth.uid() or exists(select 1 from public.memberships m1 join public.memberships m2 on m1.org_id=m2.org_id where m1.user_id=auth.uid() and m2.user_id=profiles.id));
create policy "editar perfil próprio" on public.profiles for update to authenticated using (id=auth.uid()) with check (id=auth.uid());
create policy "inserir perfil próprio" on public.profiles for insert to authenticated with check (id=auth.uid());

create policy "membros veem org" on public.organizations for select to authenticated using (public.is_member(id));
create policy "admin edita org" on public.organizations for update to authenticated using (public.has_org_role(id, array['admin']::public.org_role[]));

create policy "membros veem membros" on public.memberships for select to authenticated using (public.is_member(org_id));
create policy "admin altera papéis" on public.memberships for update to authenticated using (public.has_org_role(org_id, array['admin']::public.org_role[])) with check (public.has_org_role(org_id, array['admin']::public.org_role[]));
create policy "admin remove membros" on public.memberships for delete to authenticated using (public.has_org_role(org_id, array['admin']::public.org_role[]) and user_id <> auth.uid());

create or replace function public.add_member_by_email(_org uuid, _email text, _role public.org_role) returns text
language plpgsql security definer set search_path = public as $$
declare _uid uuid;
begin
  if not public.has_org_role(_org, array['admin']::public.org_role[]) then raise exception 'Apenas administradores'; end if;
  select id into _uid from auth.users where lower(email)=lower(trim(_email));
  if _uid is null then return 'nao_encontrado'; end if;
  insert into public.memberships(org_id,user_id,role) values (_org,_uid,_role)
    on conflict (org_id,user_id) do update set role = excluded.role;
  return 'ok';
end $$;
revoke execute on function public.add_member_by_email(uuid,text,public.org_role) from anon, public;
grant execute on function public.add_member_by_email(uuid,text,public.org_role) to authenticated;

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  is_demo boolean not null default false,
  cnpj text not null,
  razao_social text not null,
  nome_fantasia text,
  cnae_principal text,
  cnaes_secundarios text[] not null default '{}',
  porte text not null default 'ME',
  regime text not null default 'SN',
  regime_vigencia_inicio date,
  regime_vigencia_fim date,
  uf text not null default 'GO',
  municipio text not null default 'Anápolis',
  inscricao_estadual text,
  inscricao_municipal text,
  atividades text[] not null default '{}',
  possui_folha boolean not null default false,
  qtd_funcionarios int,
  retencoes text[] not null default '{}',
  responsavel_id uuid,
  status text not null default 'ativa',
  observacoes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, cnpj),
  check (porte in ('MEI','ME','EPP','Demais')),
  check (regime in ('MEI','SN','LP','LR'))
);
create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  nome text not null, cargo text, email text, telefone text,
  created_at timestamptz not null default now()
);

create table public.obligations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  codigo text not null,
  nome text not null,
  esfera text not null default 'federal',
  periodicidade text,
  o_que_e text, por_que text, como_executar text, ressalvas text,
  fonte_oficial_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(org_id, codigo),
  check (esfera in ('federal','estadual','municipal'))
);
create table public.rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  obligation_id uuid not null references public.obligations(id) on delete cascade,
  versao int not null default 1,
  status text not null default 'rascunho',
  vigencia_inicio date,
  vigencia_fim date,
  uf text,
  municipio text,
  regimes text[] not null default '{}',
  cnaes text[] not null default '{}',
  fatos_geradores text[] not null default '{}',
  excecoes text,
  dia_vencimento int,
  meses_apos_competencia int not null default 1,
  fonte_oficial_url text,
  notas text,
  verificado_por uuid,
  verificado_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status in ('rascunho','verificada','revogada')),
  check (dia_vencimento is null or dia_vencimento between 1 and 31)
);

create table public.legislative_news (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  is_demo boolean not null default false,
  titulo text not null,
  orgao text,
  url text,
  data_publicacao date,
  data_vigencia date,
  resumo text,
  impacto text not null default 'medio',
  status text not null default 'em_analise',
  created_at timestamptz not null default now(),
  check (impacto in ('baixo','medio','alto'))
);
create table public.news_companies (
  news_id uuid not null references public.legislative_news(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  primary key (news_id, company_id)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  is_demo boolean not null default false,
  company_id uuid references public.companies(id) on delete cascade,
  obligation_id uuid references public.obligations(id) on delete set null,
  rule_id uuid references public.rules(id) on delete set null,
  news_id uuid references public.legislative_news(id) on delete set null,
  titulo text not null,
  competencia date,
  vencimento date,
  prazo_definitivo boolean not null default false,
  status text not null default 'pendente',
  prioridade text not null default 'normal',
  responsavel_id uuid,
  revisor_id uuid,
  protocolo text,
  evidencias text,
  revisado_por uuid,
  revisado_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status in ('pendente','em_andamento','em_revisao','concluida','cancelada')),
  check (prioridade in ('baixa','normal','alta'))
);
create unique index tasks_rule_comp_uniq on public.tasks(company_id, rule_id, competencia);

create table public.audit_checklists (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  is_demo boolean not null default false,
  company_id uuid not null references public.companies(id) on delete cascade,
  titulo text not null,
  competencia date,
  status text not null default 'aberto',
  created_at timestamptz not null default now()
);
create table public.audit_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  checklist_id uuid not null references public.audit_checklists(id) on delete cascade,
  categoria text not null default 'fiscal',
  descricao text not null,
  status text not null default 'pendente',
  divergencia text,
  plano_acao text,
  responsavel_id uuid,
  prazo date,
  revisado_por uuid,
  revisado_em timestamptz,
  created_at timestamptz not null default now(),
  check (status in ('pendente','ok','divergencia','nao_aplicavel'))
);
create table public.certidoes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  is_demo boolean not null default false,
  company_id uuid not null references public.companies(id) on delete cascade,
  tipo text not null,
  orgao text,
  numero text,
  emissao date,
  validade date,
  situacao text not null default 'negativa',
  created_at timestamptz not null default now()
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  is_demo boolean not null default false,
  company_id uuid references public.companies(id) on delete cascade,
  titulo text not null,
  tipo text not null default 'outro',
  competencia date,
  storage_path text,
  observacoes text,
  enviado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.change_log (
  id bigserial primary key,
  org_id uuid not null,
  table_name text not null,
  record_id uuid,
  action text not null,
  changed_by uuid,
  changed_at timestamptz not null default now(),
  old_data jsonb,
  new_data jsonb
);
grant select on public.change_log to authenticated;
grant all on public.change_log to service_role;
alter table public.change_log enable row level security;
create policy "membros veem trilha" on public.change_log for select to authenticated using (public.is_member(org_id));

do $$
declare t text;
begin
  foreach t in array array['companies','contacts','obligations','rules','legislative_news','news_companies','tasks','audit_checklists','audit_items','certidoes','documents'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "membros leem" on public.%I for select to authenticated using (public.is_member(org_id))', t);
    execute format('create policy "editores inserem" on public.%I for insert to authenticated with check (public.can_write(org_id))', t);
    execute format('create policy "admin exclui" on public.%I for delete to authenticated using (public.has_org_role(org_id, array[''admin'']::public.org_role[]))', t);
    if t in ('tasks','audit_items','rules','legislative_news') then
      execute format('create policy "editores e revisores atualizam" on public.%I for update to authenticated using (public.is_member(org_id)) with check (public.is_member(org_id))', t);
    else
      execute format('create policy "editores atualizam" on public.%I for update to authenticated using (public.can_write(org_id)) with check (public.can_write(org_id))', t);
    end if;
  end loop;
end $$;

create policy "editores removem contatos" on public.contacts for delete to authenticated using (public.can_write(org_id));
create policy "editores removem vínculos" on public.news_companies for delete to authenticated using (public.can_write(org_id));

create or replace function public.guard_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if new.status = 'verificada' and (tg_op = 'INSERT' or old.status is distinct from 'verificada') then
    if not public.has_org_role(new.org_id, array['admin','revisor']::public.org_role[]) then
      raise exception 'Somente administradores ou revisores podem verificar regras';
    end if;
    if new.fonte_oficial_url is null or length(trim(new.fonte_oficial_url)) = 0 then
      raise exception 'Regra verificada exige fonte oficial';
    end if;
    if new.dia_vencimento is null then
      raise exception 'Regra verificada exige dia de vencimento';
    end if;
    new.verificado_por := auth.uid();
    new.verificado_em := now();
  end if;
  if tg_op = 'UPDATE' and not public.can_write(new.org_id) then
    if (to_jsonb(new) - 'status' - 'verificado_por' - 'verificado_em' - 'updated_at') <> (to_jsonb(old) - 'status' - 'verificado_por' - 'verificado_em' - 'updated_at') then
      raise exception 'Revisores só podem alterar o status da regra';
    end if;
  end if;
  return new;
end $$;
create trigger trg_guard_rules before insert or update on public.rules for each row execute function public.guard_rules();

create or replace function public.guard_review() returns trigger language plpgsql security definer set search_path = public as $$
declare allowed text[];
begin
  if tg_table_name = 'tasks' then new.updated_at := now(); end if;
  if not public.can_write(new.org_id) then
    allowed := case tg_table_name when 'tasks' then array['status','revisado_por','revisado_em','updated_at','evidencias'] else array['status','revisado_por','revisado_em'] end;
    if (to_jsonb(new) - allowed) <> (to_jsonb(old) - allowed) then
      raise exception 'Revisores só podem registrar revisão';
    end if;
  end if;
  if (tg_table_name = 'tasks' and new.status = 'concluida' and old.status is distinct from 'concluida')
     or (tg_table_name = 'audit_items' and new.status is distinct from old.status and new.status <> 'pendente') then
    new.revisado_por := auth.uid();
    new.revisado_em := now();
  end if;
  return new;
end $$;
create trigger trg_guard_tasks before update on public.tasks for each row execute function public.guard_review();
create trigger trg_guard_items before update on public.audit_items for each row execute function public.guard_review();

create or replace function public.touch_updated() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;
create trigger trg_touch_companies before update on public.companies for each row execute function public.touch_updated();
create trigger trg_touch_obligations before update on public.obligations for each row execute function public.touch_updated();

create or replace function public.log_change() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    insert into public.change_log(org_id,table_name,record_id,action,changed_by,old_data) values (old.org_id, tg_table_name, old.id, tg_op, auth.uid(), to_jsonb(old));
    return old;
  elsif tg_op = 'INSERT' then
    insert into public.change_log(org_id,table_name,record_id,action,changed_by,new_data) values (new.org_id, tg_table_name, new.id, tg_op, auth.uid(), to_jsonb(new));
  else
    insert into public.change_log(org_id,table_name,record_id,action,changed_by,old_data,new_data) values (new.org_id, tg_table_name, new.id, tg_op, auth.uid(), to_jsonb(old), to_jsonb(new));
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['companies','contacts','obligations','rules','legislative_news','tasks','audit_checklists','audit_items','certidoes','documents'] loop
    execute format('create trigger trg_log_%s after insert or update or delete on public.%I for each row execute function public.log_change()', t, t);
  end loop;
end $$;

create or replace function public.seed_catalog(_org uuid) returns void language plpgsql security definer set search_path = public as $$
declare r record; oid uuid;
begin
  for r in select * from (values
    ('PGDAS-D','PGDAS-D — Apuração do Simples Nacional','federal','mensal','Declaração mensal de apuração dos tributos devidos no Simples Nacional.','Calcula o valor do DAS e registra a receita bruta do período.','Apurar receita bruta segregada por atividade/anexo e transmitir no Portal do Simples Nacional.','https://www8.receita.fazenda.gov.br/SimplesNacional/', array['SN'], array[]::text[]),
    ('DAS','DAS — Documento de Arrecadação do Simples Nacional','federal','mensal','Guia de recolhimento unificado do Simples Nacional e do MEI.','Quita os tributos apurados no regime simplificado.','Emitir a guia após a apuração e conferir o pagamento.','https://www8.receita.fazenda.gov.br/SimplesNacional/', array['SN','MEI'], array[]::text[]),
    ('DEFIS','DEFIS — Declaração de Informações Socioeconômicas e Fiscais','federal','anual','Declaração anual das empresas optantes pelo Simples Nacional.','Informa dados socioeconômicos e fiscais do ano-calendário.','Preencher no módulo DEFIS do PGDAS-D.','https://www8.receita.fazenda.gov.br/SimplesNacional/', array['SN'], array[]::text[]),
    ('DASN-SIMEI','DASN-SIMEI — Declaração Anual do MEI','federal','anual','Declaração anual de faturamento do Microempreendedor Individual.','Informa a receita bruta do ano e a existência de empregado.','Transmitir pelo Portal do Empreendedor.','https://www8.receita.fazenda.gov.br/SimplesNacional/', array['MEI'], array[]::text[]),
    ('DCTFWEB','DCTFWeb / MIT','federal','mensal','Declaração de débitos e créditos tributários federais (DCTFWeb) e Módulo de Inclusão de Tributos (MIT).','Constitui os débitos previdenciários e, via MIT, demais tributos federais.','Conferir eventos do eSocial/EFD-Reinf, encerrar e transmitir; tributos não previdenciários pelo MIT quando aplicável.','https://www.gov.br/receitafederal/', array[]::text[], array[]::text[]),
    ('ESOCIAL','eSocial','federal','mensal','Escrituração digital das obrigações fiscais, previdenciárias e trabalhistas.','Substitui diversas declarações trabalhistas e alimenta a DCTFWeb.','Enviar eventos de tabela, não periódicos e periódicos (folha) e fechar a competência.','https://www.gov.br/esocial/', array[]::text[], array['folha']),
    ('EFD-REINF','EFD-Reinf','federal','mensal','Escrituração de retenções e informações fiscais não ligadas à folha.','Informa retenções e receitas que alimentam a DCTFWeb.','Transmitir eventos conforme aplicabilidade e fechar o período.','https://sped.rfb.gov.br/', array[]::text[], array['retencao']),
    ('EFD-ICMS-IPI','EFD ICMS/IPI','estadual','mensal','Escrituração fiscal digital de ICMS e IPI.','Registra operações sujeitas ao ICMS/IPI perante o fisco estadual e a RFB.','Gerar o arquivo SPED, validar no PVA e transmitir.','https://sped.rfb.gov.br/', array['LP','LR'], array['icms']),
    ('EFD-CONTRIB','EFD Contribuições','federal','mensal','Escrituração de PIS/Pasep, Cofins e CPRB.','Apura as contribuições e créditos do período.','Gerar o arquivo SPED, validar no PVA e transmitir.','https://sped.rfb.gov.br/', array['LP','LR'], array[]::text[]),
    ('ECD','ECD — Escrituração Contábil Digital','federal','anual','Escrituração contábil (livros Diário e Razão) em meio digital.','Substitui livros contábeis em papel.','Gerar, assinar e transmitir pelo PVA do SPED.','https://sped.rfb.gov.br/', array['LP','LR'], array[]::text[]),
    ('ECF','ECF — Escrituração Contábil Fiscal','federal','anual','Escrituração da apuração do IRPJ e da CSLL.','Informa a base de cálculo do IRPJ/CSLL e operações relevantes.','Recuperar a ECD quando aplicável, preencher e transmitir pelo PVA.','https://sped.rfb.gov.br/', array['LP','LR'], array[]::text[]),
    ('MUN-ISS','Obrigações municipais (ISS / NFS-e)','municipal','mensal','Declarações e recolhimentos municipais, como ISS e escrituração de serviços.','Cumprir a legislação do município de cada empresa.','Consultar a legislação e o portal do município (ex.: Anápolis) e cadastrar a regra verificada.',null, array[]::text[], array['servicos']),
    ('EST-GO','Obrigações estaduais (Goiás)','estadual','mensal','Obrigações acessórias e recolhimentos perante a SEFAZ-GO.','Cumprir a legislação estadual de Goiás aplicável a contribuintes do ICMS.','Consultar a legislação da SEFAZ-GO e cadastrar a regra verificada.','https://www.economia.go.gov.br/', array[]::text[], array['icms'])
  ) as v(codigo,nome,esfera,periodicidade,o_que_e,por_que,como,fonte,regimes,fatos) loop
    oid := null;
    insert into public.obligations(org_id,codigo,nome,esfera,periodicidade,o_que_e,por_que,como_executar,ressalvas,fonte_oficial_url)
    values (_org, r.codigo, r.nome, r.esfera, r.periodicidade, r.o_que_e, r.por_que, r.como,
      'Conteúdo introdutório. Prazos, aplicabilidade, dispensas e exceções devem ser confirmados na fonte oficial vigente antes de verificar a regra.', r.fonte)
    on conflict (org_id,codigo) do nothing returning id into oid;
    if oid is not null then
      insert into public.rules(org_id,obligation_id,status,regimes,fatos_geradores,uf,fonte_oficial_url,notas)
      values (_org, oid, 'rascunho', r.regimes, r.fatos, case when r.codigo='EST-GO' then 'GO' end, r.fonte,
        'Rascunho inicial: prazo e aplicabilidade ainda não verificados.');
    end if;
  end loop;
end $$;
revoke execute on function public.seed_catalog(uuid) from anon, public, authenticated;

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare _org uuid;
begin
  insert into public.profiles(id,nome,email) values (new.id, coalesce(new.raw_user_meta_data->>'nome', new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)), new.email)
  on conflict (id) do nothing;
  insert into public.organizations(nome) values (coalesce(nullif(new.raw_user_meta_data->>'escritorio',''), 'Meu escritório')) returning id into _org;
  insert into public.memberships(org_id,user_id,role) values (_org,new.id,'admin');
  perform public.seed_catalog(_org);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create policy "membros leem docs" on storage.objects for select to authenticated
  using (bucket_id='documentos' and public.is_member(((storage.foldername(name))[1])::uuid));
create policy "editores enviam docs" on storage.objects for insert to authenticated
  with check (bucket_id='documentos' and public.can_write(((storage.foldername(name))[1])::uuid)
    and lower(coalesce(storage.extension(name),'')) not in ('pfx','p12','pem','key','cer','crt'));
create policy "admin remove docs" on storage.objects for delete to authenticated
  using (bucket_id='documentos' and public.has_org_role(((storage.foldername(name))[1])::uuid, array['admin']::public.org_role[]));