import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.js";

export * from "./generated/prisma/client.js";

let singletonClient: PrismaClient | undefined;
let singletonUrl: string | undefined;

export function createPrismaClient(connectionString: string): PrismaClient {
  const adapter = new PrismaPg({ connectionString });
  return new PrismaClient({ adapter });
}

export function getPrismaClient(connectionString = process.env.DATABASE_URL): PrismaClient {
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to initialize the database client.");
  }

  if (!singletonClient || singletonUrl !== connectionString) {
    singletonClient = createPrismaClient(connectionString);
    singletonUrl = connectionString;
  }

  return singletonClient;
}

export type DatabaseHealthResult =
  | { status: "connected" }
  | { status: "unconfigured" }
  | { status: "disconnected"; error: string };

export async function checkDatabaseHealth(
  connectionString = process.env.DATABASE_URL,
): Promise<DatabaseHealthResult> {
  if (!connectionString) {
    return { status: "unconfigured" };
  }

  try {
    const client = getPrismaClient(connectionString);
    await client.$queryRawUnsafe("SELECT 1");
    return { status: "connected" };
  } catch (error) {
    return {
      status: "disconnected",
      error: error instanceof Error ? error.message : "Database health query failed",
    };
  }
}

export async function disconnectPrisma(): Promise<void> {
  if (singletonClient) {
    await singletonClient.$disconnect();
    singletonClient = undefined;
    singletonUrl = undefined;
  }
}
