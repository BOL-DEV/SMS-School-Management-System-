import PDFDocument from "pdfkit";
import vm from "node:vm";

export function sanitizePdfText(value: string): string {
  return value.replace(/[^\x20-\x7E\n]/g, "-");
}

export function getInlineLogoBuffer(
  explicitBuffer?: Buffer | Uint8Array | null,
  rawLogo?: string | null,
): Buffer | null {
  if (explicitBuffer && explicitBuffer.byteLength > 0) {
    return Buffer.isBuffer(explicitBuffer) ? explicitBuffer : Buffer.from(explicitBuffer);
  }
  if (!rawLogo || typeof rawLogo !== "string") return null;
  const clean = rawLogo.trim();
  if (!clean.startsWith("data:image/")) return null;
  const match = clean.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i);
  if (!match?.[2]) return null;
  try {
    return Buffer.from(match[2], "base64");
  } catch {
    return null;
  }
}

/**
 * Draw a logo image covering and clipped inside a rounded rectangle so landscape
 * or portrait logos fill the box evenly without leaving blank bands.
 */
export function drawClippedCoverLogo(
  doc: PDFKit.PDFDocument,
  logoBuffer: Buffer,
  x: number,
  y: number,
  width: number,
  height: number,
  radius = 6,
): boolean {
  try {
    doc.save();
    try {
      if (radius > 0) {
        doc.roundedRect(x, y, width, height, radius).clip();
      } else {
        doc.rect(x, y, width, height).clip();
      }
      doc.image(logoBuffer, x, y, {
        cover: [width, height],
        align: "center",
        valign: "center",
      });
    } finally {
      doc.restore();
    }
    return true;
  } catch {
    return false;
  }
}

interface WorkerPdfJob {
  code: string;
  report: Record<string, unknown>;
  school: Record<string, unknown>;
  logoBase64: string | null;
}

async function executeCustomPdfScript(job: WorkerPdfJob): Promise<Buffer> {
  const logoBuffer = job.logoBase64 ? Buffer.from(job.logoBase64, "base64") : null;

  return new Promise<Buffer>((resolve, reject) => {
    try {
      const doc = new PDFDocument({ margin: 36, size: "A4", pdfVersion: "1.4" });
      const chunks: Buffer[] = [];
      doc.on("data", (chunk: Buffer) => chunks.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", (err: Error) => reject(err));

      const helpers = Object.freeze({
        formatPercent: (val: number | null | undefined) =>
          val !== null && val !== undefined && !Number.isNaN(Number(val))
            ? `${Number(val).toFixed(2)}%`
            : "—",
        sanitizeText: sanitizePdfText,
        drawLogo: (
          targetDoc: PDFKit.PDFDocument,
          x: number,
          y: number,
          opts?: {
            width?: number;
            height?: number;
            fit?: [number, number];
            cover?: [number, number];
            radius?: number;
          },
        ) => {
          if (!logoBuffer) return false;
          try {
            if (opts?.cover) {
              return drawClippedCoverLogo(
                targetDoc,
                logoBuffer,
                x,
                y,
                opts.cover[0],
                opts.cover[1],
                opts.radius ?? 0,
              );
            }
            if (opts?.fit) {
              targetDoc.image(logoBuffer, x, y, {
                fit: opts.fit,
                align: "center",
                valign: "center",
              });
            } else if (opts?.width || opts?.height) {
              targetDoc.image(logoBuffer, x, y, { width: opts.width, height: opts.height });
            } else {
              return drawClippedCoverLogo(targetDoc, logoBuffer, x, y, 48, 48, 6);
            }
            return true;
          } catch {
            return false;
          }
        },
      });

      const wrapperCode = `(async function(doc, report, school, helpers, PDFDocument, Buffer) {\n${job.code}\nif (typeof renderReportCardPDF === "function") {\n  return await renderReportCardPDF(doc, report, school, helpers);\n}\n})`;
      const dummyRequire = (mod: string) => (mod === "pdfkit" ? PDFDocument : {});
      const schoolArg = { ...job.school, logoBuffer };
      const sandbox: Record<string, unknown> = {
        doc,
        report: job.report,
        school: schoolArg,
        helpers,
        PDFDocument,
        Buffer,
        require: dummyRequire,
        console: Object.freeze({
          log: () => undefined,
          warn: () => undefined,
          error: () => undefined,
        }),
        setTimeout: undefined,
        setInterval: undefined,
        setImmediate: undefined,
        process: undefined,
        global: undefined,
        globalThis: undefined,
      };

      const context = vm.createContext(sandbox, {
        codeGeneration: { strings: false, wasm: false },
      });
      const script = new vm.Script(wrapperCode, { filename: "branch-report-template.js" });
      const fn = script.runInContext(context, { timeout: 4000, displayErrors: true }) as (
        doc: PDFKit.PDFDocument,
        report: Record<string, unknown>,
        school: Record<string, unknown>,
        helpers: Record<string, unknown>,
        PDFDocumentCtor: typeof PDFDocument,
        BufferCtor: typeof Buffer,
      ) => Promise<unknown>;

      Promise.race([
        fn(doc, job.report, schoolArg, helpers, PDFDocument, Buffer),
        new Promise((_, timeoutReject) =>
          setTimeout(
            () => timeoutReject(new Error("Custom PDF script timed out after 4000ms")),
            4000,
          ),
        ),
      ])
        .then((res) => {
          if (Buffer.isBuffer(res)) {
            resolve(res);
            return;
          }
          doc.end();
        })
        .catch((err) => {
          reject(err);
        });
    } catch (err) {
      reject(err);
    }
  });
}

if (typeof process.send === "function") {
  process.once("message", (job: WorkerPdfJob) => {
    executeCustomPdfScript(job)
      .then((buffer) => {
        process.send?.({ ok: true, pdfBase64: buffer.toString("base64") }, () => {
          process.exit(0);
        });
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        process.send?.({ ok: false, error: message }, () => {
          process.exit(0);
        });
      });
  });
}
