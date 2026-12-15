-- Execute after migrations. See tenant-integrity.test.mjs and workflow-billing-integrity.test.mjs for isolated fixtures.
SELECT current_database(), version();
SELECT COUNT(*) AS core_tables FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations';
SELECT COUNT(*) AS workflow_triggers FROM information_schema.triggers WHERE trigger_schema = current_schema() AND trigger_name LIKE 'trg_%';
SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'assessment_entry_status' ORDER BY e.enumsortorder;
