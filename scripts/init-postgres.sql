-- Executed on an empty volume while the bootstrap server accepts only local connections.
-- Give the password to the application role and keep cluster administration local.
\getenv app_password POSTGRES_PASSWORD
BEGIN;
CREATE ROLE basecamp LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'app_password';
ALTER DATABASE basecamp OWNER TO basecamp;
ALTER ROLE postgres PASSWORD NULL;
COMMIT;
