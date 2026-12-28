import { Router } from "express";
import {
  createOrganizationDomainSchema,
  createOrganizationSchema,
  PERMISSIONS,
  updateOrganizationDomainSchema,
  updateOrganizationSchema,
  uploadImageAssetSchema,
  verifyOrganizationDomainSchema,
} from "@bolxolve/contracts";
import {
  authenticateSession,
  requireCsrf,
  requirePermission,
  requireScope,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";
import type { PlatformModuleDefinition } from "../_shared/create-stub-module.js";
import {
  createOrganizationDomain,
  deleteOrganizationDomain,
  listOrganizationDomains,
  regenerateOrganizationDomainToken,
  updateOrganizationDomain,
  verifyOrganizationDomain,
} from "../platform/platform.service.js";
import {
  createOrganization,
  getOrganizationBranchActivity,
  getOrganizationBranchControlDetail,
  getOrganizationById,
  getOrganizationControlDirectory,
  getOrganizationOwnerOverview,
  listOrganizations,
  updateOrganization,
  uploadOrganizationLogo,
} from "./organizations.service.js";

const router = Router();

router.use(authenticateSession, requireCsrf);

router.get(
  "/",
  requirePermission(PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW, PERMISSIONS.ORGANIZATION_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
      const pageSize = typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;
      const search = typeof req.query.search === "string" ? req.query.search : undefined;
      const status = typeof req.query.status === "string" ? req.query.status : undefined;
      const result = await listOrganizations(authReq.auth!.account, {
        ...(Number.isFinite(page) ? { page } : {}),
        ...(Number.isFinite(pageSize) ? { pageSize } : {}),
        ...(search ? { search } : {}),
        ...(status ? { status } : {}),
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/",
  requireScope("PLATFORM"),
  requirePermission(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = createOrganizationSchema.parse(req.body);
      const created = await createOrganization(input, authReq.auth!.account);
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/:id/owner-overview",
  requirePermission(PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW, PERMISSIONS.ORGANIZATION_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const overview = await getOrganizationOwnerOverview(
        authReq.auth!.account,
        String(req.params.id),
      );
      res.status(200).json(overview);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/:id",
  requirePermission(PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW, PERMISSIONS.ORGANIZATION_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const organization = await getOrganizationById(authReq.auth!.account, String(req.params.id));
      res.status(200).json({ organization });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/:id/control-directory",
  requirePermission(PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW, PERMISSIONS.ORGANIZATION_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const directory = await getOrganizationControlDirectory(
        authReq.auth!.account,
        String(req.params.id),
      );
      res.status(200).json(directory);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/:id/branches/:branchId/detail",
  requirePermission(PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW, PERMISSIONS.ORGANIZATION_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const detail = await getOrganizationBranchControlDetail(
        authReq.auth!.account,
        String(req.params.id),
        String(req.params.branchId),
      );
      res.status(200).json(detail);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/:id/branch-activity",
  requirePermission(PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW, PERMISSIONS.ORGANIZATION_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
      const pageSize =
        typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;
      const data = await getOrganizationBranchActivity(
        authReq.auth!.account,
        String(req.params.id),
        {
          branchId: typeof req.query.branchId === "string" ? req.query.branchId : undefined,
          search: typeof req.query.search === "string" ? req.query.search : undefined,
          ...(Number.isFinite(page) ? { page } : {}),
          ...(Number.isFinite(pageSize) ? { pageSize } : {}),
        },
      );
      res.status(200).json(data);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/:id/domains",
  requirePermission(
    PERMISSIONS.PLATFORM_DOMAINS_MANAGE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW,
    PERMISSIONS.DOMAINS_VIEW,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const data = await listOrganizationDomains(authReq.auth!.account, String(req.params.id));
      res.status(200).json(data);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/:id/domains",
  requirePermission(
    PERMISSIONS.PLATFORM_DOMAINS_MANAGE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = createOrganizationDomainSchema.parse(req.body);
      const created = await createOrganizationDomain(
        authReq.auth!.account,
        String(req.params.id),
        input,
        req.ip,
      );
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/:id/domains/:domainId/verify",
  requirePermission(
    PERMISSIONS.PLATFORM_DOMAINS_MANAGE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = verifyOrganizationDomainSchema.parse(req.body ?? {});
      const result = await verifyOrganizationDomain(
        authReq.auth!.account,
        String(req.params.id),
        String(req.params.domainId),
        input,
        req.ip,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/:id/domains/:domainId/regenerate-token",
  requirePermission(
    PERMISSIONS.PLATFORM_DOMAINS_MANAGE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const result = await regenerateOrganizationDomainToken(
        authReq.auth!.account,
        String(req.params.id),
        String(req.params.domainId),
        req.ip,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/:id/domains/:domainId",
  requirePermission(
    PERMISSIONS.PLATFORM_DOMAINS_MANAGE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = updateOrganizationDomainSchema.parse(req.body);
      const domain = await updateOrganizationDomain(
        authReq.auth!.account,
        String(req.params.id),
        String(req.params.domainId),
        input,
        req.ip,
      );
      res.status(200).json({ domain });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/:id/domains/:domainId",
  requirePermission(
    PERMISSIONS.PLATFORM_DOMAINS_MANAGE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const result = await deleteOrganizationDomain(
        authReq.auth!.account,
        String(req.params.id),
        String(req.params.domainId),
        req.ip,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/:id/logo",
  requirePermission(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE, PERMISSIONS.ORGANIZATION_UPDATE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = uploadImageAssetSchema.parse(req.body);
      const result = await uploadOrganizationLogo(
        authReq.auth!.account,
        String(req.params.id),
        input,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/:id",
  requirePermission(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE, PERMISSIONS.ORGANIZATION_UPDATE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = updateOrganizationSchema.parse(req.body);
      const organization = await updateOrganization(
        authReq.auth!.account,
        String(req.params.id),
        input,
      );
      res.status(200).json({ organization });
    } catch (error) {
      next(error);
    }
  },
);

export const organizationsModule: PlatformModuleDefinition = {
  name: "organizations",
  basePath: "/organizations",
  responsibility: "Organization profiles, owner provisioning and tenant branding",
  router,
};
