# Stage 8 — Database architecture guideline

Stage 8 is complete as a planning phase. Treat `schema.prisma`, the SQL migration drafts, seed file and tests as reference materials that explain the intended database architecture.

They are not a demand to provision a database now. When engineering begins, the team should:

1. Revisit this model against the final approved product requirements.
2. Select then-current stable, mutually compatible runtime, database, ORM and driver versions.
3. Install dependencies in the actual project repository and commit the lockfile.
4. Run Prisma validation and client generation.
5. Review and adapt each migration, then apply it to a disposable development database.
6. Run tenant-integrity, workflow, concurrency, security and backup/restore tests.
7. Resolve any schema issues before using real school data or deploying to production.

Do not claim the reference artifacts are production-ready merely because they are included in this archive.

Stage 9 UI/UX Orchestration remains paused until the product owner completes the separate discussion.
