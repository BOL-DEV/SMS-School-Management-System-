import "dotenv/config";
import { disconnectPrisma } from "@bolxolve/database";
import { createApp } from "./create-app.js";

const port = Number(process.env.API_PORT ?? process.env.PORT ?? 4000);
const host = process.env.API_HOST ?? "127.0.0.1";

const app = createApp();
const server = app.listen(port, host, () => {
  process.stdout.write(`BOLXOLVE API listening on http://${host}:${port}/api/v1/health\n`);
});

async function shutdown(signal: string): Promise<void> {
  process.stdout.write(`Received ${signal}; shutting down BOLXOLVE API cleanly...\n`);
  server.close(async () => {
    await disconnectPrisma();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
