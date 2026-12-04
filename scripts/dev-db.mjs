// Local development PostgreSQL using the `embedded-postgres` package.
// This is a convenience for machines without Docker or a system Postgres.
// Production deployments should point DATABASE_URL at a managed PostgreSQL instance.
//
// Usage: npm run db:start   (keeps running until Ctrl+C)
import EmbeddedPostgres from "embedded-postgres";
import fs from "node:fs";
import path from "node:path";

const port = Number(process.env.DEV_PG_PORT ?? 5433);
const dbName = process.env.DEV_PG_DATABASE ?? "affiliate_dev";
const dataDir = path.resolve(process.cwd(), ".data", "pg");
const firstRun = !fs.existsSync(path.join(dataDir, "PG_VERSION"));

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: "postgres",
  password: "postgres",
  port,
  persistent: true,
  autoRehydrateSymlinks: true,
  onLog: () => {},
});

if (firstRun) {
  fs.mkdirSync(dataDir, { recursive: true });
  await pg.initialise();
}
await pg.start();

const client = pg.getPgClient();
await client.connect();
const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
await client.end();
if (exists.rowCount === 0) {
  await pg.createDatabase(dbName);
}

console.log(
  `Dev PostgreSQL running: postgresql://postgres:postgres@localhost:${port}/${dbName}`,
);

const shutdown = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
setInterval(() => {}, 1 << 30);
