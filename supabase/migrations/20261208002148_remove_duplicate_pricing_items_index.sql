-- pricing_items_table_code_key is already backed by the UNIQUE constraint.
-- Remove the redundant duplicate index created during the previous activation migration.
drop index if exists public.pricing_items_table_code_uidx;
