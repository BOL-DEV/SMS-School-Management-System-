import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { attachRequestId, errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { structuredRequestLogger } from "./middleware/request-logger.js";
import { createV1Router } from "./routes/v1.js";

export function createApp(app: Express = express()): Express {
  const allowedOrigin = process.env.WEB_APP_ORIGIN ?? "http://localhost:3000";
  const isProd = process.env.NODE_ENV === "production";

  if (process.env.TRUST_PROXY === "true") {
    app.set("trust proxy", 1);
  }

  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      frameguard: { action: "deny" },
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
      crossOriginResourcePolicy: { policy: "same-site" },
      hsts: isProd ? { maxAge: 31_536_000, includeSubDomains: true } : false,
    }),
  );
  app.use(
    cors({
      origin: allowedOrigin.split(",").map((origin) => origin.trim()),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "2mb" }));
  app.use(attachRequestId);
  app.use(structuredRequestLogger);

  app.get("/", (_req, res) => {
    res.json({
      service: "Elimstac API",
      status: "ok",
      health: "/api/v1/health",
    });
  });

  app.use("/api/v1", createV1Router());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
