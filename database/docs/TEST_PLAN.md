# Stage 8 Database Test Plan

## Static artifact verification

Run `npm run verify:static` to confirm:

- Prisma model count matches the SQL table count (53).
- Every Prisma model has an ID primary key and maps to an existing SQL table.
- Prisma and SQL enum counts match (41).
- Custom composite foreign keys reference known tables and columns.
- Required tenant and workflow triggers exist.

This test is static and does not parse SQL with PostgreSQL. It is not a substitute for `prisma validate` or applying the migrations to PostgreSQL.

## Prisma validation and client generation

```bash
npm run db:format
npm run db:validate
npm run db:generate
```

Any formatter change to `schema.prisma` must be reviewed before it is committed. `db:generate` must be run after each schema change.

## Integration tests

The test runner uses a separate disposable PostgreSQL database from `TEST_DATABASE_URL` and creates fixtures in transactions that are rolled back.

Coverage includes:

- Core table and workflow trigger inventory.
- Invalid user-account scope rejected by CHECK constraint.
- Cross-scope Role assignment rejected by trigger.
- Cross-branch StudentEnrollment rejected by composite foreign key.
- Second active AcademicSession rejected by partial unique index.

## Manual release validation

The release owner should also verify:

- Every migration applies to a clean PostgreSQL 18.7 database.
- Migration re-run/status works as expected.
- Backup and restore complete successfully.
- A result-entry test covers both CLASS_TEACHER and SUBJECT_TEACHER modes.
- Subject Teacher submission cannot skip Class Teacher review.
- A submitter cannot self-review.
- A student result cannot reference a placement in the wrong class, arm or academic session.
- A student promotion only works during a configured promotion term and only by the assigned Class Teacher.
- Published result snapshots and audit rows cannot be updated or deleted by the application database role.
- Cross-branch IDs cannot be used to retrieve or modify another branch's data through service APIs.
