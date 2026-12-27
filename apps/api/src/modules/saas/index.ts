import { Router } from "express";
import {
  confirmTermPaymentSchema,
  decideWithdrawalCreditSchema,
  endPricingAgreementSchema,
  failTermPaymentSchema,
  initiateCombinedOrgPaymentSchema,
  initiateTermPaymentSchema,
  issueBillingCreditSchema,
  PERMISSIONS,
  requestWithdrawalCreditSchema,
  setPlatformPricingSchema,
  updateBillingProfileSchema,
  updatePeriodAccessSchema,
  upsertOrganizationPricingSchema,
} from "@bolxolve/contracts";
import {
  authenticateSession,
  requireCsrf,
  requirePermission,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";
import type { PlatformModuleDefinition } from "../_shared/create-stub-module.js";
import { webhookRateLimiter } from "../../security/rate-limit.js";
import {
  confirmTermPayment,
  decideWithdrawalCreditRequest,
  endOrganizationPricingAgreement,
  failTermPayment,
  getBillingDocumentById,
  getOrganizationBillingOverview,
  getOrganizationBillingProfile,
  getPlatformPricingOverview,
  initiateCombinedOrgPayment,
  initiateTermPayment,
  issueBillingCredit,
  listPlatformOrganizationsBilling,
  processGatewayWebhook,
  requestWithdrawalCredit,
  setStandardPlatformPricing,
  updatePeriodAccessSettings,
  upsertOrganizationBillingProfile,
  upsertOrganizationPricingAgreement,
} from "./billing.service.js";
import { listPaymentProviderAdapters } from "./payment-gateway.adapter.js";
import { recordPlatformAudit } from "../platform/audit.service.js";

const router = Router();

// Gateway-agnostic webhook ingestion route (provider signature verified per adapter, no browser cookie CSRF)
router.post("/webhooks/:provider", async (req, res, next) => {
  try {
    webhookRateLimiter.assertAllowed(
      `${req.ip || "unknown"}:${String(req.params.provider)}`,
      120,
      60 * 1000,
      "Too many webhook requests.",
    );
    const result = await processGatewayWebhook(
      String(req.params.provider),
      req.headers as Record<string, string | string[] | undefined>,
      req.body,
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});

// All interactive SaaS billing routes require authenticated session + CSRF
router.use(authenticateSession, requireCsrf);

router.get("/payment-providers", (_req, res) => {
  res.status(200).json({ providers: listPaymentProviderAdapters() });
});

// Platform Super Admin Pricing & Credits
router.get(
  "/platform/pricing",
  requirePermission(PERMISSIONS.PLATFORM_BILLING_VIEW, PERMISSIONS.PLATFORM_BILLING_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const result = await getPlatformPricingOverview(authReq.auth!.account);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/platform/pricing/standard",
  requirePermission(PERMISSIONS.PLATFORM_BILLING_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = setPlatformPricingSchema.parse(req.body);
      const rate = await setStandardPlatformPricing(authReq.auth!.account, input);
      await recordPlatformAudit({
        actorAccountId: authReq.auth!.account.id,
        actorUsername: authReq.auth!.account.username,
        actionType: "PLATFORM_RATE_PUBLISHED",
        severity: "WARNING",
        targetType: "PLATFORM_PRICING_RATE",
        targetId: rate.id,
        summary: `Published standard term rate ${Number(rate.unitAmountMinor) / 100} NGN`,
        ipAddress: req.ip,
      });
      res.status(201).json({ standardRate: rate });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/platform/pricing/agreements",
  requirePermission(PERMISSIONS.PLATFORM_BILLING_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = upsertOrganizationPricingSchema.parse(req.body);
      const agreement = await upsertOrganizationPricingAgreement(authReq.auth!.account, input);
      await recordPlatformAudit({
        actorAccountId: authReq.auth!.account.id,
        actorUsername: authReq.auth!.account.username,
        organizationId: input.organizationId,
        actionType: "PRIVATE_AGREEMENT_SAVED",
        severity: "INFO",
        targetType: "ORG_PRICING_AGREEMENT",
        targetId: agreement.id,
        summary: `Set private per-student rate for organization (${Number(agreement.customUnitMinor ?? 0) / 100} NGN)`,
        ipAddress: req.ip,
      });
      res.status(201).json({ agreement });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/platform/pricing/agreements/:agreementId/end",
  requirePermission(PERMISSIONS.PLATFORM_BILLING_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = endPricingAgreementSchema.parse(req.body);
      const agreement = await endOrganizationPricingAgreement(
        authReq.auth!.account,
        String(req.params.agreementId),
        input.endReason,
      );
      res.status(200).json({ agreement });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/platform/organizations-billing",
  requirePermission(PERMISSIONS.PLATFORM_BILLING_VIEW, PERMISSIONS.PLATFORM_BILLING_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const result = await listPlatformOrganizationsBilling(authReq.auth!.account);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/platform/revenue-details",
  requirePermission(PERMISSIONS.PLATFORM_BILLING_VIEW, PERMISSIONS.PLATFORM_BILLING_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const organizationId =
        typeof req.query.organizationId === "string" ? req.query.organizationId : undefined;
      const paymentStatus =
        typeof req.query.paymentStatus === "string" ? req.query.paymentStatus : undefined;
      const termSearch =
        typeof req.query.term === "string" ? req.query.term : undefined;
      const from = typeof req.query.from === "string" ? req.query.from : undefined;
      const to = typeof req.query.to === "string" ? req.query.to : undefined;
      const { getPlatformRevenueDetails } = await import("./billing.service.js");
      const result = await getPlatformRevenueDetails(authReq.auth!.account, {
        organizationId,
        paymentStatus,
        termSearch,
        from,
        to,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/platform/organizations/:organizationId/billing",
  requirePermission(PERMISSIONS.PLATFORM_BILLING_VIEW, PERMISSIONS.PLATFORM_BILLING_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const result = await getOrganizationBillingOverview(
        authReq.auth!.account,
        String(req.params.organizationId),
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/platform/credits",
  requirePermission(PERMISSIONS.PLATFORM_BILLING_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = issueBillingCreditSchema.parse(req.body);
      const result = await issueBillingCredit(authReq.auth!.account, input);
      await recordPlatformAudit({
        actorAccountId: authReq.auth!.account.id,
        actorUsername: authReq.auth!.account.username,
        organizationId: input.organizationId,
        branchId: input.branchId ?? null,
        actionType: "BILLING_CREDIT_ISSUED",
        severity: "WARNING",
        targetType: "BILLING_CREDIT",
        summary: `Issued manual billing credit of ${(input.amountMinor / 100).toFixed(2)} NGN (${input.reason})`,
        ipAddress: req.ip,
      });
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/platform/payments/:paymentId/confirm",
  requirePermission(PERMISSIONS.PLATFORM_BILLING_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = confirmTermPaymentSchema.parse(req.body);
      const result = await confirmTermPayment(
        authReq.auth!.account,
        String(req.params.paymentId),
        input,
      );
      await recordPlatformAudit({
        actorAccountId: authReq.auth!.account.id,
        actorUsername: authReq.auth!.account.username,
        actionType: "PAYMENT_CONFIRMED",
        severity: "INFO",
        targetType: "TERM_BILLING_PAYMENT",
        targetId: String(req.params.paymentId),
        summary: `Confirmed verified payment settlement (${input.verifiedEvidenceReference})`,
        ipAddress: req.ip,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/platform/payments/:paymentId/fail",
  requirePermission(PERMISSIONS.PLATFORM_BILLING_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = failTermPaymentSchema.parse(req.body);
      const result = await failTermPayment(
        authReq.auth!.account,
        String(req.params.paymentId),
        input.failureReason,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/platform/periods/:periodId/access",
  requirePermission(PERMISSIONS.PLATFORM_BILLING_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = updatePeriodAccessSchema.parse(req.body);
      const result = await updatePeriodAccessSettings(
        authReq.auth!.account,
        String(req.params.periodId),
        input,
      );
      await recordPlatformAudit({
        actorAccountId: authReq.auth!.account.id,
        actorUsername: authReq.auth!.account.username,
        organizationId: result.period.organizationId,
        actionType: "BILLING_PERIOD_LIFECYCLE_UPDATED",
        severity: input.restrictAccess || input.simulationPreset === "SIMULATE_OVERDUE_RESTRICT" ? "WARNING" : "INFO",
        targetType: "ORGANIZATION_BILLING_PERIOD",
        targetId: result.period.id,
        summary: `Updated billing period ${result.period.displayName} (${result.period.status}${result.period.accessRestrictedAt ? " · RESTRICTED" : ""})`,
        ipAddress: req.ip,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/platform/credit-requests/:requestId/decide",
  requirePermission(PERMISSIONS.PLATFORM_BILLING_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = decideWithdrawalCreditSchema.parse(req.body);
      const result = await decideWithdrawalCreditRequest(
        authReq.auth!.account,
        String(req.params.requestId),
        input,
      );
      await recordPlatformAudit({
        actorAccountId: authReq.auth!.account.id,
        actorUsername: authReq.auth!.account.username,
        organizationId: result.request.organizationId,
        actionType:
          input.decision === "APPROVE"
            ? "WITHDRAWAL_CREDIT_APPROVED"
            : "WITHDRAWAL_CREDIT_DECLINED",
        severity: "INFO",
        targetType: "BILLING_CREDIT_REQUEST",
        targetId: result.request.id,
        summary: `${input.decision === "APPROVE" ? "Approved" : "Declined"} withdrawal credit request (${result.request.decisionNote ?? result.request.reason})`,
        ipAddress: req.ip,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/org/billing/credit-requests",
  requirePermission(PERMISSIONS.SUBSCRIPTION_MANAGE, PERMISSIONS.PLATFORM_BILLING_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = requestWithdrawalCreditSchema.parse(req.body);
      const result = await requestWithdrawalCredit(authReq.auth!.account, input);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

// Organization Billing & Invoices
router.get(
  "/billing-profile",
  requirePermission(
    PERMISSIONS.BILLING_PROFILE_VIEW,
    PERMISSIONS.PLATFORM_BILLING_VIEW,
    PERMISSIONS.PLATFORM_BILLING_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const orgId =
        typeof req.query.organizationId === "string" ? req.query.organizationId : undefined;
      const result = await getOrganizationBillingProfile(authReq.auth!.account, orgId);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/billing-profile",
  requirePermission(PERMISSIONS.BILLING_PROFILE_UPDATE, PERMISSIONS.PLATFORM_BILLING_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = updateBillingProfileSchema.parse(req.body);
      const orgId =
        typeof req.query.organizationId === "string" ? req.query.organizationId : undefined;
      const result = await upsertOrganizationBillingProfile(authReq.auth!.account, input, orgId);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/org/billing",
  requirePermission(PERMISSIONS.SUBSCRIPTION_VIEW, PERMISSIONS.INVOICES_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const result = await getOrganizationBillingOverview(authReq.auth!.account);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/org/billing/periods/:periodId/invoices",
  requirePermission(
    PERMISSIONS.INVOICES_VIEW,
    PERMISSIONS.SUBSCRIPTION_MANAGE,
    PERMISSIONS.PLATFORM_BILLING_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const docType =
        req.body && req.body.documentType === "STATEMENT_SNAPSHOT"
          ? "STATEMENT_SNAPSHOT"
          : "INVOICE";
      const { issueBillingStatementDocument } = await import("./billing.service.js");
      const result = await issueBillingStatementDocument(
        authReq.auth!.account,
        String(req.params.periodId),
        docType,
      );
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/org/billing/documents/:documentId",
  requirePermission(
    PERMISSIONS.INVOICES_VIEW,
    PERMISSIONS.SUBSCRIPTION_VIEW,
    PERMISSIONS.PLATFORM_BILLING_VIEW,
    PERMISSIONS.PLATFORM_BILLING_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const result = await getBillingDocumentById(
        authReq.auth!.account,
        String(req.params.documentId),
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/org/billing/payments/initiate",
  requirePermission(PERMISSIONS.SUBSCRIPTION_MANAGE, PERMISSIONS.PLATFORM_BILLING_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = initiateCombinedOrgPaymentSchema.parse(req.body);
      const result = await initiateCombinedOrgPayment(authReq.auth!.account, input);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/org/billing/periods/:periodId/payments/initiate",
  requirePermission(PERMISSIONS.SUBSCRIPTION_MANAGE, PERMISSIONS.PLATFORM_BILLING_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = initiateTermPaymentSchema.parse(req.body);
      const result = await initiateTermPayment(
        authReq.auth!.account,
        String(req.params.periodId),
        input,
      );
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

export const saasModule: PlatformModuleDefinition = {
  name: "saas",
  basePath: "/saas",
  responsibility: "Per-student term pricing, private agreements, consolidated org billing & ledger",
  router,
};
