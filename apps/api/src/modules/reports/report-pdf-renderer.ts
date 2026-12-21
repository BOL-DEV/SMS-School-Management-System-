import PDFDocument from "pdfkit";
import vm from "node:vm";
import type { ReportTemplateDefinitionDto } from "@bolxolve/contracts";

export interface ReportPdfSubjectRow {
  code: string;
  name: string;
  status: string;
  componentScores?: Record<string, number | null>;
  totalScore?: number | null;
  maxTotalScore?: number | null;
  termCount?: number | null;
  totalSelectedTerms?: number | null;
  percentageDisplay: number | null;
  gradeLabel?: string | null;
  gradeRemark?: string | null;
  subjectPosition?: string | null;
}

export interface ReportPdfPayload {
  scope: "TERM" | "ANNUAL" | "CUSTOM";
  school: {
    organizationName: string;
    branchName: string;
    address?: string | null;
    phone?: string | null;
    logoUrl?: string | null;
  };
  sessionName: string;
  periodLabel: string;
  student: {
    admissionNumber: string;
    fullName: string;
    className: string;
  };
  summary: {
    overallAverage: number | null;
    gradeLabel?: string | null;
    gradeRemark?: string | null;
    cumulativeAverage?: number | null;
    cumulativeStatus?: string | null;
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
      input.preset === "classic" || input.preset === "minimal" ? input.preset : "modern",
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

function getLogoBuffer(rawLogo: string | null | undefined): Buffer | null {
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

function lightenHex(hex: string): string {
  const raw = hex.replace("#", "");
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  const blend = (c: number) => Math.round(c + (255 - c) * 0.9);
  return `#${[blend(r), blend(g), blend(b)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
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
  const logoBuffer = getLogoBuffer(payload.school.logoUrl);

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
          opts?: { width?: number; height?: number; fit?: [number, number] },
        ) => {
          if (!logoBuffer) return false;
          try {
            if (opts?.fit) {
              targetDoc.image(logoBuffer, x, y, { fit: opts.fit });
            } else if (opts?.width || opts?.height) {
              targetDoc.image(logoBuffer, x, y, { width: opts.width, height: opts.height });
            } else {
              targetDoc.image(logoBuffer, x, y, { fit: [48, 48] });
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
  const accent = preset === "minimal" ? "#111827" : def.primaryColor;
  const softTint = preset === "minimal" ? "#f3f4f6" : lightenHex(accent);
  const borderColor = preset === "minimal" ? "#d1d5db" : accent;
  const logoBuffer = getLogoBuffer(payload.school.logoUrl);

  return new Promise<Buffer>((resolve, reject) => {
    const margin = 36;
    const doc = new PDFDocument({ size: "A4", margin, pdfVersion: "1.4" });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", (err: Error) => reject(err));

    const pageWidth = doc.page.width;
    const usableWidth = pageWidth - margin * 2;
    const bottomLimit = doc.page.height - 54;

    const drawPageBorder = () => {
      if (preset === "classic") {
        doc.save();
        doc.lineWidth(2).strokeColor(accent).rect(20, 20, pageWidth - 40, doc.page.height - 40).stroke();
        doc.lineWidth(0.75).strokeColor(accent).rect(24, 24, pageWidth - 48, doc.page.height - 48).stroke();
        doc.restore();
      }
    };

    drawPageBorder();

    let y = margin;

    // Header
    if (preset === "modern") {
      doc.save().fillColor(accent).rect(margin, y, usableWidth, 62).fill().restore();
      if (logoBuffer) {
        try {
          doc.image(logoBuffer, margin + 10, y + 7, { fit: [48, 48] });
        } catch {
          // ignore corrupted logo
        }
      }
      const textX = logoBuffer ? margin + 68 : margin + 14;
      const textWidth = logoBuffer ? usableWidth - 82 : usableWidth - 28;
      doc
        .font("Helvetica-Bold")
        .fontSize(14)
        .fillColor("#ffffff")
        .text(sanitizePdfText(payload.school.organizationName.toUpperCase()), textX, y + 10, {
          width: textWidth,
        });
      doc
        .font("Helvetica")
        .fontSize(9)
        .fillColor("#e5e7eb")
        .text(
          sanitizePdfText(
            `${payload.school.branchName}${def.headerSubtitle ? ` · ${def.headerSubtitle}` : def.motto ? ` · ${def.motto}` : ""}`,
          ),
          textX,
          y + 28,
          { width: textWidth },
        );
      doc
        .font("Helvetica-Bold")
        .fontSize(9)
        .fillColor("#ffffff")
        .text(
          sanitizePdfText(`ACADEMIC REPORT CARD · ${payload.periodLabel.toUpperCase()}`),
          textX,
          y + 42,
          { width: textWidth },
        );
      y += 74;
    } else {
      if (logoBuffer) {
        try {
          doc.image(logoBuffer, margin, y, { fit: [46, 46] });
        } catch {
          // ignore corrupted logo
        }
      }
      doc
        .font("Helvetica-Bold")
        .fontSize(15)
        .fillColor(accent)
        .text(sanitizePdfText(payload.school.organizationName.toUpperCase()), margin, y, {
          width: usableWidth,
          align: "center",
        });
      y += 18;
      doc
        .font("Helvetica-Bold")
        .fontSize(10)
        .fillColor("#111827")
        .text(sanitizePdfText(payload.school.branchName), margin, y, {
          width: usableWidth,
          align: "center",
        });
      y += 13;
      const subLine = def.motto || def.headerSubtitle || payload.school.address || "";
      if (subLine) {
        doc
          .font("Helvetica-Oblique")
          .fontSize(8.5)
          .fillColor("#4b5563")
          .text(sanitizePdfText(subLine), margin, y, { width: usableWidth, align: "center" });
        y += 12;
      }
      doc
        .save()
        .fillColor(softTint)
        .strokeColor(borderColor)
        .lineWidth(0.8)
        .rect(margin, y, usableWidth, 20)
        .fillAndStroke()
        .restore();
      doc
        .font("Helvetica-Bold")
        .fontSize(9.5)
        .fillColor(accent)
        .text(
          sanitizePdfText(`${payload.scope} REPORT CARD — ${payload.sessionName} (${payload.periodLabel})`),
          margin,
          y + 5,
          { width: usableWidth, align: "center" },
        );
      y += 28;
    }

    // Student Identity & Summary Bio Grid
    const bioHeight = 52;
    doc
      .save()
      .fillColor(preset === "minimal" ? "#ffffff" : "#f8fafc")
      .strokeColor(borderColor)
      .lineWidth(0.8)
      .rect(margin, y, usableWidth, bioHeight)
      .fillAndStroke()
      .restore();

    const col1X = margin + 10;
    const col2X = margin + usableWidth * 0.44;
    const col3X = margin + usableWidth * 0.72;

    doc.font("Helvetica").fontSize(7.5).fillColor("#6b7280");
    doc.text("STUDENT NAME", col1X, y + 7);
    doc.text("SESSION & CLASS", col2X, y + 7);
    doc.text(
      payload.summary.showClassPosition ? "OVERALL AVG / POSITION" : "OVERALL AVERAGE",
      col3X,
      y + 7,
    );

    doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#111827");
    doc.text(sanitizePdfText(payload.student.fullName), col1X, y + 18, {
      width: usableWidth * 0.4,
    });
    doc.text(
      sanitizePdfText(`${payload.student.className} · ${payload.sessionName}`),
      col2X,
      y + 18,
      { width: usableWidth * 0.26 },
    );
    const avgDisplay =
      payload.summary.overallAverage !== null
        ? `${payload.summary.overallAverage.toFixed(2)}%`
        : "—";
    const gradePart = payload.summary.gradeLabel ? ` (${payload.summary.gradeLabel})` : "";
    const posPart =
      payload.summary.showClassPosition && payload.summary.classPosition
        ? ` · ${payload.summary.classPosition}`
        : "";
    doc.fillColor(accent).text(sanitizePdfText(`${avgDisplay}${gradePart}${posPart}`), col3X, y + 18, {
      width: usableWidth * 0.26,
    });

    doc.font("Helvetica").fontSize(8).fillColor("#4b5563");
    doc.text(sanitizePdfText(`Adm No: ${payload.student.admissionNumber}`), col1X, y + 35);
    doc.text(sanitizePdfText(`Period: ${payload.periodLabel}`), col2X, y + 35, {
      width: usableWidth * 0.26,
    });
    if (payload.summary.cumulativeAverage !== null && payload.summary.cumulativeAverage !== undefined) {
      doc.text(
        sanitizePdfText(`Cum. Avg: ${payload.summary.cumulativeAverage.toFixed(2)}%`),
        col3X,
        y + 35,
      );
    } else {
      doc.text(sanitizePdfText(`Subjects: ${payload.subjects.length}`), col3X, y + 35);
    }

    y += bioHeight + 14;

    // Build dynamic table columns
    const assessmentCols = payload.assessmentColumns ?? [];
    const showComponents = assessmentCols.length > 0 && assessmentCols.length <= 4;
    const showTermsCol = !showComponents;
    const showSubPos = payload.summary.showSubjectPosition;
    const showRemark = def.showGradeRemark;

    interface ColSpec {
      key: string;
      label: string;
      width: number;
      align: "left" | "right" | "center";
    }

    const columns: ColSpec[] = [];
    const fixedWidthNeeded =
      (showComponents ? assessmentCols.length * 42 + 42 : 48) +
      48 +
      40 +
      (showSubPos ? 46 : 0) +
      (showRemark ? 74 : 0);
    const subjectWidth = Math.max(125, usableWidth - fixedWidthNeeded - 46);

    columns.push({ key: "code", label: "CODE", width: 46, align: "left" });
    columns.push({ key: "subject", label: "SUBJECT", width: subjectWidth, align: "left" });

    if (showComponents) {
      for (const comp of assessmentCols) {
        columns.push({
          key: `comp:${comp.code}`,
          label: `${comp.code}\n(${comp.maxScore})`,
          width: 42,
          align: "right",
        });
      }
      columns.push({ key: "total", label: "TOTAL", width: 42, align: "right" });
    } else if (showTermsCol) {
      columns.push({ key: "terms", label: "TERMS", width: 48, align: "center" });
    }

    columns.push({ key: "pct", label: "AVG %", width: 48, align: "right" });
    columns.push({ key: "grade", label: "GRADE", width: 40, align: "center" });
    if (showSubPos) {
      columns.push({ key: "pos", label: "POS", width: 46, align: "center" });
    }
    if (showRemark) {
      columns.push({ key: "remark", label: "REMARK", width: 74, align: "left" });
    }

    // Rebalance slightly to match usableWidth exactly
    const colSum = columns.reduce((s, c) => s + c.width, 0);
    if (Math.abs(colSum - usableWidth) > 0.5) {
      columns[1]!.width += usableWidth - colSum;
    }

    const drawTableHeader = () => {
      const headerHeight = showComponents ? 26 : 22;
      doc
        .save()
        .fillColor(preset === "minimal" ? "#f3f4f6" : accent)
        .rect(margin, y, usableWidth, headerHeight)
        .fill()
        .restore();

      let x = margin;
      doc
        .font("Helvetica-Bold")
        .fontSize(7.5)
        .fillColor(preset === "minimal" ? "#111827" : "#ffffff");
      for (const col of columns) {
        doc.text(sanitizePdfText(col.label), x + 4, y + (showComponents ? 5 : 7), {
          width: col.width - 8,
          align: col.align,
        });
        x += col.width;
      }
      y += headerHeight;
    };

    drawTableHeader();

    const rowHeight = 20;
    if (payload.subjects.length === 0) {
      doc
        .save()
        .strokeColor(borderColor)
        .lineWidth(0.5)
        .rect(margin, y, usableWidth, 26)
        .stroke()
        .restore();
      doc
        .font("Helvetica-Oblique")
        .fontSize(8.5)
        .fillColor("#6b7280")
        .text("No published subject results recorded for the selected period.", margin + 10, y + 8);
      y += 32;
    } else {
      payload.subjects.forEach((sub, idx) => {
        if (y + rowHeight > bottomLimit) {
          doc.addPage();
          drawPageBorder();
          y = margin;
          drawTableHeader();
        }

        if (idx % 2 === 1 && preset !== "minimal") {
          doc.save().fillColor("#f8fafc").rect(margin, y, usableWidth, rowHeight).fill().restore();
        }
        doc
          .save()
          .strokeColor("#e2e8f0")
          .lineWidth(0.5)
          .rect(margin, y, usableWidth, rowHeight)
          .stroke()
          .restore();

        let x = margin;
        for (const col of columns) {
          let cellText = "—";
          let bold = false;
          if (col.key === "code") {
            cellText = sub.code;
          } else if (col.key === "subject") {
            cellText = sub.name;
            bold = true;
          } else if (col.key.startsWith("comp:")) {
            const compCode = col.key.slice(5);
            const val = sub.componentScores?.[compCode];
            cellText = val !== null && val !== undefined ? Number(val).toFixed(1).replace(/\.0$/, "") : "—";
          } else if (col.key === "total") {
            cellText =
              sub.totalScore !== null && sub.totalScore !== undefined
                ? `${Number(sub.totalScore).toFixed(1).replace(/\.0$/, "")}`
                : "—";
          } else if (col.key === "terms") {
            cellText =
              sub.termCount !== null && sub.termCount !== undefined
                ? sub.totalSelectedTerms
                  ? `${sub.termCount}/${sub.totalSelectedTerms}T`
                  : `${sub.termCount}T`
                : sub.status === "SCORED"
                  ? "1T"
                  : sub.status;
          } else if (col.key === "pct") {
            cellText =
              sub.percentageDisplay !== null && sub.percentageDisplay !== undefined
                ? `${sub.percentageDisplay.toFixed(2)}%`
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
            .fillColor("#111827")
            .text(sanitizePdfText(cellText), x + 4, y + 6, {
              width: col.width - 8,
              align: col.align,
              ellipsis: true,
              lineBreak: false,
            });
          x += col.width;
        }
        y += rowHeight;
      });
    }

    y += 14;

    // Grading Legend
    if (def.showGradingScaleLegend && payload.gradingBands && payload.gradingBands.length > 0) {
      if (y + 34 > bottomLimit) {
        doc.addPage();
        drawPageBorder();
        y = margin;
      }
      const keyText = payload.gradingBands
        .map((b) => `${b.gradeLabel}: ${b.minScore}-${b.maxScore}%${b.remark ? ` (${b.remark})` : ""}`)
        .join("  |  ");
      doc.font("Helvetica-Bold").fontSize(7.5).fillColor(accent).text("GRADING SCALE", margin, y);
      y += 10;
      doc
        .font("Helvetica")
        .fontSize(7.5)
        .fillColor("#4b5563")
        .text(sanitizePdfText(keyText), margin, y, { width: usableWidth });
      y += doc.heightOfString(sanitizePdfText(keyText), { width: usableWidth }) + 12;
    }

    // Comments Section
    if (def.showComments && payload.comments && payload.comments.length > 0) {
      if (y + 48 > bottomLimit) {
        doc.addPage();
        drawPageBorder();
        y = margin;
      }
      doc.font("Helvetica-Bold").fontSize(7.5).fillColor(accent).text("REMARKS & COMMENTS", margin, y);
      y += 10;
      for (const c of payload.comments) {
        const label =
          c.type === "CLASS_TEACHER"
            ? "Class Teacher"
            : c.type === "BRANCH_HEAD"
              ? "Head of School"
              : "General";
        const line = `${label}: ${c.body}`;
        doc
          .font("Helvetica")
          .fontSize(8)
          .fillColor("#111827")
          .text(sanitizePdfText(line), margin, y, { width: usableWidth });
        y += doc.heightOfString(sanitizePdfText(line), { width: usableWidth }) + 4;
      }
      y += 10;
    }

    // Signature Section
    if (y + 52 > bottomLimit) {
      doc.addPage();
      drawPageBorder();
      y = margin;
    }
    const sigWidth = (usableWidth - 40) / 2;
    doc.save().strokeColor("#9ca3af").lineWidth(0.8);
    doc.moveTo(margin, y + 26).lineTo(margin + sigWidth, y + 26).stroke();
    doc
      .moveTo(margin + sigWidth + 40, y + 26)
      .lineTo(margin + sigWidth * 2 + 40, y + 26)
      .stroke();
    doc.restore();

    doc.font("Helvetica").fontSize(7.5).fillColor("#4b5563");
    doc.text(sanitizePdfText(def.classTeacherSignatureLabel), margin, y + 30, {
      width: sigWidth,
      align: "center",
    });
    doc.text(sanitizePdfText(def.principalSignatureLabel), margin + sigWidth + 40, y + 30, {
      width: sigWidth,
      align: "center",
    });
    y += 48;

    if (def.footerNote) {
      doc
        .font("Helvetica-Oblique")
        .fontSize(7.5)
        .fillColor("#6b7280")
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
