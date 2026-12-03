ALTER TABLE public.legislative_news
  ADD COLUMN IF NOT EXISTS source_id text,
  ADD COLUMN IF NOT EXISTS importancia text NOT NULL DEFAULT 'media'
    CHECK (importancia IN ('baixa','media','alta','critica')),
  ADD COLUMN IF NOT EXISTS fonte_nome text NOT NULL DEFAULT 'Cadastro manual';
CREATE UNIQUE INDEX IF NOT EXISTS legislative_news_org_source_id_uidx
  ON public.legislative_news(org_id, source_id) WHERE source_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS legislative_news_org_date_idx
  ON public.legislative_news(org_id, data_publicacao DESC);
