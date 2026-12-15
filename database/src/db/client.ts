import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is required to initialize the database client.");
}

const adapter = new PrismaPg({ connectionString });

/**
 * A single Prisma client instance per Node.js process.
 * In serverless environments, keep this module scoped outside request handlers.
 */
export const prisma = new PrismaClient({ adapter });
