-- Slice 9: Least-Privilege PostgreSQL Role Provisioning
-- Run as a privileged DB administrator once per PostgreSQL cluster/database.
-- Keeps production runtime credentials strictly restricted from DDL, TRUNCATE, and SUPERUSER operations.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bolxolve_migrator') THEN
    CREATE ROLE bolxolve_migrator NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bolxolve_app_runtime') THEN
    CREATE ROLE bolxolve_app_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bolxolve_readonly_reporting') THEN
    CREATE ROLE bolxolve_readonly_reporting NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

-- 1. Migrator role (CI/CD schema deployments only)
GRANT USAGE, CREATE ON SCHEMA public TO bolxolve_migrator;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO bolxolve_migrator;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO bolxolve_migrator;
GRANT ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public TO bolxolve_migrator;

-- 2. Application runtime role (DML only; zero DDL / DROP / TRUNCATE / CREATE)
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO bolxolve_app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO bolxolve_app_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO bolxolve_app_runtime;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO bolxolve_app_runtime;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO bolxolve_app_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO bolxolve_app_runtime;

-- 3. Read-only reporting / analytics role
GRANT USAGE ON SCHEMA public TO bolxolve_readonly_reporting;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO bolxolve_readonly_reporting;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO bolxolve_readonly_reporting;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT ON TABLES TO bolxolve_readonly_reporting;
