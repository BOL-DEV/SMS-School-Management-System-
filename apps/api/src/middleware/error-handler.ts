import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { ERROR_CODES, type ApiErrorEnvelope } from "@bolxolve/contracts";

export interface RequestWithContext extends Request {
  requestId?: string;
}

export class ApiHttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiHttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function attachRequestId(
  req: RequestWithContext,
  res: Response,
  next: NextFunction,
): void {
  const incoming = req.header("x-request-id");
  const requestId = incoming && incoming.trim().length > 0 ? incoming.trim() : randomUUID();
  req.requestId = requestId;
  res.setHeader("x-request-id", requestId);
  next();
}

const PG_SQLSTATES = new Set(["23505", "23503", "23514", "55000", "22P02"]);

function findDeepPgState(node: unknown, depth = 0): string | undefined {
  if (depth > 6 || typeof node !== "object" || node === null) {
    return undefined;
  }

  const obj = node as Record<string, unknown>;
  for (const key of ["originalCode", "sqlState", "code"]) {
    const val = obj[key];
    if (typeof val === "string" && PG_SQLSTATES.has(val)) {
      return val;
    }
  }

  for (const nestedKey of ["cause", "driverAdapterError", "meta"]) {
    const found = findDeepPgState(obj[nestedKey], depth + 1);
    if (found) {
      return found;
    }
  }

  return undefined;
}

function extractMappedDatabaseCode(error: unknown): string | undefined {
  const deepPg = findDeepPgState(error);
  if (deepPg) {
    return deepPg;
  }

  if (typeof error !== "object" || error === null) {
    return undefined;
  }

  const prismaCode = (error as { code?: unknown }).code;
  const message = String((error as { message?: unknown }).message ?? "");

  if (prismaCode === "P2002") return "23505";
  if (prismaCode === "P2003") return "23503";
  if (prismaCode === "P2025") return "P2025";
  if (prismaCode === "P2004") {
    return /immutable|55000/i.test(message) ? "55000" : "23514";
  }
  if (/23514/.test(message)) return "23514";
  if (/23505/.test(message)) return "23505";
  if (/55000|immutable/i.test(message)) return "55000";

  return undefined;
}

function extractDeepDriverMessage(node: unknown, depth = 0): string | undefined {
  if (depth > 6 || typeof node !== "object" || node === null) {
    return undefined;
  }
  const obj = node as Record<string, unknown>;
  for (const nestedKey of ["cause", "driverAdapterError", "meta"]) {
    const nested = obj[nestedKey];
    if (typeof nested === "object" && nested !== null) {
      const deep = extractDeepDriverMessage(nested, depth + 1);
      if (deep) return deep;
    }
  }
  if (typeof obj.message === "string" && obj.message.trim().length > 0 && depth > 0) {
    const msg = obj.message.trim();
    if (
      msg.length <= 220 &&
      !/violates (foreign key|check|unique|not-null) constraint/i.test(msg) &&
      !/\b(SELECT|INSERT|UPDATE|DELETE|FROM|WHERE)\b/.test(msg)
    ) {
      return msg;
    }
  }
  return undefined;
}

export function notFoundHandler(req: RequestWithContext, res: Response): void {
  const payload: ApiErrorEnvelope = {
    error: {
      code: ERROR_CODES.NOT_FOUND,
      message: `Route ${req.method} ${req.originalUrl} not found`,
      requestId: req.requestId ?? "unknown",
    },
  };
  res.status(404).json(payload);
}

export function errorHandler(
  error: unknown,
  req: RequestWithContext,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = req.requestId ?? "unknown";

  if (error instanceof ApiHttpError) {
    const payload: ApiErrorEnvelope = {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
        requestId,
      },
    };
    res.status(error.status).json(payload);
    return;
  }

  if (error instanceof ZodError) {
    const payload: ApiErrorEnvelope = {
      error: {
        code: ERROR_CODES.VALIDATION_ERROR,
        message: "Request validation failed",
        details: { issues: error.issues },
        requestId,
      },
    };
    res.status(400).json(payload);
    return;
  }

  const pgCode = extractMappedDatabaseCode(error);
  if (pgCode === "23505") {
    res.status(409).json({
      error: {
        code: ERROR_CODES.CONFLICT,
        message: "A record with conflicting unique values already exists",
        requestId,
      },
    } satisfies ApiErrorEnvelope);
    return;
  }

  if (pgCode === "23503" || pgCode === "23514") {
    const triggerDetail = pgCode === "23514" ? extractDeepDriverMessage(error) : undefined;
    res.status(422).json({
      error: {
        code: ERROR_CODES.CONSTRAINT_VIOLATION,
        message:
          triggerDetail ??
          "The requested operation violates tenant or academic integrity constraints",
        requestId,
      },
    } satisfies ApiErrorEnvelope);
    return;
  }

  if (pgCode === "P2025") {
    res.status(404).json({
      error: {
        code: ERROR_CODES.NOT_FOUND,
        message: "Requested record was not found",
        requestId,
      },
    } satisfies ApiErrorEnvelope);
    return;
  }

  if (pgCode === "22P02") {
    res.status(400).json({
      error: {
        code: ERROR_CODES.VALIDATION_ERROR,
        message: "Invalid identifier or input syntax",
        requestId,
      },
    } satisfies ApiErrorEnvelope);
    return;
  }

  if (pgCode === "55000") {
    res.status(409).json({
      error: {
        code: ERROR_CODES.IMMUTABLE_RECORD,
        message: "Historical or published academic records are immutable and cannot be modified",
        requestId,
      },
    } satisfies ApiErrorEnvelope);
    return;
  }

  if (process.env.SUPPRESS_HTTP_LOGS !== "true") {
    const errMessage = error instanceof Error ? error.message : String(error);
    process.stderr.write(
      `${JSON.stringify({
        timestamp: new Date().toISOString(),
        level: "error",
        event: "unhandled_error",
        requestId,
        method: req.method,
        path: req.originalUrl,
        error: errMessage,
      })}\n`,
    );
  }

  const payload: ApiErrorEnvelope = {
    error: {
      code: ERROR_CODES.INTERNAL_ERROR,
      message: "An unexpected internal server error occurred",
      requestId,
    },
  };
  res.status(500).json(payload);
}
