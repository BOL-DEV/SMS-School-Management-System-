import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const FALLBACK_SIGNING_KEY = randomBytes(32).toString("hex");

function getSigningSecret(): string {
  const configured =
    process.env.REPORT_SIGNING_SECRET?.trim() || process.env.SESSION_SECRET?.trim();
  if (configured) {
    return configured;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "REPORT_SIGNING_SECRET or SESSION_SECRET must be set in production environments",
    );
  }
  return FALLBACK_SIGNING_KEY;
}

function getStorageRoot(): string {
  return process.env.REPORT_STORAGE_DIR ?? path.resolve(process.cwd(), ".storage");
}

function resolveContainedStoragePath(storageKey: string): {
  normalizedKey: string;
  fullPath: string;
} {
  const normalizedKey = storageKey.replace(/^\/+/, "");
  if (!normalizedKey || normalizedKey.includes("\0")) {
    throw new Error("Invalid report storage key");
  }
  const rootDir = path.resolve(getStorageRoot());
  const fullPath = path.resolve(rootDir, normalizedKey);
  if (!fullPath.startsWith(`${rootDir}${path.sep}`)) {
    throw new Error("Invalid report storage path outside storage root");
  }
  return { normalizedKey, fullPath };
}

function escapePdfText(input: string): string {
  return input
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/[^\x20-\x7E]/g, "?");
}

/**
 * Generates a valid, deterministic single-page PDF-1.4 document from a frozen report snapshot.
 * Explicitly excludes class rank / position per Working Spec v2.4 / SO-04.
 */
export function buildReportCardPdfBuffer(lines: string[]): Buffer {
  const safeLines = lines.slice(0, 48).map((line) => escapePdfText(line.slice(0, 95)));
  const contentOps: string[] = ["BT", "/F1 11 Tf", "50 760 Td", "14 TL"];
  for (let i = 0; i < safeLines.length; i += 1) {
    if (i === 0) {
      contentOps.push(`(${safeLines[i]}) Tj`);
    } else {
      contentOps.push(`T* (${safeLines[i]}) Tj`);
    }
  }
  contentOps.push("ET");
  const stream = contentOps.join("\n");

  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream, "utf8")} >>\nstream\n${stream}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "utf8");
}

export async function storeReportPdfArtifact(
  storageKey: string,
  buffer: Buffer,
): Promise<{ storageKey: string; sizeBytes: number }> {
  const { normalizedKey, fullPath } = resolveContainedStoragePath(storageKey);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, buffer);
  return { storageKey: normalizedKey, sizeBytes: buffer.byteLength };
}

export async function readReportPdfArtifact(storageKey: string): Promise<Buffer> {
  const { fullPath } = resolveContainedStoragePath(storageKey);
  return fs.readFile(fullPath);
}

export const MAX_SIGNED_DOWNLOAD_TTL_SECONDS = 300;

export function createSignedReportDownloadPath(
  cardId: string,
  expiresInSeconds = MAX_SIGNED_DOWNLOAD_TTL_SECONDS,
): { downloadPath: string; expiresAt: number } {
  const safeTtl = Math.min(Math.max(1, Math.floor(expiresInSeconds)), MAX_SIGNED_DOWNLOAD_TTL_SECONDS);
  const expiresAt = Math.floor(Date.now() / 1000) + safeTtl;
  const sig = createHmac("sha256", getSigningSecret())
    .update(`${cardId}:${expiresAt}`)
    .digest("hex");

  return {
    downloadPath: `/api/v1/reports/download/${cardId}?expires=${expiresAt}&signature=${sig}`,
    expiresAt,
  };
}

export function verifySignedReportDownload(
  cardId: string,
  expiresStr: string | undefined,
  signature: string | undefined,
): boolean {
  if (!expiresStr || !signature || !/^\d+$/.test(expiresStr)) {
    return false;
  }
  const nowSeconds = Math.floor(Date.now() / 1000);
  const expiresAt = Number(expiresStr);
  if (expiresAt < nowSeconds || expiresAt - nowSeconds > MAX_SIGNED_DOWNLOAD_TTL_SECONDS + 5) {
    return false;
  }
  const expected = createHmac("sha256", getSigningSecret())
    .update(`${cardId}:${expiresAt}`)
    .digest("hex");

  const a = Buffer.from(signature, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}
