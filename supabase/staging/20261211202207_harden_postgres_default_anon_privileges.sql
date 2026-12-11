-- STAGING ONLY: remove anonymous defaults from future public-schema objects.
revoke all privileges on all sequences in schema public from anon;
alter default privileges in schema public revoke all privileges on tables from anon;
alter default privileges in schema public revoke all privileges on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon;
