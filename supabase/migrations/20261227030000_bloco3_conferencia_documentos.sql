-- Bloco 3 (27/12/2026) — PREPARADA, NÃO APLICADA nesta etapa.
-- Aplicar somente com aprovação específica de Daniel, na ordem segura.
--
-- Contexto: a Central de Documentos passou a aceitar os formatos prometidos
-- (PDF, CSV, XLSX, OFX, JPG, PNG, TXT, DOCX) com fila de conferência em vez
-- de bloqueio. Como public.documents não tinha coluna de status, o front do
-- Bloco 3 registra a pendência com marcador em observacoes
-- ([CONFERÊNCIA PENDENTE] / [CONFERIDO]). Esta migration cria as colunas
-- próprias para uma etapa futura trocar o marcador por status auditável
-- (quem conferiu e quando) e libera TXT/OFX na allowlist do bucket
-- documentos — hoje o front sobe esses dois como text/csv como contorno,
-- preservando a extensão no caminho.
--
-- Segurança da aplicação: colunas novas são anuláveis/com default e o front
-- atual não as lê nem escreve; aplicar antes ou depois da promoção do front
-- do Bloco 3 não quebra nada. O backfill abaixo só traduz os marcadores já
-- gravados em observacoes, sem apagar o texto original.

begin;

alter table public.documents
  add column if not exists conferencia_status text
    check (conferencia_status in ('pendente', 'conferido')),
  add column if not exists conferencia_motivos text,
  add column if not exists conferido_por uuid references auth.users(id) on delete set null,
  add column if not exists conferido_em timestamptz;

comment on column public.documents.conferencia_status is
  'Fila de conferência do Bloco 3: pendente = aguardando conferência manual; conferido = conferência registrada. Nulo = documento anterior à fila ou sem pendência.';
comment on column public.documents.conferencia_motivos is
  'Motivos da pendência de conferência (formato sem leitura automática, PDF sem texto, CNPJ ausente/divergente etc.).';

-- Backfill a partir dos marcadores do front do Bloco 3.
update public.documents
set conferencia_status = 'pendente',
    conferencia_motivos = nullif(trim(split_part(
      substring(observacoes from '\[CONFERÊNCIA PENDENTE\] ([^\n]*)'), ' | ', 1)), '')
where conferencia_status is null
  and observacoes like '[CONFERÊNCIA PENDENTE]%';

update public.documents
set conferencia_status = 'conferido'
where conferencia_status is null
  and observacoes like '[CONFERIDO]%';

create index if not exists documents_conferencia_pendente_idx
  on public.documents (org_id, created_at desc)
  where conferencia_status = 'pendente';

-- Allowlist do bucket documentos: acrescenta TXT e OFX aos tipos já
-- permitidos (baseline 20261209033053). Sem remover nenhum tipo existente.
update storage.buckets
set allowed_mime_types = (
  select array_agg(distinct mime)
  from unnest(coalesce(allowed_mime_types, array[]::text[])
              || array['text/plain', 'application/x-ofx']::text[]) as mime
)
where id = 'documentos';

commit;
