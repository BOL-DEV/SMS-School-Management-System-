import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { ERROR_CODES, type UploadImageAssetDto } from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";

const MAX_IMAGE_BYTES = 1_500_000;
const ALLOWED_CATEGORIES = new Set(["avatars", "logos", "signatures"]);
const SAFE_FILENAME_PATTERN = /^[a-zA-Z0-9._-]+\.(?:png|jpg|jpeg|webp)$/;

function getMediaRoot(): string {
  const base = process.env.REPORT_STORAGE_DIR ?? path.resolve(process.cwd(), ".storage");
  return path.join(base, "school-platform", "media");
}

function extensionForMime(mimeType: UploadImageAssetDto["mimeType"]): string {
  switch (mimeType) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
  }
}

export function mimeTypeForFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

function verifyMagicBytes(mimeType: UploadImageAssetDto["mimeType"], buffer: Buffer): boolean {
  if (buffer.length < 12) return false;
  if (mimeType === "image/png") {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === "image/jpeg") {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === "image/webp") {
    return (
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

export async function storeMediaImage(
  category: "avatars" | "logos" | "signatures",
  ownerId: string,
  input: UploadImageAssetDto,
): Promise<string> {
  const cleanBase64 = input.base64Data.replace(/^data:[^;]+;base64,/, "").trim();
  const buffer = Buffer.from(cleanBase64, "base64");

  if (buffer.byteLength === 0 || buffer.byteLength > MAX_IMAGE_BYTES) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "Image must be a valid file under 1.5 MB",
    );
  }

  if (!verifyMagicBytes(input.mimeType, buffer)) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "Uploaded file contents do not match the selected PNG, JPEG, or WebP image type",
    );
  }

  const ext = extensionForMime(input.mimeType);
  const safeOwner = ownerId.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 40) || "asset";
  const fileName = `${safeOwner}-${randomUUID().slice(0, 8)}.${ext}`;
  const targetDir = path.join(getMediaRoot(), category);
  await fs.mkdir(targetDir, { recursive: true });
  await fs.writeFile(path.join(targetDir, fileName), buffer);

  return `/api/v1/media/${category}/${fileName}`;
}

export async function readMediaImage(
  category: string,
  filename: string,
): Promise<{ buffer: Buffer; mimeType: string }> {
  if (!ALLOWED_CATEGORIES.has(category) || !SAFE_FILENAME_PATTERN.test(filename)) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Media file not found");
  }

  const fullPath = path.join(getMediaRoot(), category, filename);
  try {
    const buffer = await fs.readFile(fullPath);
    return {
      buffer,
      mimeType: mimeTypeForFilename(filename),
    };
  } catch {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Media file not found");
  }
}

/**
 * Resolves either a stored `/api/v1/media/...` asset or a PNG/JPEG data URL to raw image bytes
 * suitable for embedding inside PDFKit documents.
 */
export async function resolveLocalMediaBuffer(mediaUrl?: string | null): Promise<Buffer | null> {
  if (!mediaUrl || typeof mediaUrl !== "string") return null;
  const trimmed = mediaUrl.trim();
  if (trimmed.startsWith("data:image/")) {
    const match = trimmed.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i);
    if (!match?.[2]) return null;
    try {
      return Buffer.from(match[2], "base64");
    } catch {
      return null;
    }
  }
  const mediaMatch = trimmed.match(
    /^\/api\/v1\/media\/(avatars|logos|signatures)\/([a-zA-Z0-9._-]+\.(?:png|jpg|jpeg))$/i,
  );
  if (mediaMatch?.[1] && mediaMatch?.[2]) {
    try {
      const file = await readMediaImage(mediaMatch[1], mediaMatch[2]);
      return file.buffer;
    } catch {
      return null;
    }
  }
  return null;
}
