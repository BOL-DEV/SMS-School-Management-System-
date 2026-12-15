# BOLXOLVE School Management Platform — Stage 8 Database Foundation

This package is the Stage 8 implementation baseline for the multi-tenant School Management Platform. It includes the Prisma data model, PostgreSQL migrations, a permission seed, static checks and database integration tests.

> **Purpose and status:** This is a **reference implementation guideline** for the future engineering phase. Stage 8 is complete as a planning/database-architecture blueprint. The included static structure check passed: 53 models/tables, 41 enums, 149 named Prisma relation pairs, 54 custom composite foreign keys and 13 workflow triggers. The Prisma CLI and PostgreSQL migrations have not been executed here, and they do not need to be executed to close the planning stage. Run the deferred validation steps when the application is actually being implemented; do not treat this draft schema as already deployed or production-validated.

## 1. Technology baseline

Pinned stable versions for this Stage 8 package:

| Component | Version |
|---|---:|
| Node.js | 26.14.0 LTS |
| PostgreSQL | 18.7 |
| Prisma CLI / ORM | 7.10.1 |
| `@prisma/client` | 7.10.1 |
| `@prisma/adapter-pg` | 7.10.1 |
| `pg` | 8.23.1 |
| TypeScript | 7.0.2 |
| `tsx` | 4.23.15 |
| `dotenv` | 18.0.10 |
| `@types/node` | 26.6.11 |
| `@types/pg` | 8.23.1 |

These are pinned versions, not a promise that the ecosystem will never disclose a vulnerability. Re-check official release notes, npm advisories and the Node/PostgreSQL security notices before every deployment. Do not move to a beta, alpha or release candidate in production merely because its version number is higher.

## 2. Package structure

```text
.
├── prisma/
│   ├── schema.prisma
│   ├── seed/permissions.ts
│   └── migrations/
│       ├── migration_lock.toml
│       ├── 0001_init/migration.sql
│       ├── 0002_integrity/migration.sql
│       └── 0003_workflow_guards/migration.sql
├── src/db/client.ts
├── tests/
│   ├── smoke.sql
│   └── tenant-integrity.test.mjs
├── scripts/verify-stage8.mjs
├── docs/
├── prisma.config.ts
├── docker-compose.yml
├── package.json
└── .env.example
```

## 3. Local setup (for the future implementation phase)

The commands in this section are a future developer guide, not tasks that must be completed during product planning. Select the latest stable and mutually compatible versions at implementation time, then update these example pins if needed.

### Prerequisites

- Node.js 26.14.0 (use `.nvmrc`).
- npm compatible with Node 26.
- Docker Engine / Docker Desktop with Compose.
- Git.

### Install and start PostgreSQL

```bash
nvm install
nvm use
cp .env.example .env
npm install
docker compose up -d db
```

The Compose service exposes PostgreSQL on `localhost:54329`. For PostgreSQL 18+, the official image stores its data under `/var/lib/postgresql` (the volume mount in this Compose file follows that version-specific path). Its credentials are local-development-only and must never be reused in a hosted environment. See the [official PostgreSQL Docker image documentation](https://hub.docker.com/_/postgres/) for the PGDATA/volume-path change.

Create the isolated shadow and test databases once:

```bash
docker exec -it bolxolve-school-db-local psql -U school_app_dev -d postgres -c "CREATE DATABASE school_management_shadow;"
docker exec -it bolxolve-school-db-local psql -U school_app_dev -d postgres -c "CREATE DATABASE school_management_test;"
```

The three connection strings in `.env` must point to the correct databases. `TEST_DATABASE_URL` must never point to production or to a database containing real school data.

### Validate, generate and migrate

```bash
npm run verify:static
npm run security:audit
npm run db:format
npm run db:validate
npm run db:generate
npm run db:migrate:status
npm run db:migrate:dev
npm run db:seed
```

For a clean environment or deployment pipeline, use `npm run db:migrate:deploy` to apply the committed migrations. The development `migrate dev` command requires the shadow database and is intended for creating/reviewing new migrations.

### Run database tests

```bash
npm run test:db
```

The tests run inside transactions and roll back their fixtures. They verify the tenant-scope check, role-scope trigger, cross-branch enrollment rejection, single-active-session uniqueness and migration inventory. The tests are skipped when `TEST_DATABASE_URL` is unset.

## 4. Migration rules

1. The committed SQL migration files are the source of truth for database changes.
2. Never use `prisma db push` for a shared, staging or production database.
3. Do not edit a migration that has already been applied in a shared environment. Add a new numbered migration instead.
4. Review generated SQL before applying it. In particular, review data backfills, constraints, partial indexes, triggers and destructive operations.
5. Run migrations against a disposable empty database and run the integration tests before merging.
6. Use a direct, non-pooled connection for Prisma Migrate. The application runtime may use a pooler if the selected provider supports it.
7. Apply schema and custom SQL changes atomically using the normal migration deployment procedure.

## 5. Tenant security model

The MVP uses one shared PostgreSQL database. Every branch-owned record carries `branch_id`, and organization-owned data carries `organization_id`. Composite foreign keys prevent a child record from connecting a branch-A row to a branch-B parent. The service layer must still obtain tenant scope from the authenticated account, not from client-supplied tenant IDs.

A safe request sequence is:

1. Authenticate the account.
2. Resolve its scope (platform, organization or branch).
3. Verify the required permission.
4. Resolve the active organization/branch context from the authenticated session and membership/account scope.
5. Include the authorized tenant scope in every read and write query.
6. Use a transaction for multi-row operations such as assignment approval, result submission, result publication and student promotion.

Do not treat an unguessable UUID as authorization. Do not trust a branch ID supplied by a browser without server-side membership and permission checks.

## 6. Security and operations before production

- Replace all local credentials and create least-privilege database roles.
- Separate application runtime, migration and read-only/reporting credentials.
- Use TLS for database connections outside a trusted private network.
- Keep secrets in the deployment platform's secret manager, never in Git.
- Enable encrypted automated backups and point-in-time recovery; test restores.
- Restrict network access to the database and rotate credentials on a documented schedule.
- Run `npm run security:audit` and an approved software-composition/security scan against the generated lockfile in CI. Scan the PostgreSQL image and pin its digest for production deployments; the version tag alone does not freeze the underlying OS layers.
- Commit `package-lock.json` after the first successful dependency installation, then use `npm ci` in CI and release builds.
- Review Node.js, PostgreSQL, Prisma and transitive dependency security advisories regularly.
- Never expose raw database errors, password hashes, refresh-token hashes or webhook secrets to clients or logs.

## 7. Stage 8 completion and implementation-time validation

Stage 8 is complete as a planning blueprint. The commands below are a checklist for the later engineering phase, not a requirement to run now. At implementation time, re-check and select the latest stable, mutually compatible versions rather than blindly relying on old pins. Before production use, the team should:

- `npm install` completes and a lockfile is committed.
- `npm run db:format` completes without changing unintended model definitions.
- `npm run db:validate` passes.
- `npm run db:generate` completes.
- All three migrations apply to an empty PostgreSQL 18.7 database.
- `npm run test:db` passes against a separate disposable test database.
- The PostgreSQL catalog confirms expected tables, foreign keys, checks, indexes and triggers.
- A restore test confirms backups are usable.
- The product owner signs off the outstanding business/schema decisions in `docs/DECISIONS.md`.

Stage 9 UI/UX Orchestration is deliberately outside this package and remains on hold for the separate discussion requested by the product owner. The reference schema and migrations may be revised during implementation; their presence does not mean a database has been deployed or production-validated.
