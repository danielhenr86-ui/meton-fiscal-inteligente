-- Bloco 1 da auditoria de 27/12/2026 — estancar risco de dado e acesso.
-- NÃO aplicada automaticamente: revisar e aplicar no Supabase com aprovação de Daniel.
-- Conteúdo:
--   1. document_share_log: registro de todo link de documento compartilhado.
--   2. Storage 'documentos': anexo de chat 'selected' só para remetente/destinatários;
--      leitura só de arquivo vinculado a um registro conhecido (sem enumerar o bucket).
--   3. Propostas/itens: sem update/insert/delete direto pela API; escrita só pelo RPC
--      save_proposal_composition (security definer, com can_write) e pela edge function
--      validate-and-upload-proposal-pdf (service_role após checar can_write).
--   4. legislative_news: revisor não edita mais (update só de quem pode escrever).

-- ---------------------------------------------------------------------------
-- 1. Registro de compartilhamento de documentos
-- ---------------------------------------------------------------------------
create table if not exists public.document_share_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  storage_path text not null,
  titulo text,
  origem text,
  shared_by uuid not null default auth.uid(),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists document_share_log_org_created_idx
  on public.document_share_log(org_id, created_at desc);

alter table public.document_share_log enable row level security;
revoke all on table public.document_share_log from public, anon;
grant select, insert on table public.document_share_log to authenticated;
grant all on table public.document_share_log to service_role;

drop policy if exists document_share_log_member_read on public.document_share_log;
create policy document_share_log_member_read on public.document_share_log
  for select to authenticated using (private.is_member(org_id));

-- Só quem pode escrever compartilha, e o caminho precisa ser da própria organização.
drop policy if exists document_share_log_editor_insert on public.document_share_log;
create policy document_share_log_editor_insert on public.document_share_log
  for insert to authenticated
  with check (
    private.can_write(org_id)
    and shared_by = (select auth.uid())
    and split_part(storage_path, '/', 1) = org_id::text
  );

-- ---------------------------------------------------------------------------
-- 2. Storage: fechar por audiência
-- ---------------------------------------------------------------------------
-- Antes: a policy restritiva do chat só exigia existir uma mensagem com o arquivo,
-- sem olhar audiência/destinatários — qualquer membro enumerava e baixava anexo
-- 'selected' de terceiros. Agora a leitura exige ser remetente, destinatário ou
-- audiência 'all'. E, fora do chat, o arquivo precisa estar vinculado a um registro
-- (documents, certidoes ou task_files) da mesma organização: some a enumeração do
-- bucket inteiro pelo prefixo da org, sem quebrar download/abertura legítimos.
drop policy if exists chat_attachment_restriction on storage.objects;
create policy documentos_read_by_audience on storage.objects as restrictive
  for select to authenticated
  using (
    bucket_id <> 'documentos'
    or (
      split_part(name, '/', 2) = 'chat'
      and exists (
        select 1 from public.team_chat c
        where c.file_path = name
          and c.org_id::text = split_part(name, '/', 1)
          and (c.audience = 'all' or c.sender_id = (select auth.uid()) or (select auth.uid()) = any(c.recipients))
      )
    )
    or (
      split_part(name, '/', 2) <> 'chat'
      and (
        exists (select 1 from public.documents d
                where d.storage_path = name and d.org_id::text = split_part(name, '/', 1))
        or exists (select 1 from public.certidoes c
                where c.pdf_path = name and c.org_id::text = split_part(name, '/', 1))
        or exists (select 1 from public.task_files f
                where f.storage_path = name and f.org_id::text = split_part(name, '/', 1))
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 3. Propostas: escrita só pelo caminho auditável
-- ---------------------------------------------------------------------------
-- O RPC passa a security definer (ele já exige private.can_write e status
-- draft/review) e o papel authenticated perde insert/update/delete diretos em
-- proposals e proposal_items. Criação de proposta fica com a edge function
-- (service_role após checar can_write); composição, com este RPC.
-- ATENÇÃO à ordem de deploy: aplicar esta migration junto com a edge function
-- nova. A edge antiga cria proposta via userClient (RLS) e passaria a falhar.
create or replace function public.save_proposal_composition(
  _proposal_id uuid,
  _items jsonb,
  _urgency_applied boolean default false
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  target_org uuid; target_pricing_table uuid; fixed_urgency_fee numeric(14,2);
  applied_urgency_fee numeric(14,2); calculated_subtotal numeric(14,2):=0;
  item_count integer:=0; item_record jsonb; item_code text; item_competence text;
  item_label text; item_price numeric(14,2); result_snapshot jsonb;
begin
  if auth.uid() is null then raise exception 'Autenticação obrigatória'; end if;
  if _items is null or pg_catalog.jsonb_typeof(_items) is distinct from 'array' then
    raise exception 'A composição deve ser enviada como uma lista de itens';
  end if;
  if pg_catalog.jsonb_array_length(_items)<1 or pg_catalog.jsonb_array_length(_items)>300 then
    raise exception 'Informe de 1 a 300 itens para a composição';
  end if;
  select p.org_id,p.pricing_table_id,pt.urgency_fee into target_org,target_pricing_table,fixed_urgency_fee
  from public.proposals p join public.pricing_tables pt on pt.id=p.pricing_table_id and pt.org_id=p.org_id
  where p.id=_proposal_id and p.status in ('draft','review') for update of p;
  if not found then raise exception 'Proposta não encontrada ou não está em edição'; end if;
  if not private.can_write(target_org) then raise exception 'Seu perfil não pode editar propostas neste escritório'; end if;
  delete from public.proposal_items where proposal_id=_proposal_id and org_id=target_org;
  for item_record in select value from pg_catalog.jsonb_array_elements(_items) loop
    item_code:=item_record->>'declaration_code'; item_competence:=item_record->>'competence';
    if item_code is null or item_code !~ '^[a-z0-9_]+$' then raise exception 'Código de declaração inválido'; end if;
    if item_competence is null or item_competence !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
      raise exception 'Competência inválida: %',coalesce(item_competence,'vazia');
    end if;
    select pi.declaration_name,pi.price_per_competence into item_label,item_price
    from public.pricing_items pi where pi.org_id=target_org and pi.pricing_table_id=target_pricing_table and pi.declaration_code=item_code;
    if not found then raise exception 'Tipo de declaração % não existe na tabela vinculada',item_code; end if;
    insert into public.proposal_items(org_id,proposal_id,declaration_code,declaration_name,competence,unit_price,subtotal,official_penalty_amount,penalty_source)
    values(target_org,_proposal_id,item_code,item_label,item_competence,item_price,item_price,null,'not_identified');
    calculated_subtotal:=calculated_subtotal+item_price; item_count:=item_count+1;
  end loop;
  applied_urgency_fee:=case when coalesce(_urgency_applied,false) then fixed_urgency_fee else 0 end;
  result_snapshot:=pg_catalog.jsonb_build_object('subtotal',calculated_subtotal,'urgency_applied',coalesce(_urgency_applied,false),'urgency_fee',applied_urgency_fee,'honorarios_total',calculated_subtotal+applied_urgency_fee,'official_penalties_total',null,'item_count',item_count);
  update public.proposals set subtotal=calculated_subtotal,urgency_applied=coalesce(_urgency_applied,false),urgency_fee=applied_urgency_fee,official_penalties_total=null,
    calculation_snapshot=pg_catalog.jsonb_build_object('version','proposal-composition-v1','pricing_table_id',target_pricing_table,'items',_items,'result',result_snapshot,'notice','Valores sujeitos à conferência do contador responsável.')
  where id=_proposal_id and org_id=target_org;
  insert into public.proposal_calculation_logs(org_id,proposal_id,performed_by,calculation_version,input_snapshot,result_snapshot)
  values(target_org,_proposal_id,auth.uid(),'proposal-composition-v1',pg_catalog.jsonb_build_object('pricing_table_id',target_pricing_table,'items',_items,'urgency_applied',coalesce(_urgency_applied,false)),result_snapshot);
  return result_snapshot;
end;
$$;
revoke all on function public.save_proposal_composition(uuid,jsonb,boolean) from public,anon;
grant execute on function public.save_proposal_composition(uuid,jsonb,boolean) to authenticated;

drop policy if exists proposals_editor_insert on public.proposals;
drop policy if exists proposals_editor_update on public.proposals;
drop policy if exists proposal_items_editor_insert on public.proposal_items;
drop policy if exists proposal_items_editor_update on public.proposal_items;
drop policy if exists proposal_items_editor_delete on public.proposal_items;
revoke insert, update, delete on table public.proposals from authenticated;
revoke insert, update, delete on table public.proposal_items from authenticated;
-- Leitura de membro continua (proposals_member_read / proposal_items_member_read).

-- ---------------------------------------------------------------------------
-- 4. Legislação: revisor não edita
-- ---------------------------------------------------------------------------
-- A policy genérica "editores e revisores atualizam" valia para tasks, audit_items,
-- rules e legislative_news. Só legislative_news muda aqui: update passa a exigir
-- can_write (admin/analista), igual ao insert. Sync oficial roda via edge function
-- com service_role e não é afetado.
drop policy if exists "editores e revisores atualizam" on public.legislative_news;
create policy legislative_news_editor_update on public.legislative_news
  for update to authenticated
  using (private.can_write(org_id))
  with check (private.can_write(org_id));

-- ---------------------------------------------------------------------------
-- 5. Reforços da revisão do Bloco 1
-- ---------------------------------------------------------------------------
-- Índices para os EXISTS das policies de storage acima.
create index if not exists documents_storage_path_idx
  on public.documents (storage_path) where storage_path is not null;
create index if not exists certidoes_pdf_path_idx
  on public.certidoes (pdf_path) where pdf_path is not null;
create index if not exists team_chat_file_path_idx
  on public.team_chat (file_path) where file_path is not null;

-- proposal-pdfs: leitura só de arquivo referenciado e não expirado; upload e
-- delete diretos pelo front deixam de existir (quem grava é a edge function).
drop policy if exists "proposal pdf member read" on storage.objects;
create policy "proposal pdf member read referenced" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'proposal-pdfs'
    and array_length(storage.foldername(name), 1) = 2
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and (select private.is_member(((storage.foldername(name))[1])::uuid))
    and exists (
      select 1 from public.proposal_documents pd
      where pd.storage_path = name
        and pd.org_id = ((storage.foldername(name))[1])::uuid
        and pd.proposal_id = ((storage.foldername(name))[2])::uuid
        and pd.extraction_status <> 'expired'
    )
  );
drop policy if exists "proposal pdf editor upload" on storage.objects;
drop policy if exists "proposal pdf editor delete draft" on storage.objects;

-- Documento e log de cálculo de proposta também só pelos caminhos auditáveis
-- (edge function e RPC security definer); insert direto forjaria a trilha.
drop policy if exists proposal_documents_editor_insert on public.proposal_documents;
revoke insert on table public.proposal_documents from authenticated;
drop policy if exists proposal_calculation_logs_editor_insert on public.proposal_calculation_logs;
revoke insert on table public.proposal_calculation_logs from authenticated;

-- Legislação: sem update direto para ninguém (sync oficial é service_role;
-- cadastro manual é insert-only). Insert manual restrito ao formato do front,
-- para não forjar identidade de notícia/agenda oficial.
revoke update on table public.legislative_news from authenticated;
drop policy if exists legislative_news_editor_update on public.legislative_news;
drop policy if exists "editores inserem" on public.legislative_news;
create policy legislative_news_manual_insert on public.legislative_news
  for insert to authenticated
  with check (
    private.can_write(org_id)
    and source_id is null
    and fonte_nome = 'Cadastro manual'
    and tipo_registro = 'noticia'
    and data_vencimento is null
    and status = 'em_analise'
    and is_demo = false
  );

-- PRÉ-VOO antes de aplicar (repo não reproduz produção — Bloco 2):
-- conferir em produção os nomes reais em pg_policies (public e storage) e
-- storage.buckets, em especial o bucket 'avatars', que não existe no repo e
-- por isso NÃO é alterado aqui. Se algum nome divergir, ajustar esta migration.
