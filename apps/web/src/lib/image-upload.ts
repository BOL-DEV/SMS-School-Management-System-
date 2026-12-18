import type { UploadImageAssetDto } from "@bolxolve/contracts";

const ACCEPTED_MIME_TYPES = new Set<UploadImageAssetDto["mimeType"]>([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

const MAX_FILE_BYTES = 1_500_000;

export async function readImageFileForUpload(file: File): Promise<UploadImageAssetDto> {
  if (!ACCEPTED_MIME_TYPES.has(file.type as UploadImageAssetDto["mimeType"])) {
    throw new Error("Please select a PNG, JPEG, or WebP image file.");
  }
  if (file.size === 0 || file.size > MAX_FILE_BYTES) {
    throw new Error("Image file must be smaller than 1.5 MB.");
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not read image file."));
      }
    };
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.readAsDataURL(file);
  });

  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex < 0) {
    throw new Error("Invalid image data.");
  }

  return {
    mimeType: file.type as UploadImageAssetDto["mimeType"],
    base64Data: dataUrl.slice(commaIndex + 1),
  };
}
