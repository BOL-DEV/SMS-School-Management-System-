import fs from "node:fs/promises";
import path from "node:path";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

let cachedR2Client: S3Client | null = null;

function getR2Config(): {
  bucket: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
} | null {
  const bucket = process.env.R2_BUCKET?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const explicitEndpoint = process.env.R2_ENDPOINT?.trim();
  const endpoint =
    explicitEndpoint || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : "");

  if (!bucket || !accessKeyId || !secretAccessKey || !endpoint) {
    return null;
  }

  return { bucket, endpoint, accessKeyId, secretAccessKey };
}

function getR2Client(cfg: NonNullable<ReturnType<typeof getR2Config>>): S3Client {
  if (!cachedR2Client) {
    cachedR2Client = new S3Client({
      region: "auto",
      endpoint: cfg.endpoint,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
    });
  }
  return cachedR2Client;
}

function getStorageRoot(): string {
  return process.env.REPORT_STORAGE_DIR ?? path.resolve(process.cwd(), ".storage");
}

export function normalizeSafeStorageKey(storageKey: string): string {
  const normalized = storageKey.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized || normalized.includes("\0")) {
    throw new Error("Invalid storage key");
  }
  if (normalized.split("/").includes("..")) {
    throw new Error("Invalid storage key: resolves outside storage root");
  }
  return normalized;
}

function resolveContainedLocalPath(storageKey: string): {
  normalizedKey: string;
  fullPath: string;
} {
  const normalizedKey = normalizeSafeStorageKey(storageKey);
  const rootDir = path.resolve(getStorageRoot());
  const fullPath = path.resolve(rootDir, normalizedKey);
  if (!fullPath.startsWith(`${rootDir}${path.sep}`)) {
    throw new Error("Invalid storage path outside storage root");
  }
  return { normalizedKey, fullPath };
}

/**
 * Persists binary bytes to Cloudflare R2 when R2_* env vars are configured,
 * otherwise writes to contained local disk storage (`REPORT_STORAGE_DIR` / `.storage`).
 */
export async function storeStorageObject(
  storageKey: string,
  buffer: Buffer,
  contentType: string,
): Promise<{ storageKey: string; sizeBytes: number }> {
  const r2 = getR2Config();
  if (r2) {
    const normalizedKey = normalizeSafeStorageKey(storageKey);
    const client = getR2Client(r2);
    await client.send(
      new PutObjectCommand({
        Bucket: r2.bucket,
        Key: normalizedKey,
        Body: buffer,
        ContentType: contentType,
      }),
    );
    return { storageKey: normalizedKey, sizeBytes: buffer.byteLength };
  }

  const { normalizedKey, fullPath } = resolveContainedLocalPath(storageKey);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, buffer);
  return { storageKey: normalizedKey, sizeBytes: buffer.byteLength };
}

/**
 * Reads binary bytes from Cloudflare R2 when R2_* env vars are configured,
 * otherwise reads from contained local disk storage.
 */
export async function readStorageObject(storageKey: string): Promise<Buffer> {
  const r2 = getR2Config();
  if (r2) {
    const normalizedKey = normalizeSafeStorageKey(storageKey);
    const client = getR2Client(r2);
    const res = await client.send(
      new GetObjectCommand({
        Bucket: r2.bucket,
        Key: normalizedKey,
      }),
    );
    if (!res.Body) {
      throw new Error(`Empty object body in R2 for key: ${normalizedKey}`);
    }
    const bytes = await res.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  const { fullPath } = resolveContainedLocalPath(storageKey);
  return fs.readFile(fullPath);
}
