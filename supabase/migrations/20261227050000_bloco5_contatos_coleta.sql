-- Bloco 5 (27/12/2026) — contatos, coleta de documentos por link e log de
-- comunicação. PREPARADA, NÃO APLICADA nesta etapa.
--
-- O que ela faz:
--   1. contacts ganha papel no atendimento (principal, recebe_documentos,
--      recebe_cobranca, ativo, observacoes, updated_at), com no máximo um
--      contato principal por empresa.
--   2. document_requests / document_request_items: solicitação de documentos
--      com link público temporário. No banco fica SÓ o SHA-256 do token
--      (token_hash); o token puro aparece uma única vez, na criação ou
--      regeneração do link, e nunca é gravado.
--   3. communication_log: registro imutável de todo envio ao cliente
--      (WhatsApp/e-mail abrem fora do sistema; o log registra a preparação/
--      abertura no app, não confirma entrega).
--   4. documents ganha vínculo com a solicitação (request_id/request_item_id),
--      origem (interno/cliente_link) e metadados do arquivo recebido.
--   5. Fecha os grants de anon em contacts/documents (a RLS já barrava, mas
--      grant sem policy é superfície desnecessária).
--
-- Segurança: NÃO existe policy pública/anon nas tabelas novas. O cliente sem
-- login acessa somente pela edge function coleta-documentos (service_role),
-- que valida o token pelo hash, expiração, revogação e limite de uploads.
-- Membros leem; editores (private.can_write) escrevem; communication_log só
-- aceita select/insert de authenticated (sem update/delete: é trilha).
--
-- Ordem segura de aplicação (tudo com aprovação específica de Daniel):
--   1. Aplicar esta migration. É aditiva: colunas novas têm default, tabelas
--      novas nascem vazias e o front atual não as lê nem escreve; aplicar
--      antes da promoção do front do Bloco 5 não quebra nada. O único efeito
--      imediato é o revoke de anon em contacts/documents, que já estavam
--      barrados pela RLS para anon.
--   2. Publicar a edge function coleta-documentos com verify_jwt = false
--      (o cliente não tem login; quem autentica é o token do link). Sem a
--      migration aplicada antes, a função responde erro genérico.
--   3. Promover o front do Bloco 5 (contatos, criação da solicitação com
--      token de 32 bytes aleatórios guardando só o hash, página /coleta).
--   4. Conferir: anon sem select nas tabelas novas e em contacts/documents;
--      link de teste abre (info), envia arquivo, cai na fila de conferência;
--      link revogado/expirado responde 410; token errado responde 404.
-- Rollback: desligar a função e voltar o front; as tabelas podem ficar
-- (vazias ou com histórico) sem afetar o restante. Não dropar em produção
-- sem exportar communication_log/document_requests antes.

begin;

-- ---------------------------------------------------------------------------
-- 1. Contatos: papel no atendimento
-- ---------------------------------------------------------------------------
alter table public.contacts
  add column if not exists principal boolean not null default false,
  add column if not exists recebe_documentos boolean not null default true,
  add column if not exists recebe_cobranca boolean not null default false,
  add column if not exists ativo boolean not null default true,
  add column if not exists observacoes text,
  add column if not exists updated_at timestamptz not null default now();

comment on column public.contacts.principal is
  'Contato principal da empresa (no máximo um por empresa, índice único parcial).';
comment on column public.contacts.recebe_documentos is
  'Recebe solicitações/links de coleta de documentos.';
comment on column public.contacts.recebe_cobranca is
  'Recebe cobranças e avisos financeiros.';
comment on column public.contacts.ativo is
  'Contato ativo no atendimento; inativo não deve receber envios novos.';

-- Um principal por empresa. Trocar o principal é update em duas linhas na
-- mesma transação (desmarca o antigo, marca o novo) ou um update só com
-- CASE; o índice é imediato, não deferrable.
create unique index if not exists contacts_um_principal_por_empresa_idx
  on public.contacts (company_id)
  where principal;

create index if not exists contacts_org_company_idx
  on public.contacts (org_id, company_id);

-- ---------------------------------------------------------------------------
-- 2. Solicitações de documentos (coleta por link)
-- ---------------------------------------------------------------------------
create table if not exists public.document_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  titulo text not null check (length(trim(titulo)) > 0),
  instrucoes text,
  competencia date,
  prazo date,
  status text not null default 'pendente'
    check (status in ('pendente', 'parcial', 'recebida', 'cancelada')),
  -- SHA-256 hex minúsculo do token do link. Nunca gravar o token puro.
  -- Nulo = solicitação sem link ativo (ainda não gerado ou já invalidado).
  token_hash text unique
    check (token_hash is null or token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz,
  max_uploads int not null default 20 check (max_uploads between 1 and 100),
  uploads_count int not null default 0 check (uploads_count >= 0),
  reminder_count int not null default 0 check (reminder_count >= 0),
  last_sent_at timestamptz,
  revoked_at timestamptz,
  completed_at timestamptz,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.document_requests is
  'Solicitação de documentos ao cliente com link público temporário. Acesso do cliente só pela edge function coleta-documentos (service_role + token); sem policy anon.';
comment on column public.document_requests.token_hash is
  'SHA-256 (hex minúsculo) do token do link. O token puro nunca é gravado; regenerar o link substitui o hash e mata o link anterior.';
comment on column public.document_requests.expires_at is
  'Validade do link. Nulo = sem expiração (evitar: o front deve sempre definir prazo de validade).';
comment on column public.document_requests.revoked_at is
  'Revogação manual do link; preenchido, a edge function responde 410 mesmo dentro da validade.';

create index if not exists document_requests_org_status_idx
  on public.document_requests (org_id, status, created_at desc);
create index if not exists document_requests_company_idx
  on public.document_requests (company_id, created_at desc);
-- token_hash já tem índice pela constraint unique; a busca da edge function
-- é por igualdade no hash.

create table if not exists public.document_request_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  request_id uuid not null
    references public.document_requests(id) on delete cascade,
  rotulo text not null check (length(trim(rotulo)) > 0),
  tipo_esperado text,
  obrigatorio boolean not null default true,
  status text not null default 'pendente'
    check (status in ('pendente', 'recebido', 'dispensado')),
  document_id uuid references public.documents(id) on delete set null,
  received_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.document_request_items is
  'Itens pedidos numa solicitação de coleta. document_id aponta o último arquivo recebido para o item; todos os arquivos ficam em documents.request_item_id.';

create index if not exists document_request_items_request_idx
  on public.document_request_items (request_id, created_at);
create index if not exists document_request_items_org_request_idx
  on public.document_request_items (org_id, request_id);

-- ---------------------------------------------------------------------------
-- 3. Log de comunicação com o cliente (imutável)
-- ---------------------------------------------------------------------------
create table if not exists public.communication_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  company_id uuid references public.companies(id) on delete set null,
  contact_id uuid references public.contacts(id) on delete set null,
  canal text not null check (canal in ('whatsapp', 'email', 'link', 'manual')),
  destino text,
  assunto text,
  mensagem text,
  contexto text,
  referencia_id uuid,
  status text not null default 'aberto_no_app'
    check (status in ('preparado', 'aberto_no_app', 'registrado')),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

comment on table public.communication_log is
  'Trilha imutável de envios ao cliente. WhatsApp/e-mail abrem fora do sistema: status aberto_no_app registra preparação/abertura, não confirma entrega nem leitura.';
comment on column public.communication_log.referencia_id is
  'Id solto do registro relacionado (solicitação, proposta, tarefa etc.), sem FK de propósito: a trilha sobrevive à exclusão do registro.';

create index if not exists communication_log_org_created_idx
  on public.communication_log (org_id, created_at desc);
create index if not exists communication_log_company_created_idx
  on public.communication_log (company_id, created_at desc)
  where company_id is not null;
create index if not exists communication_log_contact_created_idx
  on public.communication_log (contact_id, created_at desc)
  where contact_id is not null;

-- ---------------------------------------------------------------------------
-- 4. Documents: vínculo com a coleta e metadados do arquivo
-- ---------------------------------------------------------------------------
alter table public.documents
  add column if not exists request_id uuid
    references public.document_requests(id) on delete set null,
  add column if not exists request_item_id uuid
    references public.document_request_items(id) on delete set null,
  add column if not exists origem text not null default 'interno'
    check (origem in ('interno', 'cliente_link')),
  add column if not exists nome_original text,
  add column if not exists tamanho_bytes bigint
    check (tamanho_bytes is null or tamanho_bytes >= 0),
  add column if not exists mime_type text;

comment on column public.documents.origem is
  'interno = arquivado pela equipe; cliente_link = enviado pelo cliente pelo link de coleta (entra sempre pendente de conferência).';

create index if not exists documents_request_idx
  on public.documents (request_id, created_at desc)
  where request_id is not null;
create index if not exists documents_request_item_idx
  on public.documents (request_item_id)
  where request_item_id is not null;

-- ---------------------------------------------------------------------------
-- 5. updated_at automático (contacts e document_requests)
-- ---------------------------------------------------------------------------
-- public.touch_updated() já existe e faz o mesmo; aqui fica a versão no
-- schema private, fora da API, para as tabelas novas não dependerem de
-- função pública. create or replace mantém a migration reexecutável.
create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.touch_updated_at() from public, anon;
grant execute on function private.touch_updated_at() to authenticated, service_role;

drop trigger if exists contacts_touch_updated_at on public.contacts;
create trigger contacts_touch_updated_at
  before update on public.contacts
  for each row execute function private.touch_updated_at();

drop trigger if exists document_requests_touch_updated_at on public.document_requests;
create trigger document_requests_touch_updated_at
  before update on public.document_requests
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 6. RLS e grants
-- ---------------------------------------------------------------------------
alter table public.document_requests enable row level security;
alter table public.document_request_items enable row level security;
alter table public.communication_log enable row level security;

-- Tabelas novas: nada para anon/public. authenticated com o mínimo da tela;
-- communication_log só select/insert (sem update/delete: trilha imutável).
revoke all on table public.document_requests from public, anon, authenticated;
revoke all on table public.document_request_items from public, anon, authenticated;
revoke all on table public.communication_log from public, anon, authenticated;
grant select, insert, update, delete on table public.document_requests to authenticated;
grant select, insert, update, delete on table public.document_request_items to authenticated;
grant select, insert on table public.communication_log to authenticated;
grant all on table public.document_requests to service_role;
grant all on table public.document_request_items to service_role;
grant all on table public.communication_log to service_role;

-- contacts/documents: fecha o grant de anon que existia (RLS já barrava) e
-- normaliza authenticated para o CRUD que as telas usam; quem pode o quê
-- continua decidido pelas policies atuais (membros leem, editores escrevem,
-- admin exclui documents).
revoke all on table public.contacts from public, anon, authenticated;
revoke all on table public.documents from public, anon, authenticated;
grant select, insert, update, delete on table public.contacts to authenticated;
grant select, insert, update, delete on table public.documents to authenticated;
grant all on table public.contacts to service_role;
grant all on table public.documents to service_role;

-- document_requests: membros leem; editores criam/editam/excluem, sempre com
-- empresa (e contato, se houver) da mesma organização — e o contato, da
-- mesma empresa. Sem policy anon: cliente entra só pela edge function.
drop policy if exists document_requests_member_read on public.document_requests;
create policy document_requests_member_read on public.document_requests
  for select to authenticated
  using (private.is_member(org_id));

drop policy if exists document_requests_editor_insert on public.document_requests;
create policy document_requests_editor_insert on public.document_requests
  for insert to authenticated
  with check (
    private.can_write(org_id)
    and exists (
      select 1 from public.companies c
      where c.id = company_id and c.org_id = document_requests.org_id
    )
    and (
      contact_id is null
      or exists (
        select 1 from public.contacts ct
        where ct.id = contact_id
          and ct.org_id = document_requests.org_id
          and ct.company_id = document_requests.company_id
      )
    )
  );

drop policy if exists document_requests_editor_update on public.document_requests;
create policy document_requests_editor_update on public.document_requests
  for update to authenticated
  using (private.can_write(org_id))
  with check (
    private.can_write(org_id)
    and exists (
      select 1 from public.companies c
      where c.id = company_id and c.org_id = document_requests.org_id
    )
    and (
      contact_id is null
      or exists (
        select 1 from public.contacts ct
        where ct.id = contact_id
          and ct.org_id = document_requests.org_id
          and ct.company_id = document_requests.company_id
      )
    )
  );

drop policy if exists document_requests_editor_delete on public.document_requests;
create policy document_requests_editor_delete on public.document_requests
  for delete to authenticated
  using (private.can_write(org_id));

-- document_request_items: mesmo desenho; item só existe dentro de solicitação
-- da mesma organização, e o documento vinculado também é da organização.
drop policy if exists document_request_items_member_read on public.document_request_items;
create policy document_request_items_member_read on public.document_request_items
  for select to authenticated
  using (private.is_member(org_id));

drop policy if exists document_request_items_editor_insert on public.document_request_items;
create policy document_request_items_editor_insert on public.document_request_items
  for insert to authenticated
  with check (
    private.can_write(org_id)
    and exists (
      select 1 from public.document_requests r
      where r.id = request_id and r.org_id = document_request_items.org_id
    )
    and (
      document_id is null
      or exists (
        select 1 from public.documents d
        where d.id = document_id and d.org_id = document_request_items.org_id
      )
    )
  );

drop policy if exists document_request_items_editor_update on public.document_request_items;
create policy document_request_items_editor_update on public.document_request_items
  for update to authenticated
  using (private.can_write(org_id))
  with check (
    private.can_write(org_id)
    and exists (
      select 1 from public.document_requests r
      where r.id = request_id and r.org_id = document_request_items.org_id
    )
    and (
      document_id is null
      or exists (
        select 1 from public.documents d
        where d.id = document_id and d.org_id = document_request_items.org_id
      )
    )
  );

drop policy if exists document_request_items_editor_delete on public.document_request_items;
create policy document_request_items_editor_delete on public.document_request_items
  for delete to authenticated
  using (private.can_write(org_id));

-- communication_log: membros leem a trilha; editores registram, com empresa/
-- contato da mesma organização (e contato da empresa, quando os dois vêm) e
-- autoria própria. Sem policy de update/delete de propósito.
drop policy if exists communication_log_member_read on public.communication_log;
create policy communication_log_member_read on public.communication_log
  for select to authenticated
  using (private.is_member(org_id));

drop policy if exists communication_log_editor_insert on public.communication_log;
create policy communication_log_editor_insert on public.communication_log
  for insert to authenticated
  with check (
    private.can_write(org_id)
    and created_by = (select auth.uid())
    and (
      company_id is null
      or exists (
        select 1 from public.companies c
        where c.id = company_id and c.org_id = communication_log.org_id
      )
    )
    and (
      contact_id is null
      or exists (
        select 1 from public.contacts ct
        where ct.id = contact_id
          and ct.org_id = communication_log.org_id
          and (communication_log.company_id is null
               or ct.company_id = communication_log.company_id)
      )
    )
  );

commit;
