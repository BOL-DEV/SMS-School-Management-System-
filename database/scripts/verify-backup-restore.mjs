import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const sourceUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
if (!sourceUrl) {
  console.error("TEST_DATABASE_URL or DATABASE_URL is required for DR restore verification.");
  process.exit(1);
}

const parsedSource = new URL(sourceUrl);
const sourceDbName = parsedSource.pathname.replace(/^\//, "");
const drillDbName = `${sourceDbName}_restore_drill`;

const adminUrl = new URL(sourceUrl);
adminUrl.pathname = "/postgres";

const drillUrl = new URL(sourceUrl);
drillUrl.pathname = `/${drillDbName}`;

const dumpFile = path.join(os.tmpdir(), `bolxolve_dr_drill_${Date.now()}.dump`);

function runBin(binName, args) {
  return execFileSync(binName, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

const startMs = Date.now();
try {
  // 1. Cleanly recreate disposable restore target database
  runBin("psql", [
    adminUrl.toString(),
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    `DROP DATABASE IF EXISTS "${drillDbName}";`,
  ]);
  runBin("psql", [
    adminUrl.toString(),
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    `CREATE DATABASE "${drillDbName}";`,
  ]);

  // 2. Capture custom-format compressed backup
  runBin("pg_dump", ["-Fc", "--no-owner", "--no-privileges", "-f", dumpFile, sourceUrl]);
  const dumpSize = fs.statSync(dumpFile).size;
  assert.ok(dumpSize > 1024, "Expected pg_dump output to exceed 1KB");

  // 3. Restore into fresh empty database
  runBin("pg_restore", ["--no-owner", "--no-privileges", "-d", drillUrl.toString(), dumpFile]);

  // 4. Compare catalog invariants between source and restored DB
  const queryCatalog = (dbUrl) =>
    runBin("psql", [
      dbUrl,
      "-t",
      "-A",
      "-c",
      `SELECT
        (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'),
        (SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL),
        (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal),
        (SELECT count(*) FROM permission);`,
    ]).trim();

  const sourceStats = queryCatalog(sourceUrl);
  const drillStats = queryCatalog(drillUrl.toString());
  assert.equal(
    drillStats,
    sourceStats,
    `Restored database catalog stats (${drillStats}) differed from source (${sourceStats})`,
  );

  const [tables, migrations, triggers, permissions] = drillStats.split("|");
  const durationMs = Date.now() - startMs;
  process.stdout.write(
    `DR backup & restore drill PASSED in ${durationMs}ms (dump: ${dumpSize} bytes; tables=${tables}; migrations=${migrations}; triggers=${triggers}; permissions=${permissions}).\n`,
  );
} finally {
  if (fs.existsSync(dumpFile)) {
    fs.unlinkSync(dumpFile);
  }
  try {
    runBin("psql", [
      adminUrl.toString(),
      "-c",
      `DROP DATABASE IF EXISTS "${drillDbName}";`,
    ]);
  } catch {
    // ignore cleanup failure if db never created
  }
}
