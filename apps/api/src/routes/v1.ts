import { Router } from "express";
import { checkDatabaseHealth } from "@bolxolve/database";
import { healthResponseSchema, type HealthResponseDto } from "@bolxolve/contracts";
import { createModuleRegistry } from "../modules/index.js";
import { readMediaImage } from "../modules/_shared/media-storage.js";
import { resolveTenantContextByHost } from "../modules/organizations/organizations.service.js";
import { extractEffectiveRequestHost } from "../security/host.js";

export function createV1Router(): Router {
  const router = Router();
  const modules = createModuleRegistry();

  router.get("/health", async (_req, res) => {
    const dbHealth = await checkDatabaseHealth();
    const payload: HealthResponseDto = healthResponseSchema.parse({
      status: dbHealth.status === "connected" ? "ok" : "degraded",
      service: "@bolxolve/api",
      version: "0.1.0",
      database: dbHealth.status,
      timestamp: new Date().toISOString(),
    });

    const httpStatus = dbHealth.status === "disconnected" ? 503 : 200;
    res.status(httpStatus).json(payload);
  });

  router.get("/tenant-context", async (req, res, next) => {
    try {
      const rawHost = extractEffectiveRequestHost(req) || "localhost";
      const context = await resolveTenantContextByHost(rawHost);
      res.status(200).json(context);
    } catch (error) {
      next(error);
    }
  });

  router.get("/modules", (_req, res) => {
    res.status(200).json({
      modules: modules.map((mod) => ({
        name: mod.name,
        basePath: `/api/v1${mod.basePath}`,
        responsibility: mod.responsibility,
      })),
    });
  });

  router.get("/media/:category/:filename", async (req, res, next) => {
    try {
      const asset = await readMediaImage(
        String(req.params.category),
        String(req.params.filename),
      );
      res.setHeader("Content-Type", asset.mimeType);
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.status(200).send(asset.buffer);
    } catch (error) {
      next(error);
    }
  });

  for (const mod of modules) {
    router.use(mod.basePath, mod.router);
  }

  return router;
}
