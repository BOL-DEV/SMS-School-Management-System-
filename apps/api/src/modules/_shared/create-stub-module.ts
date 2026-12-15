import { Router } from "express";
import { ApiHttpError } from "../../middleware/error-handler.js";

export interface PlatformModuleDefinition {
  name: string;
  basePath: string;
  responsibility: string;
  router: Router;
}

export function createStubModuleRouter(
  moduleName: string,
  basePath: string,
  responsibility: string,
): PlatformModuleDefinition {
  const router = Router();

  router.get("/", (_req, res) => {
    res.status(200).json({
      module: moduleName,
      basePath,
      responsibility,
      status: "scaffolded",
    });
  });

  router.use((_req, _res, next) => {
    next(
      new ApiHttpError(
        501,
        "NOT_IMPLEMENTED",
        `Module '${moduleName}' business endpoints are scheduled in upcoming implementation slices.`,
      ),
    );
  });

  return {
    name: moduleName,
    basePath,
    responsibility,
    router,
  };
}
