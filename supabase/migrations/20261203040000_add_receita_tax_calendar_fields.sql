ALTER TABLE public.legislative_news
 ADD COLUMN IF NOT EXISTS tipo_registro text NOT NULL DEFAULT 'noticia',
 ADD COLUMN IF NOT EXISTS data_vencimento date,
 ADD COLUMN IF NOT EXISTS competencia text,
 ADD COLUMN IF NOT EXISTS grupo_obrigado text,
 ADD COLUMN IF NOT EXISTS documento_arrecadacao text,
 ADD COLUMN IF NOT EXISTS codigo_receita text;
CREATE INDEX IF NOT EXISTS legislative_news_org_calendar_idx
 ON public.legislative_news(org_id, tipo_registro, data_vencimento);
