-- Run as PostgreSQL administrator against the existing leadpulse_uk database.
-- Supply listmonk_db_password as a psql variable; never commit the secret.
\set ON_ERROR_STOP on
SELECT format('CREATE ROLE listmonk_app LOGIN PASSWORD %L', :'listmonk_db_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'listmonk_app')\gexec
SELECT format('ALTER ROLE listmonk_app WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION', :'listmonk_db_password')\gexec
CREATE SCHEMA IF NOT EXISTS listmonk AUTHORIZATION listmonk_app;
ALTER SCHEMA listmonk OWNER TO listmonk_app;
GRANT CONNECT ON DATABASE leadpulse_uk TO listmonk_app;
GRANT USAGE, CREATE ON SCHEMA listmonk TO listmonk_app;
GRANT USAGE ON SCHEMA public TO listmonk_app;
ALTER ROLE listmonk_app IN DATABASE leadpulse_uk SET search_path = listmonk;
