import PDFDocument from "pdfkit";
import vm from "node:vm";
import type { ReportTemplateDefinitionDto } from "@bolxolve/contracts";

export interface ReportPdfSubjectRow {
  code: string;
  name: string;
  status: string;
  componentScores?: Record<string, number | null>;
  termScores?: Record<string, number | null>;
  totalScore?: number | null;
  maxTotalScore?: number | null;
  termCount?: number | null;
  totalSelectedTerms?: number | null;
  percentageDisplay: number | null;
  gradeLabel?: string | null;
  gradeRemark?: string | null;
  subjectPosition?: string | null;
}

export interface ReportPdfSignatories {
  classTeacherName?: string | null;
  classTeacherSignatureBuffer?: Buffer | null;
  principalName?: string | null;
  principalSignatureBuffer?: Buffer | null;
}

export interface ReportPdfPayload {
  scope: "TERM" | "ANNUAL" | "CUSTOM";
  school: {
    organizationName: string;
    branchName: string;
    address?: string | null;
    phone?: string | null;
    logoUrl?: string | null;
    logoBuffer?: Buffer | null;
  };
  sessionName: string;
  periodLabel: string;
  activeTermId?: string | null;
  activeTermName?: string | null;
  termColumns?: Array<{ id: string; name: string }>;
  student: {
    admissionNumber: string;
    fullName: string;
    className: string;
  };
  summary: {
    overallAverage: number | null;
    gradeLabel?: string | null;
    gradeRemark?: string | null;
    classPosition?: string | null;
    showSubjectPosition: boolean;
    showClassPosition: boolean;
    subjectCount: number;
  };
  assessmentColumns?: Array<{ code: string; title: string; maxScore: number }>;
  subjects: ReportPdfSubjectRow[];
  comments?: Array<{ type: string; body: string }>;
  gradingBands?: Array<{
    gradeLabel: string;
    minScore: number;
    maxScore: number;
    remark?: string | null;
  }>;
  signatories?: ReportPdfSignatories;
  templateDefinition?: Partial<ReportTemplateDefinitionDto>;
}

const DEFAULT_TEMPLATE_DEFINITION: ReportTemplateDefinitionDto = {
  mode: "preset",
  preset: "modern",
  primaryColor: "#1e3a8a",
  classTeacherSignatureLabel: "Class Teacher's Signature",
  principalSignatureLabel: "Principal / Head of School",
  showAttendanceSection: false,
  showComments: true,
  showGradingScaleLegend: true,
  showGradeRemark: true,
};

const DANGEROUS_SCRIPT_PATTERNS: RegExp[] = [
  /\bprocess\b/,
  /\bchild_process\b/,
  /\bfs\b/,
  /\beval\s*\(/,
  /\bFunction\s*\(/,
  /\bconstructor\s*\[\s*['"`]constructor['"`]\s*\]/,
  /\bconstructor\s*\.\s*constructor\b/,
  /\b__proto__\b/,
  /\bglobal\b/,
  /\bglobalThis\b/,
  /\bwindow\b/,
  /\bdocument\b/,
  /\bXMLHttpRequest\b/,
  /\bfetch\s*\(/,
  /\bimport\s*\(/,
  /\bspawn\b/,
  /\bexec\b/,
];

function normalizeDefinition(
  raw?: Partial<ReportTemplateDefinitionDto> | Record<string, unknown> | null,
): ReportTemplateDefinitionDto {
  const input = (raw ?? {}) as Partial<ReportTemplateDefinitionDto>;
  return {
    ...DEFAULT_TEMPLATE_DEFINITION,
    ...input,
    mode: input.mode === "custom" ? "custom" : "preset",
    preset:
      input.preset === "classic" || input.preset === "minimal" || input.preset === "detailed"
        ? input.preset
        : "modern",
    primaryColor:
      typeof input.primaryColor === "string" && /^#[0-9a-fA-F]{6}$/.test(input.primaryColor)
        ? input.primaryColor
        : DEFAULT_TEMPLATE_DEFINITION.primaryColor,
    classTeacherSignatureLabel:
      input.classTeacherSignatureLabel?.trim() ||
      DEFAULT_TEMPLATE_DEFINITION.classTeacherSignatureLabel,
    principalSignatureLabel:
      input.principalSignatureLabel?.trim() ||
      DEFAULT_TEMPLATE_DEFINITION.principalSignatureLabel,
  };
}

function getInlineLogoBuffer(
  explicitBuffer?: Buffer | null,
  rawLogo?: string | null,
): Buffer | null {
  if (explicitBuffer && Buffer.isBuffer(explicitBuffer) && explicitBuffer.byteLength > 0) {
    return explicitBuffer;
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

function sanitizePdfText(value: string): string {
  return value.replace(/[^\x20-\x7E\n]/g, "-");
}

function lightenHex(hex: string, factor = 0.9): string {
  const raw = hex.replace("#", "");
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  const blend = (c: number) => Math.round(c + (255 - c) * factor);
  return `#${[blend(r), blend(g), blend(b)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Draw a logo image covering and clipped inside a rounded rectangle so landscape
 * or portrait logos fill the box evenly without leaving blank bands.
 */
function drawClippedCoverLogo(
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

export function sanitizeAndValidateCustomPdfScript(rawCode: string): string {
  let code = (rawCode ?? "").trim();
  if (!code) {
    throw new Error("Custom PDFKit script cannot be empty");
  }

  const mdMatch = code.match(/```(?:javascript|js|ts|typescript)?\s*([\s\S]*?)```/);
  if (mdMatch?.[1]) {
    code = mdMatch[1].trim();
  } else {
    code = code.replace(/^```[a-zA-Z0-9_-]*\s*/gm, "").replace(/```\s*$/gm, "").trim();
  }

  code = code.replace(/^\s*import\s+.*?;?\s*$/gm, "");
  code = code.replace(/^\s*(?:const|let|var)\s+.*?\s*=\s*require\([^)]*\);?\s*$/gm, "");
  code = code.replace(/^\s*export\s+default\s+/gm, "");
  code = code.replace(/^\s*export\s+/gm, "");

  for (const pattern of DANGEROUS_SCRIPT_PATTERNS) {
    if (pattern.test(code)) {
      throw new Error(
        `Security violation: template script matched prohibited pattern ${pattern.toString()}`,
      );
    }
  }

  return code;
}

async function renderCustomScriptPdf(
  payload: ReportPdfPayload,
  rawCode: string,
): Promise<Buffer> {
  const code = sanitizeAndValidateCustomPdfScript(rawCode);
  const logoBuffer = getInlineLogoBuffer(payload.school.logoBuffer, payload.school.logoUrl);

  return new Promise<Buffer>((resolve, reject) => {
    try {
      const doc = new PDFDocument({ margin: 36, size: "A4", pdfVersion: "1.4" });
      const chunks: Buffer[] = [];
      doc.on("data", (chunk: Buffer) => chunks.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", (err: Error) => reject(err));

      const helpers = {
        formatPercent: (val: number | null | undefined) =>
          val !== null && val !== undefined && !Number.isNaN(Number(val))
            ? `${Number(val).toFixed(2)}%`
            : "—",
        sanitizeText: sanitizePdfText,
        drawLogo: (
          targetDoc: PDFKit.PDFDocument,
          x: number,
          y: number,
          opts?: { width?: number; height?: number; fit?: [number, number]; cover?: [number, number]; radius?: number },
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
            } else if (opts?.fit) {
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
      };

      const wrapperCode = `(async function(doc, report, school, helpers, PDFDocument, Buffer) {\n${code}\nif (typeof renderReportCardPDF === "function") {\n  return await renderReportCardPDF(doc, report, school, helpers);\n}\n})`;

      const dummyRequire = (mod: string) => (mod === "pdfkit" ? PDFDocument : {});
      const sandbox: Record<string, unknown> = {
        doc,
        report: payload,
        school: { ...payload.school, logoBuffer },
        helpers,
        PDFDocument,
        Buffer,
        require: dummyRequire,
        Math,
        Date,
        String,
        Number,
        Boolean,
        Array,
        Object,
        parseInt,
        parseFloat,
        isNaN,
        isFinite,
        console: {
          log: () => undefined,
          warn: () => undefined,
          error: () => undefined,
        },
        setTimeout: undefined,
        setInterval: undefined,
        setImmediate: undefined,
        process: undefined,
        global: undefined,
        globalThis: undefined,
      };

      const context = vm.createContext(sandbox);
      const script = new vm.Script(wrapperCode, { filename: "branch-report-template.js" });
      const fn = script.runInContext(context, { timeout: 4000, displayErrors: true }) as (
        doc: PDFKit.PDFDocument,
        report: ReportPdfPayload,
        school: Record<string, unknown>,
        helpers: Record<string, unknown>,
        PDFDocumentCtor: typeof PDFDocument,
        BufferCtor: typeof Buffer,
      ) => Promise<unknown>;

      Promise.race([
        fn(doc, payload, { ...payload.school, logoBuffer }, helpers, PDFDocument, Buffer),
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

function renderPresetReportPdf(payload: ReportPdfPayload): Promise<Buffer> {
  const def = normalizeDefinition(payload.templateDefinition);
  const preset = def.preset;
  const accent = def.primaryColor;
  const softTint = preset === "minimal" ? lightenHex(accent, 0.94) : lightenHex(accent, 0.92);
  const mediumTint = preset === "minimal" ? lightenHex(accent, 0.85) : lightenHex(accent, 0.82);
  const borderColor = accent;
  const logoBuffer = getInlineLogoBuffer(payload.school.logoBuffer, payload.school.logoUrl);

  return new Promise<Buffer>((resolve, reject) => {
    const margin = 34;
    const doc = new PDFDocument({ size: "A4", margin, pdfVersion: "1.4" });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", (err: Error) => reject(err));

    const pageWidth = doc.page.width;
    const usableWidth = pageWidth - margin * 2;
    const bottomLimit = doc.page.height - 52;

    const drawPageChrome = () => {
      if (preset === "classic") {
        doc.save();
        doc
          .lineWidth(2.2)
          .strokeColor(accent)
          .rect(18, 18, pageWidth - 36, doc.page.height - 36)
          .stroke();
        doc
          .lineWidth(0.75)
          .strokeColor(accent)
          .rect(23, 23, pageWidth - 46, doc.page.height - 46)
          .stroke();
        doc.restore();
      } else if (preset === "modern") {
        doc.save();
        doc
          .lineWidth(0.8)
          .strokeColor("#e2e8f0")
          .roundedRect(20, 20, pageWidth - 40, doc.page.height - 40, 8)
          .stroke();
        doc.restore();
      }
    };

    drawPageChrome();

    let y = margin;

    // 1. Executive School Header
    if (preset === "modern" || preset === "detailed") {
      const headerHeight = 76;
      doc
        .save()
        .fillColor(accent)
        .roundedRect(margin, y, usableWidth, headerHeight, 6)
        .fill()
        .restore();

      const logoW = 56;
      const logoH = 44;
      const logoX = margin + 12;
      const logoY = y + Math.round((headerHeight - logoH) / 2);
      if (logoBuffer) {
        doc
          .save()
          .fillColor("#ffffff")
          .roundedRect(logoX, logoY, logoW, logoH, 6)
          .fill()
          .restore();
        drawClippedCoverLogo(doc, logoBuffer, logoX, logoY, logoW, logoH, 6);
      } else {
        const initials = payload.school.organizationName
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((w) => w[0]?.toUpperCase() ?? "")
          .join("");
        doc
          .save()
          .fillColor("#ffffff")
          .fillOpacity(0.18)
          .roundedRect(logoX, logoY, logoW, logoH, 8)
          .fill()
          .restore();
        doc
          .font("Helvetica-Bold")
          .fontSize(16)
          .fillColor("#ffffff")
          .text(sanitizePdfText(initials || "SC"), logoX, logoY + 13, {
            width: logoW,
            align: "center",
          });
      }

      const textX = margin + 80;
      const titleBadgeWidth = 158;
      const textWidth = usableWidth - 94 - titleBadgeWidth;

      doc
        .font("Helvetica-Bold")
        .fontSize(13.5)
        .fillColor("#ffffff")
        .text(sanitizePdfText(payload.school.organizationName.toUpperCase()), textX, y + 13, {
          width: textWidth,
          ellipsis: true,
        });

      const mottoText = def.motto || def.headerSubtitle || "";
      const branchLine = payload.school.address
        ? `${payload.school.branchName}  |  ${payload.school.address}`
        : payload.school.branchName;

      doc
        .font("Helvetica")
        .fontSize(8.5)
        .fillColor("#e2e8f0")
        .text(sanitizePdfText(branchLine), textX, y + 31, {
          width: textWidth,
          ellipsis: true,
        });

      if (mottoText) {
        doc
          .font("Helvetica-Oblique")
          .fontSize(8.2)
          .fillColor("#f8fafc")
          .text(sanitizePdfText(mottoText), textX, y + 43, {
            width: textWidth,
            ellipsis: true,
          });
      }

      if (payload.school.phone) {
        doc
          .font("Helvetica")
          .fontSize(7.8)
          .fillColor("#cbd5e1")
          .text(sanitizePdfText(`Tel: ${payload.school.phone}`), textX, y + (mottoText ? 55 : 45), {
            width: textWidth,
          });
      }

      // Period Pill on Right
      const pillX = margin + usableWidth - titleBadgeWidth - 10;
      const pillY = y + 16;
      doc
        .save()
        .fillColor("#ffffff")
        .roundedRect(pillX, pillY, titleBadgeWidth, 44, 5)
        .fill()
        .restore();
      doc
        .font("Helvetica-Bold")
        .fontSize(7.5)
        .fillColor("#64748b")
        .text(
          sanitizePdfText(`${payload.scope === "ANNUAL" ? "ANNUAL" : "ACADEMIC"} REPORT CARD`),
          pillX + 6,
          pillY + 8,
          { width: titleBadgeWidth - 12, align: "center" },
        );
      const periodText = sanitizePdfText(payload.periodLabel.toUpperCase());
      const periodFontSize = periodText.length > 30 ? 6.4 : periodText.length > 18 ? 7.6 : 9.2;
      const periodOffsetY = periodText.length > 30 ? 24 : periodText.length > 18 ? 22 : 21;
      doc
        .font("Helvetica-Bold")
        .fontSize(periodFontSize)
        .fillColor(accent)
        .text(periodText, pillX + 6, pillY + periodOffsetY, {
          width: titleBadgeWidth - 12,
          align: "center",
          ellipsis: true,
          lineBreak: false,
        });

      y += headerHeight + 12;
    } else {
      const headerStartY = y;
      const logoW = 56;
      const logoH = 42;
      const logoBottomY = logoBuffer ? headerStartY + logoH : headerStartY;
      if (logoBuffer) {
        doc
          .save()
          .fillColor("#ffffff")
          .strokeColor(borderColor)
          .lineWidth(0.6)
          .roundedRect(margin, headerStartY, logoW, logoH, 5)
          .fillAndStroke()
          .restore();
        drawClippedCoverLogo(doc, logoBuffer, margin, headerStartY, logoW, logoH, 5);
      }
      const titleX = logoBuffer ? margin + logoW + 10 : margin;
      const titleW = logoBuffer ? usableWidth - (logoW + 10) * 2 : usableWidth;
      doc
        .font("Helvetica-Bold")
        .fontSize(15)
        .fillColor(accent)
        .text(sanitizePdfText(payload.school.organizationName.toUpperCase()), titleX, y, {
          width: titleW,
          align: "center",
        });
      y += 18;
      doc
        .font("Helvetica-Bold")
        .fontSize(10)
        .fillColor("#111827")
        .text(sanitizePdfText(payload.school.branchName), titleX, y, {
          width: titleW,
          align: "center",
        });
      y += 13;
      const subLine = def.motto || def.headerSubtitle || payload.school.address || "";
      if (subLine) {
        doc
          .font("Helvetica-Oblique")
          .fontSize(8.5)
          .fillColor("#475569")
          .text(sanitizePdfText(subLine), titleX, y, { width: titleW, align: "center" });
        y += 12;
      }
      y = Math.max(y + 5, logoBottomY + 8);
      doc
        .save()
        .fillColor(softTint)
        .strokeColor(borderColor)
        .lineWidth(0.8)
        .roundedRect(margin, y, usableWidth, 21, preset === "classic" ? 0 : 4)
        .fillAndStroke()
        .restore();
      doc
        .font("Helvetica-Bold")
        .fontSize(9.5)
        .fillColor(accent)
        .text(
          sanitizePdfText(
            `${payload.scope === "ANNUAL" ? "ANNUAL" : "TERMINAL"} REPORT CARD  ·  ${payload.periodLabel.toUpperCase()}`,
          ),
          margin,
          y + 6,
          { width: usableWidth, align: "center" },
        );
      y += 29;
    }

    // 2. Non-Overlapping Student Identity & Executive Summary Strip
    const bioHeight = 64;
    doc
      .save()
      .fillColor(softTint)
      .strokeColor(borderColor)
      .lineWidth(0.8)
      .roundedRect(margin, y, usableWidth, bioHeight, preset === "classic" ? 0 : 5)
      .fillAndStroke()
      .restore();

    const col1W = usableWidth * 0.36;
    const col2W = usableWidth * 0.34;
    const col3W = usableWidth * 0.3;
    const col1X = margin + 12;
    const col2X = margin + col1W + 6;
    const col3X = margin + col1W + col2W + 6;

    // Vertical column dividers
    doc.save().strokeColor("#cbd5e1").lineWidth(0.5);
    doc.moveTo(margin + col1W, y + 8).lineTo(margin + col1W, y + bioHeight - 8).stroke();
    doc.moveTo(margin + col1W + col2W, y + 8).lineTo(margin + col1W + col2W, y + bioHeight - 8).stroke();
    doc.restore();

    doc.font("Helvetica-Bold").fontSize(7).fillColor("#64748b");
    doc.text("STUDENT NAME", col1X, y + 8, { width: col1W - 18 });
    doc.text("CLASS & SESSION", col2X, y + 8, { width: col2W - 12 });
    doc.text(
      payload.summary.showClassPosition && payload.summary.classPosition
        ? "OVERALL AVG & POSITION"
        : "OVERALL AVERAGE",
      col3X,
      y + 8,
      { width: col3W - 14 },
    );

    doc.font("Helvetica-Bold").fontSize(10).fillColor("#0f172a");
    doc.text(sanitizePdfText(payload.student.fullName), col1X, y + 19, {
      width: col1W - 18,
      ellipsis: true,
      lineBreak: false,
    });
    doc.text(sanitizePdfText(payload.student.className), col2X, y + 19, {
      width: col2W - 14,
      ellipsis: true,
      lineBreak: false,
    });

    const avgDisplay =
      payload.summary.overallAverage !== null
        ? payload.summary.overallAverage.toFixed(1)
        : "—";
    const gradeBadge = payload.summary.gradeLabel ? `  ·  Grade ${payload.summary.gradeLabel}` : "";
    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .fillColor(accent)
      .text(sanitizePdfText(`${avgDisplay}${gradeBadge}`), col3X, y + 18, {
        width: col3W - 14,
        lineBreak: false,
      });

    doc.font("Helvetica").fontSize(7.6).fillColor("#475569");
    doc.text(sanitizePdfText(`Admission No: ${payload.student.admissionNumber}`), col1X, y + 36, {
      width: col1W - 18,
      ellipsis: true,
      lineBreak: false,
    });
    doc.text(sanitizePdfText(`Session: ${payload.sessionName}`), col2X, y + 36, {
      width: col2W - 14,
      ellipsis: true,
      lineBreak: false,
    });
    doc.text(sanitizePdfText(`Period: ${payload.periodLabel}`), col2X, y + 48, {
      width: col2W - 14,
      ellipsis: true,
      lineBreak: false,
    });

    if (payload.summary.showClassPosition && payload.summary.classPosition) {
      doc
        .font("Helvetica-Bold")
        .fontSize(8.5)
        .fillColor("#0f172a")
        .text(sanitizePdfText(`Class Position: ${payload.summary.classPosition}`), col3X, y + 37, {
          width: col3W - 14,
          lineBreak: false,
        });
    } else if (payload.summary.gradeRemark) {
      doc
        .font("Helvetica")
        .fontSize(8)
        .fillColor("#475569")
        .text(sanitizePdfText(`Standing: ${payload.summary.gradeRemark}`), col3X, y + 37, {
          width: col3W - 14,
          lineBreak: false,
        });
    }

    y += bioHeight + 14;

    // 3. Dynamic Academic Performance Table (No CODE column; 1dp scores without %)
    const assessmentCols = payload.assessmentColumns ?? [];
    const termCols = payload.termColumns ?? [];
    const isMultiTerm = termCols.length > 1;
    const isDetailedMultiTerm =
      preset === "detailed" && isMultiTerm && assessmentCols.length > 0 && assessmentCols.length <= 4;
    const focusTermId = payload.activeTermId ?? termCols[termCols.length - 1]?.id ?? null;
    const focusTermName =
      payload.activeTermName ??
      termCols.find((t) => t.id === focusTermId)?.name ??
      "ACTIVE TERM";
    const otherTerms = isDetailedMultiTerm
      ? termCols.filter((t) => t.id !== focusTermId)
      : termCols;
    const showComponents =
      !isMultiTerm && assessmentCols.length > 0 && assessmentCols.length <= 4;
    const showSingleTermScoreCol = !isMultiTerm && !showComponents;
    const showSubPos = payload.summary.showSubjectPosition;
    const showRemark = def.showGradeRemark;

    interface ColSpec {
      key: string;
      label: string;
      width: number;
      align: "left" | "right" | "center";
      group?: "focus";
    }

    const columns: ColSpec[] = [];
    const termColWidth = otherTerms.length >= 3 ? 52 : isDetailedMultiTerm ? 54 : 66;
    const compColWidth = isDetailedMultiTerm ? 36 : 44;

    let dynamicColsWidth = 0;
    if (isDetailedMultiTerm) {
      dynamicColsWidth =
        assessmentCols.length * compColWidth + 42 + otherTerms.length * termColWidth + 52;
    } else if (showComponents) {
      dynamicColsWidth = assessmentCols.length * compColWidth + 56;
    } else if (isMultiTerm) {
      dynamicColsWidth = termCols.length * termColWidth + 58;
    } else {
      dynamicColsWidth = 82;
    }

    const tailWidth = 40 + (showSubPos ? 48 : 0) + (showRemark ? 72 : 0);
    const subjectWidth = Math.max(120, usableWidth - dynamicColsWidth - tailWidth);

    columns.push({ key: "subject", label: "SUBJECT", width: subjectWidth, align: "left" });

    if (isDetailedMultiTerm) {
      for (const comp of assessmentCols) {
        columns.push({
          key: `comp:${comp.code}`,
          label: `${comp.code}\n(${comp.maxScore})`,
          width: compColWidth,
          align: "right",
          group: "focus",
        });
      }
      columns.push({ key: "total", label: "TOTAL", width: 42, align: "right", group: "focus" });
      for (const tc of otherTerms) {
        columns.push({
          key: `term:${tc.id}`,
          label: tc.name.toUpperCase(),
          width: termColWidth,
          align: "right",
        });
      }
      columns.push({ key: "pct", label: "AVERAGE", width: 52, align: "right" });
    } else if (showComponents) {
      for (const comp of assessmentCols) {
        columns.push({
          key: `comp:${comp.code}`,
          label: `${comp.code}\n(${comp.maxScore})`,
          width: compColWidth,
          align: "right",
        });
      }
      columns.push({ key: "total", label: "TOTAL", width: 56, align: "right" });
    } else if (isMultiTerm) {
      for (const tc of termCols) {
        columns.push({
          key: `term:${tc.id}`,
          label: tc.name.toUpperCase(),
          width: termColWidth,
          align: "right",
        });
      }
      columns.push({ key: "pct", label: "AVERAGE", width: 58, align: "right" });
    } else if (showSingleTermScoreCol) {
      const singleHeader = termCols[0]?.name
        ? `${termCols[0].name.toUpperCase()}\nSCORE`
        : "SCORE";
      columns.push({ key: "pct", label: singleHeader, width: 82, align: "right" });
    }

    columns.push({ key: "grade", label: "GRADE", width: 40, align: "center" });
    if (showSubPos) {
      columns.push({ key: "pos", label: "POS", width: 48, align: "center" });
    }
    if (showRemark) {
      columns.push({ key: "remark", label: "REMARK", width: 72, align: "left" });
    }

    // Rebalance Subject column so total matches usableWidth exactly
    const totalColWidth = columns.reduce((s, c) => s + c.width, 0);
    if (Math.abs(totalColWidth - usableWidth) > 0.5) {
      columns[0]!.width += usableWidth - totalColWidth;
    }

    const drawColumnBorders = (
      rowY: number,
      rowH: number,
      color: string,
      width = 0.5,
      opacity = 1,
    ) => {
      doc.save().strokeColor(color).strokeOpacity(opacity).lineWidth(width);
      let cx = margin;
      for (let i = 0; i < columns.length - 1; i += 1) {
        cx += columns[i]!.width;
        doc.moveTo(cx, rowY).lineTo(cx, rowY + rowH).stroke();
      }
      doc.restore();
    };

    const drawTableHeader = () => {
      // Optional single-term top term banner when showing CA breakdown columns
      if (showComponents && termCols[0]?.name) {
        const bannerH = 18;
        doc
          .save()
          .fillColor(mediumTint)
          .strokeColor(borderColor)
          .lineWidth(0.6)
          .rect(margin, y, usableWidth, bannerH)
          .fillAndStroke()
          .restore();
        doc
          .font("Helvetica-Bold")
          .fontSize(8)
          .fillColor(accent)
          .text(
            sanitizePdfText(`${termCols[0].name.toUpperCase()} — SUBJECT BREAKDOWN`),
            margin + 8,
            y + 5,
            { width: usableWidth - 16 },
          );
        y += bannerH;
      } else if (isDetailedMultiTerm) {
        const focusStartX =
          margin +
          columns
            .filter((_, idx) => idx < columns.findIndex((c) => c.group === "focus"))
            .reduce((sum, c) => sum + c.width, 0);
        const focusWidth = columns
          .filter((c) => c.group === "focus")
          .reduce((sum, c) => sum + c.width, 0);
        const groupH = 16;
        doc
          .save()
          .fillColor(mediumTint)
          .strokeColor(borderColor)
          .lineWidth(0.6)
          .rect(margin, y, usableWidth, groupH)
          .fillAndStroke()
          .restore();
        doc
          .save()
          .fillColor(accent)
          .rect(focusStartX, y, focusWidth, groupH)
          .fill()
          .restore();
        doc
          .font("Helvetica-Bold")
          .fontSize(7.2)
          .fillColor("#ffffff")
          .text(sanitizePdfText(`${focusTermName.toUpperCase()} BREAKDOWN`), focusStartX + 4, y + 4.5, {
            width: focusWidth - 8,
            align: "center",
            lineBreak: false,
            ellipsis: true,
          });
        y += groupH;
      }

      const headerHeight = 30;
      doc
        .save()
        .fillColor(preset === "minimal" ? mediumTint : accent)
        .strokeColor(borderColor)
        .lineWidth(0.7)
        .rect(margin, y, usableWidth, headerHeight)
        .fillAndStroke()
        .restore();

      drawColumnBorders(
        y,
        headerHeight,
        preset === "minimal" ? borderColor : "#ffffff",
        0.5,
        0.4,
      );

      let x = margin;
      doc
        .font("Helvetica-Bold")
        .fontSize(7.2)
        .fillColor(preset === "minimal" ? accent : "#ffffff");
      for (const col of columns) {
        const hasNewline = col.label.includes("\n");
        doc.text(sanitizePdfText(col.label), x + 4, y + (hasNewline ? 6 : 11), {
          width: col.width - 8,
          align: col.align,
        });
        x += col.width;
      }
      y += headerHeight;
    };

    drawTableHeader();

    const MIN_TABLE_ROWS = 10;
    const rowHeight = 21;
    const totalTableRows = Math.max(MIN_TABLE_ROWS, payload.subjects.length);

    for (let idx = 0; idx < totalTableRows; idx += 1) {
      if (y + rowHeight > bottomLimit) {
        doc.addPage();
        drawPageChrome();
        y = margin;
        drawTableHeader();
      }

      if (idx % 2 === 1 && preset !== "minimal") {
        doc.save().fillColor("#f8fafc").rect(margin, y, usableWidth, rowHeight).fill().restore();
      }
      doc
        .save()
        .strokeColor("#cbd5e1")
        .lineWidth(0.5)
        .rect(margin, y, usableWidth, rowHeight)
        .stroke()
        .restore();
      drawColumnBorders(y, rowHeight, "#cbd5e1", 0.5);

      const sub = payload.subjects[idx];
      if (sub) {
        let x = margin;
        for (const col of columns) {
          let cellText = "—";
          let bold = false;
          if (col.key === "subject") {
            cellText = sub.name;
            bold = true;
          } else if (col.key.startsWith("comp:")) {
            const compCode = col.key.slice(5);
            const val = sub.componentScores?.[compCode];
            cellText = val !== null && val !== undefined ? Number(val).toFixed(1) : "—";
          } else if (col.key === "total") {
            cellText =
              sub.totalScore !== null && sub.totalScore !== undefined
                ? Number(sub.totalScore).toFixed(1)
                : "—";
            if (isDetailedMultiTerm || showComponents) bold = true;
          } else if (col.key.startsWith("term:")) {
            const tid = col.key.slice(5);
            const tVal = sub.termScores?.[tid];
            cellText = tVal !== null && tVal !== undefined ? Number(tVal).toFixed(1) : "—";
          } else if (col.key === "pct") {
            cellText =
              sub.percentageDisplay !== null && sub.percentageDisplay !== undefined
                ? sub.percentageDisplay.toFixed(1)
                : "—";
            bold = true;
          } else if (col.key === "grade") {
            cellText = sub.gradeLabel ?? "—";
            bold = true;
          } else if (col.key === "pos") {
            cellText = sub.subjectPosition ?? "—";
          } else if (col.key === "remark") {
            cellText = sub.gradeRemark ?? (sub.status === "SCORED" ? "—" : sub.status);
          }

          doc
            .font(bold ? "Helvetica-Bold" : "Helvetica")
            .fontSize(8)
            .fillColor("#0f172a")
            .text(sanitizePdfText(cellText), x + 4, y + 6.5, {
              width: col.width - 8,
              align: col.align,
              ellipsis: true,
              lineBreak: false,
            });
          x += col.width;
        }
      } else if (payload.subjects.length === 0 && idx === 0) {
        doc
          .font("Helvetica-Oblique")
          .fontSize(8)
          .fillColor("#64748b")
          .text("No published subject results yet.", margin + 5, y + 6.5, {
            width: columns[0]!.width - 10,
            ellipsis: true,
            lineBreak: false,
          });
      }
      y += rowHeight;
    }

    // Summary / Average Footer Row inside the table
    if (y + rowHeight > bottomLimit) {
      doc.addPage();
      drawPageChrome();
      y = margin;
    }
    doc
      .save()
      .fillColor(mediumTint)
      .strokeColor(borderColor)
      .lineWidth(0.7)
      .rect(margin, y, usableWidth, rowHeight)
      .fillAndStroke()
      .restore();
    drawColumnBorders(y, rowHeight, borderColor, 0.5, 0.6);

    let sx = margin;
    for (const col of columns) {
      let footText = "";
      if (col.key === "subject") {
        footText = "OVERALL AVERAGE";
      } else if (col.key === "total" && showComponents) {
        footText = avgDisplay;
      } else if (col.key === "total" && isDetailedMultiTerm) {
        const vals = payload.subjects
          .map((s) => s.totalScore)
          .filter((v): v is number => typeof v === "number");
        if (vals.length > 0) {
          const focusAvg = vals.reduce((a, b) => a + b, 0) / vals.length;
          footText = focusAvg.toFixed(1);
        }
      } else if (col.key.startsWith("term:")) {
        const tid = col.key.slice(5);
        const vals = payload.subjects
          .map((s) => s.termScores?.[tid])
          .filter((v): v is number => typeof v === "number");
        if (vals.length > 0) {
          const termAvg = vals.reduce((a, b) => a + b, 0) / vals.length;
          footText = termAvg.toFixed(1);
        }
      } else if (col.key === "pct") {
        footText = avgDisplay;
      } else if (col.key === "grade") {
        footText = payload.summary.gradeLabel ?? "";
      } else if (col.key === "pos" && payload.summary.showClassPosition) {
        footText = payload.summary.classPosition ?? "";
      } else if (col.key === "remark") {
        footText = payload.summary.gradeRemark ?? "";
      }

      if (footText) {
        doc
          .font("Helvetica-Bold")
          .fontSize(7.8)
          .fillColor(accent)
          .text(sanitizePdfText(footText), sx + 4, y + 6.5, {
            width: col.width - 8,
            align: col.align,
            ellipsis: true,
            lineBreak: false,
          });
      }
      sx += col.width;
    }
    y += rowHeight;

    y += 14;

    // 4. Grading Key Pill Box
    if (def.showGradingScaleLegend && payload.gradingBands && payload.gradingBands.length > 0) {
      if (y + 38 > bottomLimit) {
        doc.addPage();
        drawPageChrome();
        y = margin;
      }
      const keyText = payload.gradingBands
        .map(
          (b) =>
            `${b.gradeLabel}: ${b.minScore}-${b.maxScore}%${b.remark ? ` (${b.remark})` : ""}`,
        )
        .join("   |   ");
      const keyHeight = Math.max(
        28,
        doc.heightOfString(sanitizePdfText(keyText), { width: usableWidth - 16 }) + 18,
      );
      doc
        .save()
        .fillColor(softTint)
        .strokeColor("#cbd5e1")
        .lineWidth(0.5)
        .roundedRect(margin, y, usableWidth, keyHeight, 4)
        .fillAndStroke()
        .restore();
      doc
        .font("Helvetica-Bold")
        .fontSize(7)
        .fillColor(accent)
        .text("GRADING SYSTEM & REMARKS KEY", margin + 8, y + 5);
      doc
        .font("Helvetica")
        .fontSize(7.5)
        .fillColor("#334155")
        .text(sanitizePdfText(keyText), margin + 8, y + 15, { width: usableWidth - 16 });
      y += keyHeight + 12;
    }

    // 5. Class Teacher & Branch Manager Notes Section
    const classTeacherNote = payload.comments?.find((c) => c.type === "CLASS_TEACHER")?.body ?? null;
    const branchHeadNote =
      payload.comments?.find((c) => c.type === "BRANCH_HEAD" || c.type === "GENERAL")?.body ?? null;
    if (def.showComments && (classTeacherNote || branchHeadNote)) {
      const notesList: Array<{ label: string; body: string }> = [];
      if (classTeacherNote) {
        notesList.push({ label: "Class Teacher's Note", body: classTeacherNote });
      }
      if (branchHeadNote) {
        notesList.push({ label: "Branch Manager / Principal's Note", body: branchHeadNote });
      }
      const neededNotesHeight = 20 + notesList.length * 24;
      if (y + neededNotesHeight > bottomLimit) {
        doc.addPage();
        drawPageChrome();
        y = margin;
      }
      doc
        .font("Helvetica-Bold")
        .fontSize(7.5)
        .fillColor(accent)
        .text("REMARKS & OBSERVATIONS", margin, y);
      y += 11;
      for (const note of notesList) {
        const lineText = `${note.label}: ${note.body}`;
        const textH = doc.heightOfString(sanitizePdfText(lineText), { width: usableWidth - 16 });
        const boxH = Math.max(22, textH + 10);
        doc
          .save()
          .fillColor("#ffffff")
          .strokeColor("#cbd5e1")
          .lineWidth(0.5)
          .roundedRect(margin, y, usableWidth, boxH, 3)
          .fillAndStroke()
          .restore();
        doc
          .font("Helvetica-Bold")
          .fontSize(7.5)
          .fillColor("#0f172a")
          .text(sanitizePdfText(`${note.label}: `), margin + 8, y + 6, { continued: true })
          .font("Helvetica")
          .fillColor("#334155")
          .text(sanitizePdfText(note.body), { width: usableWidth - 16 });
        y += boxH + 6;
      }
      y += 6;
    }

    // 6. Signature Block (Embeds Actual Class Teacher & Designated Branch Manager Signatures)
    const sigSectionHeight = def.footerNote ? 92 : 76;
    if (y + sigSectionHeight > bottomLimit) {
      doc.addPage();
      drawPageChrome();
      y = margin;
    }

    const sigBoxW = (usableWidth - 36) / 2;
    const leftSigX = margin;
    const rightSigX = margin + sigBoxW + 36;

    const drawSignatureColumn = (
      x: number,
      sigBuffer: Buffer | null | undefined,
      personName: string | null | undefined,
      roleLabel: string,
    ) => {
      if (sigBuffer && Buffer.isBuffer(sigBuffer) && sigBuffer.byteLength > 0) {
        try {
          doc.image(sigBuffer, x + sigBoxW / 2 - 48, y + 2, { fit: [96, 36] });
        } catch {
          // ignore malformed signature image
        }
      }
      doc
        .save()
        .strokeColor("#94a3b8")
        .lineWidth(0.8)
        .moveTo(x + 12, y + 40)
        .lineTo(x + sigBoxW - 12, y + 40)
        .stroke()
        .restore();

      if (personName) {
        doc
          .font("Helvetica-Bold")
          .fontSize(8)
          .fillColor("#0f172a")
          .text(sanitizePdfText(personName), x, y + 44, {
            width: sigBoxW,
            align: "center",
          });
      }
      doc
        .font("Helvetica")
        .fontSize(7.5)
        .fillColor("#475569")
        .text(sanitizePdfText(roleLabel), x, y + (personName ? 55 : 46), {
          width: sigBoxW,
          align: "center",
        });
    };

    drawSignatureColumn(
      leftSigX,
      payload.signatories?.classTeacherSignatureBuffer,
      payload.signatories?.classTeacherName,
      def.classTeacherSignatureLabel,
    );
    drawSignatureColumn(
      rightSigX,
      payload.signatories?.principalSignatureBuffer,
      payload.signatories?.principalName,
      def.principalSignatureLabel,
    );

    y += 72;

    if (def.footerNote) {
      doc
        .font("Helvetica-Oblique")
        .fontSize(7.5)
        .fillColor("#64748b")
        .text(sanitizePdfText(def.footerNote), margin, y, {
          width: usableWidth,
          align: "center",
        });
    }

    doc.end();
  });
}

export async function renderReportCardPdf(
  payload: ReportPdfPayload,
  options?: { throwOnCustomError?: boolean },
): Promise<Buffer> {
  const def = normalizeDefinition(payload.templateDefinition);
  if (def.mode === "custom" && def.customPdfScript && def.customPdfScript.trim()) {
    try {
      return await renderCustomScriptPdf(payload, def.customPdfScript);
    } catch (err) {
      if (options?.throwOnCustomError) {
        throw err;
      }
      console.error("[REPORT-PDF] Custom script failed, falling back to preset renderer:", err);
    }
  }
  return renderPresetReportPdf(payload);
}
