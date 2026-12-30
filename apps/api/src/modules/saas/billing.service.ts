import { createHash, randomUUID } from "node:crypto";
import { getPrismaClient, type Prisma } from "@bolxolve/database";
import {
  ERROR_CODES,
  type AuthAccountDto,
  type ConfirmTermPaymentDto,
  type InitiateCombinedOrgPaymentDto,
  type InitiateTermPaymentDto,
  type IssueBillingCreditDto,
  type SetPlatformPricingDto,
  type UpdateBillingProfileDto,
  type UpdatePeriodAccessDto,
  type UpsertOrganizationPricingDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { assertOrganizationAccess } from "../../security/tenant-guard.js";
import {
  getPaymentProviderAdapter,
  listPaymentProviderAdapters,
} from "./payment-gateway.adapter.js";

type DbTx = Prisma.TransactionClient;

function toMinorNumber(value: bigint | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return typeof value === "bigint" ? Number(value) : value;
}

function assertPlatformActor(actor: AuthAccountDto): void {
  if (actor.scopeType !== "PLATFORM") {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only authorized Platform Super Admin accounts may perform this billing operation",
    );
  }
}

export interface ResolvedUnitPricing {
  currencyCode: string;
  standardPricingRateId: string;
  standardUnitMinor: bigint;
  pricingAgreementId: string | null;
  discountMinor: bigint;
  netUnitMinor: bigint;
  pricingMode: "STANDARD" | "CUSTOM_UNIT_RATE" | "FIXED_DISCOUNT" | "PERCENTAGE_DISCOUNT";
  snapshot: Record<string, unknown>;
}

/**
 * Resolve effective per-student, per-term pricing strictly on the backend using integer minor units.
 * Returns null if no standard platform rate exists yet (so academic workflows remain non-blocking
 * until platform pricing is configured).
 */
export async function resolveApplicableUnitPricingTx(
  tx: DbTx,
  organizationId: string,
  asOf: Date = new Date(),
  preferredCurrency = "NGN",
): Promise<ResolvedUnitPricing | null> {
  const agreement = await tx.organizationPricingAgreement.findFirst({
    where: {
      organizationId,
      currencyCode: preferredCurrency,
      status: "ACTIVE",
      effectiveFrom: { lte: asOf },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOf } }],
    },
    orderBy: { effectiveFrom: "desc" },
  });

  const targetCurrency = agreement?.currencyCode ?? preferredCurrency;

  const standardRate = await tx.platformPricingRate.findFirst({
    where: {
      currencyCode: targetCurrency,
      status: "ACTIVE",
      effectiveFrom: { lte: asOf },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOf } }],
    },
    orderBy: { effectiveFrom: "desc" },
  });

  if (!standardRate && !agreement) {
    return null;
  }

  const standardUnitMinor = standardRate?.unitAmountMinor ?? 0n;

  if (!agreement) {
    if (!standardRate) return null;
    return {
      currencyCode: standardRate.currencyCode,
      standardPricingRateId: standardRate.id,
      standardUnitMinor,
      pricingAgreementId: null,
      discountMinor: 0n,
      netUnitMinor: standardUnitMinor,
      pricingMode: "STANDARD",
      snapshot: {
        mode: "STANDARD",
        currencyCode: standardRate.currencyCode,
        standardPricingRateId: standardRate.id,
        standardUnitMinor: Number(standardUnitMinor),
        discountMinor: 0,
        netUnitMinor: Number(standardUnitMinor),
        effectiveAt: asOf.toISOString(),
      },
    };
  }

  let netUnitMinor = standardUnitMinor;
  let discountMinor = 0n;

  if (agreement.pricingMode === "CUSTOM_UNIT_RATE") {
    netUnitMinor = agreement.customUnitMinor ?? 0n;
    discountMinor = standardUnitMinor > netUnitMinor ? standardUnitMinor - netUnitMinor : 0n;
  } else if (agreement.pricingMode === "FIXED_DISCOUNT") {
    const requestedDiscount = agreement.discountFixedMinor ?? 0n;
    discountMinor = requestedDiscount > standardUnitMinor ? standardUnitMinor : requestedDiscount;
    netUnitMinor = standardUnitMinor - discountMinor;
  } else if (agreement.pricingMode === "PERCENTAGE_DISCOUNT") {
    const bps = BigInt(agreement.discountBps ?? 0);
    // Integer half-up division on minor units (no floating point)
    discountMinor = (standardUnitMinor * bps + 5000n) / 10000n;
    if (discountMinor > standardUnitMinor) discountMinor = standardUnitMinor;
    netUnitMinor = standardUnitMinor - discountMinor;
  }

  return {
    currencyCode: targetCurrency,
    standardPricingRateId: standardRate?.id ?? agreement.id,
    standardUnitMinor,
    pricingAgreementId: agreement.id,
    discountMinor,
    netUnitMinor,
    pricingMode: agreement.pricingMode,
    snapshot: {
      mode: agreement.pricingMode,
      currencyCode: targetCurrency,
      standardPricingRateId: standardRate?.id ?? null,
      pricingAgreementId: agreement.id,
      standardUnitMinor: Number(standardUnitMinor),
      discountMinor: Number(discountMinor),
      netUnitMinor: Number(netUnitMinor),
      effectiveAt: asOf.toISOString(),
    },
  };
}

export function buildBillingPeriodCodeForTerm(
  sessionStartDate: Date,
  termSequence: number,
): string {
  const year = sessionStartDate.getUTCFullYear();
  return `${year}-T${termSequence}`;
}

function buildPeriodMetaFromTerm(sessionStartDate: Date, sessionName: string, termSequence: number) {
  return {
    periodCode: buildBillingPeriodCodeForTerm(sessionStartDate, termSequence),
    displayName: `Term ${termSequence} · ${sessionName}`,
    termSequence,
  };
}

export function computeTermBillingWindowDates(
  termStartDate: Date | undefined,
  termEndDate: Date | undefined,
  now = new Date(),
): { dueAt: Date | null; gracePeriodEndsAt: Date | null } {
  let dueAt: Date | null = null;
  let gracePeriodEndsAt: Date | null = null;
  if (termEndDate && termEndDate > now) {
    const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
    const candidateDue = new Date(termEndDate.getTime() - fourteenDaysMs);
    const floorDate = termStartDate && termStartDate > now ? termStartDate : now;
    dueAt = candidateDue > floorDate ? candidateDue : floorDate;
    gracePeriodEndsAt = termEndDate;
  } else if (termEndDate) {
    const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
    const candidateDue = new Date(termEndDate.getTime() - fourteenDaysMs);
    dueAt = termStartDate && candidateDue < termStartDate ? termStartDate : candidateDue;
    gracePeriodEndsAt = termEndDate;
  }
  return { dueAt, gracePeriodEndsAt };
}

function resolveExpectedWindowFromTerms(
  orgTerms: Array<{
    sequenceNumber: number;
    startDate: Date;
    endDate: Date;
    academicSession: { startDate: Date };
  }>,
  periodCode: string,
  termSequence: number | null,
  now = new Date(),
): { dueAt: Date | null; gracePeriodEndsAt: Date | null } | null {
  const matching = orgTerms.filter(
    (t) =>
      (termSequence === null || t.sequenceNumber === termSequence) &&
      buildBillingPeriodCodeForTerm(t.academicSession.startDate, t.sequenceNumber) === periodCode,
  );
  if (matching.length === 0) return null;
  let earliestStart = matching[0]!.startDate;
  let latestEnd = matching[0]!.endDate;
  for (const t of matching) {
    if (t.startDate < earliestStart) earliestStart = t.startDate;
    if (t.endDate > latestEnd) latestEnd = t.endDate;
  }
  return computeTermBillingWindowDates(earliestStart, latestEnd, now);
}

export async function ensureBillingPeriodForTermTx(
  tx: DbTx,
  organizationId: string,
  term: {
    academicSession: { name: string; startDate: Date };
    sequenceNumber: number;
    startDate?: Date;
    endDate?: Date;
  },
  currencyCode: string,
) {
  const meta = buildPeriodMetaFromTerm(
    term.academicSession.startDate,
    term.academicSession.name,
    term.sequenceNumber,
  );

  const existing = await tx.organizationBillingPeriod.findUnique({
    where: {
      organizationId_periodCode: {
        organizationId,
        periodCode: meta.periodCode,
      },
    },
  });
  if (existing) {
    return existing;
  }

  const { dueAt, gracePeriodEndsAt } = computeTermBillingWindowDates(
    term.startDate,
    term.endDate,
  );

  return tx.organizationBillingPeriod.create({
    data: {
      organizationId,
      periodCode: meta.periodCode,
      displayName: meta.displayName,
      termSequence: meta.termSequence,
      currencyCode,
      status: "OPEN",
      dueAt,
      gracePeriodEndsAt,
    },
  });
}

export async function syncBillingPeriodDatesForTermTx(
  tx: DbTx,
  organizationId: string,
  term: {
    academicSession: { name: string; startDate: Date };
    sequenceNumber: number;
    startDate?: Date;
    endDate?: Date;
  },
  options?: { allowResetLockedPeriod?: boolean },
) {
  const periodCode = buildBillingPeriodCodeForTerm(
    term.academicSession.startDate,
    term.sequenceNumber,
  );

  const existing = await tx.organizationBillingPeriod.findUnique({
    where: {
      organizationId_periodCode: {
        organizationId,
        periodCode,
      },
    },
  });
  if (!existing) {
    return null;
  }

  const now = new Date();
  const summary = await computePeriodLedgerSummaryTx(tx, existing.id);
  const hasDebt = summary.outstandingBalanceMinor > 0n;
  const isAlreadyGraceOrRestricted =
    existing.status === "GRACE_PERIOD" ||
    existing.status === "OVERDUE" ||
    existing.status === "SUSPENDED" ||
    Boolean(existing.accessRestrictedAt) ||
    (existing.dueAt !== null && now > existing.dueAt);

  // Prevent schools with active debt from dodging grace/overdue enforcement by moving term endDate
  if (hasDebt && isAlreadyGraceOrRestricted && !options?.allowResetLockedPeriod) {
    return existing;
  }

  const { dueAt, gracePeriodEndsAt } = computeTermBillingWindowDates(
    term.startDate,
    term.endDate,
    now,
  );

  await tx.organizationBillingPeriod.update({
    where: { id: existing.id },
    data: {
      dueAt,
      gracePeriodEndsAt,
      ...(options?.allowResetLockedPeriod &&
      existing.status !== "SUSPENDED" &&
      (!gracePeriodEndsAt || now <= gracePeriodEndsAt)
        ? {
            status: summary.paymentsTotalMinor > 0n ? "PARTIALLY_PAID" : "OPEN",
            accessRestrictedAt: null,
          }
        : {}),
    },
  });

  await recalculatePeriodStatusTx(tx, existing.id);
  return tx.organizationBillingPeriod.findUnique({ where: { id: existing.id } });
}

async function computePeriodLedgerSummaryTx(tx: DbTx, billingPeriodId: string) {
  const ledger = await tx.billingLedgerEntry.findMany({
    where: { organizationBillingPeriodId: billingPeriodId },
    select: { entryType: true, amountMinor: true },
  });

  let chargesTotalMinor = 0n;
  let creditsTotalMinor = 0n;
  let paymentsTotalMinor = 0n;

  for (const row of ledger) {
    if (
      row.entryType === "ENROLLMENT_CHARGE" ||
      row.entryType === "ADDITIONAL_ENROLLMENT_CHARGE"
    ) {
      chargesTotalMinor += row.amountMinor;
    } else if (row.entryType === "BILLING_CREDIT") {
      creditsTotalMinor += row.amountMinor;
    } else if (row.entryType === "PAYMENT_RECEIVED") {
      paymentsTotalMinor += row.amountMinor;
    } else if (row.entryType === "PAYMENT_REVERSAL" || row.entryType === "REFUND") {
      paymentsTotalMinor -= row.amountMinor;
    } else if (row.entryType === "CREDIT_APPLIED") {
      creditsTotalMinor += row.amountMinor;
    }
  }

  const netObligationMinor = chargesTotalMinor - creditsTotalMinor - paymentsTotalMinor;
  const outstandingBalanceMinor = netObligationMinor > 0n ? netObligationMinor : 0n;
  const availableCreditMinor = netObligationMinor < 0n ? -netObligationMinor : 0n;

  return {
    chargesTotalMinor,
    creditsTotalMinor,
    paymentsTotalMinor,
    outstandingBalanceMinor,
    availableCreditMinor,
  };
}

export async function recalculatePeriodStatusTx(tx: DbTx, billingPeriodId: string) {
  const period = await tx.organizationBillingPeriod.findUnique({
    where: { id: billingPeriodId },
  });
  if (!period) return null;

  const summary = await computePeriodLedgerSummaryTx(tx, billingPeriodId);
  const now = new Date();

  let nextStatus = period.status;
  let nextRestrictedAt = period.accessRestrictedAt;

  if (period.status !== "SUSPENDED") {
    if (summary.outstandingBalanceMinor === 0n && (summary.chargesTotalMinor > 0n || summary.paymentsTotalMinor > 0n)) {
      nextStatus = "PAID";
      nextRestrictedAt = null;
    } else if (summary.outstandingBalanceMinor > 0n) {
      if (period.gracePeriodEndsAt && now > period.gracePeriodEndsAt) {
        nextStatus = "OVERDUE";
        nextRestrictedAt = period.accessRestrictedAt ?? now;
      } else if (period.dueAt && now > period.dueAt) {
        nextStatus = "GRACE_PERIOD";
      } else if (summary.paymentsTotalMinor > 0n) {
        nextStatus = "PARTIALLY_PAID";
      } else {
        nextStatus = "OPEN";
      }
    }
  }

  const restrictedChanged =
    (nextRestrictedAt?.getTime() ?? null) !== (period.accessRestrictedAt?.getTime() ?? null);

  if (nextStatus !== period.status || restrictedChanged) {
    await tx.organizationBillingPeriod.update({
      where: { id: period.id },
      data: {
        status: nextStatus,
        accessRestrictedAt: nextRestrictedAt,
      },
    });
  }

  return { ...summary, status: nextStatus, accessRestrictedAt: nextRestrictedAt };
}

type LifecycleDb = DbTx | ReturnType<typeof getPrismaClient>;

export async function getOrganizationBillingLifecycleState(
  db: LifecycleDb,
  organizationId: string,
) {
  const [org, periods] = await Promise.all([
    db.schoolOrganization.findUnique({
      where: { id: organizationId },
      select: { id: true, name: true, status: true },
    }),
    db.organizationBillingPeriod.findMany({
      where: { organizationId },
      orderBy: [{ termSequence: "asc" }, { createdAt: "asc" }],
    }),
  ]);

  const now = new Date();
  let gracePeriodsCount = 0;
  let overdueOrRestrictedCount = 0;
  let totalOutstandingMinor = 0n;
  const gracePeriodNames: string[] = [];
  const restrictedPeriodNames: string[] = [];
  const blockedPeriodCodes: string[] = [];
  const periodLockDetails: Record<
    string,
    { periodCode: string; displayName: string; lockType: "GRACE_PERIOD" | "RESTRICTED" }
  > = {};

  for (const period of periods) {
    const ledger = await db.billingLedgerEntry.findMany({
      where: { organizationBillingPeriodId: period.id },
      select: { entryType: true, amountMinor: true },
    });
    let charges = 0n;
    let credits = 0n;
    let payments = 0n;
    for (const row of ledger) {
      if (row.entryType === "ENROLLMENT_CHARGE" || row.entryType === "ADDITIONAL_ENROLLMENT_CHARGE") {
        charges += row.amountMinor;
      } else if (row.entryType === "BILLING_CREDIT" || row.entryType === "CREDIT_APPLIED") {
        credits += row.amountMinor;
      } else if (row.entryType === "PAYMENT_RECEIVED") {
        payments += row.amountMinor;
      } else if (row.entryType === "PAYMENT_REVERSAL" || row.entryType === "REFUND") {
        payments -= row.amountMinor;
      }
    }
    const settled = credits + payments;
    const outstanding = charges > settled ? charges - settled : 0n;
    totalOutstandingMinor += outstanding;

    const isTimeOverdue =
      outstanding > 0n && period.gracePeriodEndsAt !== null && now > period.gracePeriodEndsAt;
    const isTimeGrace =
      outstanding > 0n && !isTimeOverdue && period.dueAt !== null && now > period.dueAt;

    const effectiveRestricted =
      period.status === "SUSPENDED" ||
      period.status === "OVERDUE" ||
      Boolean(period.accessRestrictedAt) ||
      isTimeOverdue;
    const effectiveGrace =
      !effectiveRestricted &&
      outstanding > 0n &&
      (period.status === "GRACE_PERIOD" || isTimeGrace);

    if (effectiveRestricted) {
      overdueOrRestrictedCount += 1;
      restrictedPeriodNames.push(period.displayName);
      blockedPeriodCodes.push(period.periodCode);
      periodLockDetails[period.periodCode] = {
        periodCode: period.periodCode,
        displayName: period.displayName,
        lockType: "RESTRICTED",
      };
    } else if (effectiveGrace) {
      gracePeriodsCount += 1;
      gracePeriodNames.push(period.displayName);
      blockedPeriodCodes.push(period.periodCode);
      periodLockDetails[period.periodCode] = {
        periodCode: period.periodCode,
        displayName: period.displayName,
        lockType: "GRACE_PERIOD",
      };
    }
  }

  const state: "OK" | "GRACE_PERIOD" | "RESTRICTED" =
    overdueOrRestrictedCount > 0 || org?.status === "SUSPENDED"
      ? "RESTRICTED"
      : gracePeriodsCount > 0
        ? "GRACE_PERIOD"
        : "OK";

  return {
    organizationName: org?.name ?? "School Organization",
    organizationSuspended: org?.status === "SUSPENDED",
    state,
    resultViewingBlocked: state === "GRACE_PERIOD" || state === "RESTRICTED",
    writeOperationsBlocked: state === "RESTRICTED",
    gracePeriodsCount,
    overdueOrRestrictedCount,
    gracePeriodNames,
    restrictedPeriodNames,
    blockedPeriodCodes,
    periodLockDetails,
    totalOutstandingMinor: toMinorNumber(totalOutstandingMinor),
  };
}

export interface ResultBillingScope {
  academicTermId?: string | null;
  academicTermIds?: string[];
  academicSessionId?: string | null;
}

export async function assertOrganizationResultAccessAllowed(
  db: LifecycleDb,
  organizationId: string,
  scope?: ResultBillingScope,
  options?: { audience?: "STAFF" | "STUDENT" },
) {
  const lifecycle = await getOrganizationBillingLifecycleState(db, organizationId);
  if (lifecycle.organizationSuspended) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.SUBSCRIPTION_SUSPENDED,
      options?.audience === "STUDENT"
        ? "Result access is currently restricted by your school administration. Please contact your school office for assistance."
        : `Result access is suspended for ${lifecycle.organizationName}. Please contact support.`,
    );
  }
  if (!lifecycle.resultViewingBlocked) return;

  const blockedSet = new Set(lifecycle.blockedPeriodCodes);
  const candidateTermIds = [
    ...(scope?.academicTermId ? [scope.academicTermId] : []),
    ...(scope?.academicTermIds ?? []),
  ];

  let affectedLabels: string[] = [];
  let hasGraceMatch = false;
  let hasRestrictedMatch = false;

  if (candidateTermIds.length > 0) {
    const terms = await db.academicTerm.findMany({
      where: { id: { in: [...new Set(candidateTermIds)] } },
      select: {
        id: true,
        sequenceNumber: true,
        academicSession: { select: { startDate: true } },
      },
    });
    for (const t of terms) {
      const code = buildBillingPeriodCodeForTerm(t.academicSession.startDate, t.sequenceNumber);
      if (blockedSet.has(code)) {
        const info = lifecycle.periodLockDetails[code];
        if (info) {
          affectedLabels.push(info.displayName);
          if (info.lockType === "RESTRICTED") hasRestrictedMatch = true;
          else hasGraceMatch = true;
        }
      }
    }
    if (affectedLabels.length === 0) {
      return;
    }
  } else if (scope?.academicSessionId) {
    const sessionTerms = await db.academicTerm.findMany({
      where: {
        academicSessionId: scope.academicSessionId,
        status: { in: ["ACTIVE", "COMPLETED"] },
      },
      select: {
        id: true,
        sequenceNumber: true,
        academicSession: { select: { startDate: true } },
      },
    });
    for (const t of sessionTerms) {
      const code = buildBillingPeriodCodeForTerm(t.academicSession.startDate, t.sequenceNumber);
      if (blockedSet.has(code)) {
        const info = lifecycle.periodLockDetails[code];
        if (info) {
          affectedLabels.push(info.displayName);
          if (info.lockType === "RESTRICTED") hasRestrictedMatch = true;
          else hasGraceMatch = true;
        }
      }
    }
    if (affectedLabels.length === 0) {
      return;
    }
  } else {
    affectedLabels =
      lifecycle.restrictedPeriodNames.length > 0
        ? lifecycle.restrictedPeriodNames
        : lifecycle.gracePeriodNames;
    hasRestrictedMatch = lifecycle.restrictedPeriodNames.length > 0;
    hasGraceMatch = !hasRestrictedMatch && lifecycle.gracePeriodNames.length > 0;
  }

  const affected = [...new Set(affectedLabels)].join(", ");
  if (options?.audience === "STUDENT") {
    throw new ApiHttpError(
      403,
      ERROR_CODES.SUBSCRIPTION_SUSPENDED,
      `Result access for ${affected || "this period"} is currently restricted by your school administration. Please contact your school office for assistance.`,
    );
  }
  throw new ApiHttpError(
    403,
    ERROR_CODES.SUBSCRIPTION_SUSPENDED,
    hasGraceMatch && !hasRestrictedMatch
      ? `Result publishing, report card downloads, and result viewing for ${affected} are paused for ${lifecycle.organizationName} during the billing grace period. Previously settled terms remain accessible.`
      : `Result publishing, report card downloads, and result viewing for ${affected || "this period"} are suspended for ${lifecycle.organizationName} due to overdue billing. Please settle the balance in Organization Billing.`,
  );
}

export async function assertOrganizationWriteOperationsAllowed(
  db: LifecycleDb,
  organizationId: string,
) {
  const lifecycle = await getOrganizationBillingLifecycleState(db, organizationId);
  if (!lifecycle.writeOperationsBlocked) return;

  const affected = lifecycle.restrictedPeriodNames.join(", ");
  throw new ApiHttpError(
    403,
    ERROR_CODES.SUBSCRIPTION_SUSPENDED,
    `New student admissions and term/session activations are locked for ${lifecycle.organizationName} due to overdue or restricted billing (${affected || "billing restriction"}). Please settle your balance in Organization Billing.`,
  );
}

/**
 * Authoritative idempotent enrollment charge synchronization for one (StudentEnrollment, AcademicTerm).
 * Uses UNIQUE(student_enrollment_id, academic_term_id) + UNIQUE(idempotency_key) so retries/races
 * never create duplicate charges.
 */
export async function syncEnrollmentChargeForTermTx(
  tx: DbTx,
  enrollmentId: string,
  academicTermId: string,
  actorAccountId: string | null,
): Promise<{ created: boolean; chargeId?: string }> {
  const enrollment = await tx.studentEnrollment.findUnique({
    where: { id: enrollmentId },
    include: {
      branch: { select: { id: true, organizationId: true, name: true } },
      student: { select: { firstName: true, lastName: true, admissionNumber: true } },
    },
  });
  if (!enrollment || enrollment.status !== "ACTIVE") {
    return { created: false };
  }

  const term = await tx.academicTerm.findFirst({
    where: {
      id: academicTermId,
      branchId: enrollment.branchId,
      academicSessionId: enrollment.academicSessionId,
    },
    include: {
      academicSession: { select: { name: true, startDate: true } },
    },
  });
  if (!term || (term.status !== "ACTIVE" && term.status !== "COMPLETED")) {
    return { created: false };
  }

  // Enrollment must have occurred on or before the term ends to count as registered for that term
  if (enrollment.enrollmentDate > term.endDate) {
    return { created: false };
  }

  const existingCharge = await tx.termEnrollmentCharge.findUnique({
    where: {
      studentEnrollmentId_academicTermId: {
        studentEnrollmentId: enrollment.id,
        academicTermId: term.id,
      },
    },
  });
  if (existingCharge) {
    if (existingCharge.status === "FULLY_CREDITED") {
      const autoCredit = await tx.billingLedgerEntry.findFirst({
        where: {
          termEnrollmentChargeId: existingCharge.id,
          entryType: "BILLING_CREDIT",
          idempotencyKey: { startsWith: "auto-withdraw-credit:" },
        },
        select: { id: true },
      });
      if (autoCredit) {
        const priorReinstates = await tx.billingLedgerEntry.count({
          where: {
            termEnrollmentChargeId: existingCharge.id,
            idempotencyKey: { startsWith: "reinstate-charge:" },
          },
        });
        await tx.termEnrollmentCharge.update({
          where: { id: existingCharge.id },
          data: { status: "ACTIVE" },
        });
        await tx.billingLedgerEntry.create({
          data: {
            organizationId: existingCharge.organizationId,
            branchId: existingCharge.branchId,
            organizationBillingPeriodId: existingCharge.organizationBillingPeriodId,
            academicTermId: existingCharge.academicTermId,
            termEnrollmentChargeId: existingCharge.id,
            entryType: "ADDITIONAL_ENROLLMENT_CHARGE",
            amountMinor: existingCharge.netAmountMinor,
            currencyCode: existingCharge.currencyCode,
            description: `Reinstated enrollment charge for ${enrollment.student.firstName} ${enrollment.student.lastName} (${enrollment.student.admissionNumber}) · ${enrollment.branch.name} (${term.name})`,
            sourceReference: `REINSTATE:${enrollment.id}`,
            idempotencyKey: `reinstate-charge:${existingCharge.id}:${priorReinstates + 1}`,
            actorAccountId,
          },
        });
        await recalculatePeriodStatusTx(tx, existingCharge.organizationBillingPeriodId);
        return { created: true, chargeId: existingCharge.id };
      }
    }
    return { created: false, chargeId: existingCharge.id };
  }

  const pricing = await resolveApplicableUnitPricingTx(
    tx,
    enrollment.branch.organizationId,
    new Date(),
  );
  if (!pricing) {
    return { created: false };
  }

  const billingPeriod = await ensureBillingPeriodForTermTx(
    tx,
    enrollment.branch.organizationId,
    term,
    pricing.currencyCode,
  );

  // Determine whether prior financial activity (documents or payments) already existed in this period
  const priorActivityCount =
    (await tx.termBillingDocument.count({
      where: { organizationBillingPeriodId: billingPeriod.id },
    })) +
    (await tx.termBillingPayment.count({
      where: { organizationBillingPeriodId: billingPeriod.id, status: "SUCCESS" },
    }));

  const entryType =
    priorActivityCount > 0 ? "ADDITIONAL_ENROLLMENT_CHARGE" : "ENROLLMENT_CHARGE";

  const standardRateRow = await tx.platformPricingRate.findUnique({
    where: { id: pricing.standardPricingRateId },
    select: { id: true },
  });

  const charge = await tx.termEnrollmentCharge.create({
    data: {
      organizationId: enrollment.branch.organizationId,
      branchId: enrollment.branchId,
      organizationBillingPeriodId: billingPeriod.id,
      academicTermId: term.id,
      studentEnrollmentId: enrollment.id,
      standardPricingRateId: standardRateRow ? standardRateRow.id : null,
      pricingAgreementId: pricing.pricingAgreementId,
      currencyCode: pricing.currencyCode,
      standardUnitMinor: pricing.standardUnitMinor,
      discountMinor: pricing.discountMinor,
      netAmountMinor: pricing.netUnitMinor,
      status: "ACTIVE",
      pricingSnapshotJson: pricing.snapshot as Prisma.InputJsonValue,
    },
  });

  const ledgerIdempotencyKey = `charge:${enrollment.id}:${term.id}`;
  await tx.billingLedgerEntry.create({
    data: {
      organizationId: enrollment.branch.organizationId,
      branchId: enrollment.branchId,
      organizationBillingPeriodId: billingPeriod.id,
      academicTermId: term.id,
      termEnrollmentChargeId: charge.id,
      entryType,
      amountMinor: pricing.netUnitMinor,
      currencyCode: pricing.currencyCode,
      description: `${
        entryType === "ADDITIONAL_ENROLLMENT_CHARGE" ? "Additional enrollment" : "Term enrollment"
      } charge for ${enrollment.student.firstName} ${enrollment.student.lastName} (${enrollment.student.admissionNumber}) · ${enrollment.branch.name} (${term.name})`,
      sourceReference: `ENROLLMENT:${enrollment.id}`,
      idempotencyKey: ledgerIdempotencyKey,
      actorAccountId,
    },
  });

  await recalculatePeriodStatusTx(tx, billingPeriod.id);
  return { created: true, chargeId: charge.id };
}

export async function syncAllActiveTermsForEnrollmentTx(
  tx: DbTx,
  enrollmentId: string,
  actorAccountId: string | null,
): Promise<number> {
  const enrollment = await tx.studentEnrollment.findUnique({
    where: { id: enrollmentId },
    select: { id: true, branchId: true, academicSessionId: true, enrollmentDate: true, status: true },
  });
  if (!enrollment || enrollment.status !== "ACTIVE") {
    return 0;
  }

  const eligibleTerms = await tx.academicTerm.findMany({
    where: {
      branchId: enrollment.branchId,
      academicSessionId: enrollment.academicSessionId,
      status: { in: ["ACTIVE", "COMPLETED"] },
      endDate: { gte: enrollment.enrollmentDate },
    },
    select: { id: true },
    orderBy: { sequenceNumber: "asc" },
  });

  let createdCount = 0;
  for (const term of eligibleTerms) {
    const res = await syncEnrollmentChargeForTermTx(tx, enrollment.id, term.id, actorAccountId);
    if (res.created) createdCount += 1;
  }
  return createdCount;
}

export async function syncActiveEnrollmentsForTermTx(
  tx: DbTx,
  academicTermId: string,
  actorAccountId: string | null,
): Promise<number> {
  const term = await tx.academicTerm.findUnique({
    where: { id: academicTermId },
    select: { id: true, branchId: true, academicSessionId: true, endDate: true, status: true },
  });
  if (!term || (term.status !== "ACTIVE" && term.status !== "COMPLETED")) {
    return 0;
  }

  const enrollments = await tx.studentEnrollment.findMany({
    where: {
      branchId: term.branchId,
      academicSessionId: term.academicSessionId,
      status: "ACTIVE",
      enrollmentDate: { lte: term.endDate },
    },
    select: { id: true },
  });

  let createdCount = 0;
  for (const enrollment of enrollments) {
    const res = await syncEnrollmentChargeForTermTx(tx, enrollment.id, term.id, actorAccountId);
    if (res.created) createdCount += 1;
  }
  return createdCount;
}

export async function getPlatformPricingOverview(actor: AuthAccountDto) {
  assertPlatformActor(actor);
  const prisma = getPrismaClient();

  const [standardRates, agreements, organizations] = await Promise.all([
    prisma.platformPricingRate.findMany({
      include: {
        createdBy: { select: { id: true, username: true, fullName: true } },
        endedBy: { select: { id: true, username: true, fullName: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.organizationPricingAgreement.findMany({
      include: {
        organization: { select: { id: true, name: true, slug: true } },
        createdBy: { select: { id: true, username: true, fullName: true } },
        updatedBy: { select: { id: true, username: true, fullName: true } },
        endedBy: { select: { id: true, username: true, fullName: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.schoolOrganization.findMany({
      select: { id: true, name: true, slug: true, status: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return {
    standardRates: standardRates.map((r) => ({
      ...r,
      unitAmountMinor: toMinorNumber(r.unitAmountMinor),
    })),
    agreements: agreements.map((a) => ({
      ...a,
      customUnitMinor: a.customUnitMinor !== null ? toMinorNumber(a.customUnitMinor) : null,
      discountFixedMinor:
        a.discountFixedMinor !== null ? toMinorNumber(a.discountFixedMinor) : null,
    })),
    organizations,
  };
}

export async function setStandardPlatformPricing(
  actor: AuthAccountDto,
  input: SetPlatformPricingDto,
) {
  assertPlatformActor(actor);
  const prisma = getPrismaClient();
  const effectiveFrom = input.effectiveFrom ? new Date(input.effectiveFrom) : new Date();

  const rate = await prisma.$transaction(async (tx) => {
    await tx.platformPricingRate.updateMany({
      where: { currencyCode: input.currencyCode, status: "ACTIVE" },
      data: {
        status: "SUPERSEDED",
        effectiveTo: effectiveFrom,
        endedByAccountId: actor.id,
        endedAt: new Date(),
        endReason: "Superseded by updated standard platform rate",
      },
    });

    return tx.platformPricingRate.create({
      data: {
        currencyCode: input.currencyCode,
        unitAmountMinor: BigInt(input.unitAmountMinor),
        effectiveFrom,
        status: "ACTIVE",
        notes: input.notes ?? null,
        createdByAccountId: actor.id,
      },
    });
  });

  return {
    ...rate,
    unitAmountMinor: toMinorNumber(rate.unitAmountMinor),
  };
}

export async function upsertOrganizationPricingAgreement(
  actor: AuthAccountDto,
  input: UpsertOrganizationPricingDto,
) {
  assertPlatformActor(actor);
  const prisma = getPrismaClient();
  const effectiveFrom = input.effectiveFrom ? new Date(input.effectiveFrom) : new Date();
  const effectiveTo = input.effectiveTo ? new Date(input.effectiveTo) : null;

  if (effectiveTo && effectiveTo < effectiveFrom) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "effectiveTo must be on or after effectiveFrom",
    );
  }

  const org = await prisma.schoolOrganization.findUnique({
    where: { id: input.organizationId },
    select: { id: true },
  });
  if (!org) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Organization not found");
  }

  const created = await prisma.$transaction(async (tx) => {
    await tx.organizationPricingAgreement.updateMany({
      where: {
        organizationId: input.organizationId,
        currencyCode: input.currencyCode,
        status: "ACTIVE",
      },
      data: {
        status: "SUPERSEDED",
        effectiveTo: effectiveFrom,
        updatedByAccountId: actor.id,
        endedByAccountId: actor.id,
        endedAt: new Date(),
        endReason: "Superseded by revised organization pricing agreement",
      },
    });

    return tx.organizationPricingAgreement.create({
      data: {
        organizationId: input.organizationId,
        pricingMode: input.pricingMode,
        currencyCode: input.currencyCode,
        customUnitMinor:
          input.pricingMode === "CUSTOM_UNIT_RATE" && input.customUnitMinor !== null && input.customUnitMinor !== undefined
            ? BigInt(input.customUnitMinor)
            : null,
        discountFixedMinor:
          input.pricingMode === "FIXED_DISCOUNT" && input.discountFixedMinor !== null && input.discountFixedMinor !== undefined
            ? BigInt(input.discountFixedMinor)
            : null,
        discountBps:
          input.pricingMode === "PERCENTAGE_DISCOUNT" ? (input.discountBps ?? null) : null,
        effectiveFrom,
        effectiveTo,
        status: "ACTIVE",
        internalNotes: input.internalNotes ?? null,
        createdByAccountId: actor.id,
      },
      include: {
        organization: { select: { id: true, name: true, slug: true } },
      },
    });
  });

  return {
    ...created,
    customUnitMinor:
      created.customUnitMinor !== null ? toMinorNumber(created.customUnitMinor) : null,
    discountFixedMinor:
      created.discountFixedMinor !== null ? toMinorNumber(created.discountFixedMinor) : null,
  };
}

export async function endOrganizationPricingAgreement(
  actor: AuthAccountDto,
  agreementId: string,
  endReason: string,
) {
  assertPlatformActor(actor);
  const prisma = getPrismaClient();

  const existing = await prisma.organizationPricingAgreement.findUnique({
    where: { id: agreementId },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Pricing agreement not found");
  }
  if (existing.status !== "ACTIVE") {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      "Only ACTIVE pricing agreements can be ended",
    );
  }

  const updated = await prisma.organizationPricingAgreement.update({
    where: { id: agreementId },
    data: {
      status: "ENDED",
      effectiveTo: new Date(),
      endedAt: new Date(),
      endedByAccountId: actor.id,
      updatedByAccountId: actor.id,
      endReason,
    },
  });

  return {
    ...updated,
    customUnitMinor:
      updated.customUnitMinor !== null ? toMinorNumber(updated.customUnitMinor) : null,
    discountFixedMinor:
      updated.discountFixedMinor !== null ? toMinorNumber(updated.discountFixedMinor) : null,
  };
}

export async function getOrganizationBillingProfile(
  actor: AuthAccountDto,
  requestedOrgId?: string,
) {
  const organizationId =
    actor.scopeType === "PLATFORM" ? requestedOrgId : (actor.organizationId ?? undefined);
  if (!organizationId) {
    throw new ApiHttpError(400, ERROR_CODES.VALIDATION_ERROR, "organizationId is required");
  }
  assertOrganizationAccess(actor, organizationId);

  const prisma = getPrismaClient();
  const profile = await prisma.organizationBillingProfile.findUnique({
    where: { organizationId },
  });
  return { profile };
}

export async function upsertOrganizationBillingProfile(
  actor: AuthAccountDto,
  input: UpdateBillingProfileDto,
  requestedOrgId?: string,
) {
  const organizationId =
    actor.scopeType === "PLATFORM" ? requestedOrgId : (actor.organizationId ?? undefined);
  if (!organizationId) {
    throw new ApiHttpError(400, ERROR_CODES.VALIDATION_ERROR, "organizationId is required");
  }
  assertOrganizationAccess(actor, organizationId);

  const prisma = getPrismaClient();
  const profile = await prisma.organizationBillingProfile.upsert({
    where: { organizationId },
    create: {
      organizationId,
      billingName: input.billingName,
      billingEmail: input.billingEmail ?? null,
      billingPhone: input.billingPhone ?? null,
      streetAddress: input.streetAddress ?? null,
      addressLine2: input.addressLine2 ?? null,
      city: input.city ?? null,
      stateOrRegion: input.stateOrRegion ?? null,
      postalCode: input.postalCode ?? null,
      countryCode: input.countryCode,
      taxIdentificationNumber: input.taxIdentificationNumber ?? null,
    },
    update: {
      billingName: input.billingName,
      billingEmail: input.billingEmail ?? null,
      billingPhone: input.billingPhone ?? null,
      streetAddress: input.streetAddress ?? null,
      addressLine2: input.addressLine2 ?? null,
      city: input.city ?? null,
      stateOrRegion: input.stateOrRegion ?? null,
      postalCode: input.postalCode ?? null,
      countryCode: input.countryCode,
      taxIdentificationNumber: input.taxIdentificationNumber ?? null,
    },
  });

  return { profile };
}

async function buildPeriodStatementSnapshotTx(tx: DbTx, periodId: string) {
  const period = await tx.organizationBillingPeriod.findUnique({
    where: { id: periodId },
    include: {
      organization: { select: { id: true, name: true, slug: true } },
    },
  });
  if (!period) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Billing period not found");
  }

  const [charges, summary, billingProfile] = await Promise.all([
    tx.termEnrollmentCharge.findMany({
      where: { organizationBillingPeriodId: period.id },
      include: {
        branch: { select: { id: true, name: true, code: true } },
        academicTerm: { select: { id: true, name: true, sequenceNumber: true } },
        studentEnrollment: { select: { id: true, status: true } },
      },
      orderBy: { billedAt: "asc" },
    }),
    computePeriodLedgerSummaryTx(tx, period.id),
    tx.organizationBillingProfile.findUnique({
      where: { organizationId: period.organizationId },
    }),
  ]);

  const branchMap = new Map<
    string,
    {
      branchId: string;
      branchName: string;
      branchCode: string;
      academicTermId: string;
      academicTermName: string;
      billedStudentCount: number;
      activeEnrollmentCount: number;
      withdrawnEnrollmentCount: number;
      unitPriceMinMinor: number | null;
      unitPriceMaxMinor: number | null;
      chargesTotalMinor: number;
    }
  >();

  for (const ch of charges) {
    const key = `${ch.branchId}:${ch.academicTermId}`;
    const existing = branchMap.get(key) ?? {
      branchId: ch.branch.id,
      branchName: ch.branch.name,
      branchCode: ch.branch.code,
      academicTermId: ch.academicTerm.id,
      academicTermName: ch.academicTerm.name,
      billedStudentCount: 0,
      activeEnrollmentCount: 0,
      withdrawnEnrollmentCount: 0,
      unitPriceMinMinor: null,
      unitPriceMaxMinor: null,
      chargesTotalMinor: 0,
    };
    existing.billedStudentCount += 1;
    if (ch.studentEnrollment.status === "ACTIVE") {
      existing.activeEnrollmentCount += 1;
    } else {
      existing.withdrawnEnrollmentCount += 1;
    }
    const net = toMinorNumber(ch.netAmountMinor);
    existing.chargesTotalMinor += net;
    existing.unitPriceMinMinor =
      existing.unitPriceMinMinor === null ? net : Math.min(existing.unitPriceMinMinor, net);
    existing.unitPriceMaxMinor =
      existing.unitPriceMaxMinor === null ? net : Math.max(existing.unitPriceMaxMinor, net);
    branchMap.set(key, existing);
  }

  return {
    period,
    studentCount: charges.length,
    summary,
    branchBreakdown: [...branchMap.values()],
    billingProfile,
  };
}

export async function getOrganizationBillingOverview(
  actor: AuthAccountDto,
  requestedOrgIdOrSlug?: string,
) {
  const prisma = getPrismaClient();
  let organizationId =
    actor.scopeType === "PLATFORM" ? requestedOrgIdOrSlug : (actor.organizationId ?? undefined);
  if (!organizationId) {
    throw new ApiHttpError(400, ERROR_CODES.VALIDATION_ERROR, "organizationId is required");
  }
  if (
    actor.scopeType === "PLATFORM" &&
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(organizationId)
  ) {
    const matched = await prisma.schoolOrganization.findUnique({
      where: { slug: organizationId.trim().toLowerCase() },
      select: { id: true },
    });
    if (!matched) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "School organization not found");
    }
    organizationId = matched.id;
  }
  assertOrganizationAccess(actor, organizationId);

  const isPlatform = actor.scopeType === "PLATFORM";

  return prisma.$transaction(async (tx) => {
    const initialPeriods = await tx.organizationBillingPeriod.findMany({
      where: { organizationId },
      orderBy: [{ termSequence: "desc" }, { createdAt: "desc" }],
    });

    for (const p of initialPeriods) {
      await recalculatePeriodStatusTx(tx, p.id);
    }

    const [organization, billingProfile, pricing, periods, activeAgreement, lifecycleState, orgTerms] =
      await Promise.all([
        tx.schoolOrganization.findUnique({
          where: { id: organizationId },
          select: { id: true, name: true, slug: true, status: true },
        }),
        tx.organizationBillingProfile.findUnique({ where: { organizationId } }),
        resolveApplicableUnitPricingTx(tx, organizationId),
        tx.organizationBillingPeriod.findMany({
          where: { organizationId },
          orderBy: [{ termSequence: "desc" }, { createdAt: "desc" }],
        }),
        tx.organizationPricingAgreement.findFirst({
          where: { organizationId, status: "ACTIVE" },
        }),
        getOrganizationBillingLifecycleState(tx, organizationId),
        tx.academicTerm.findMany({
          where: { branch: { organizationId } },
          select: {
            sequenceNumber: true,
            startDate: true,
            endDate: true,
            academicSession: { select: { startDate: true } },
          },
        }),
      ]);

    const now = new Date();

    if (!organization) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Organization not found");
    }

    const scoredCountRows = await tx.studentSubjectResult.groupBy({
      by: ["studentEnrollmentId"],
      where: {
        studentEnrollment: { branch: { organizationId } },
        subjectTermStatus: "SCORED",
      },
      _count: { _all: true },
    });
    const scoredCountByEnrollment = new Map(
      scoredCountRows.map((r) => [r.studentEnrollmentId, r._count._all]),
    );

    const detailedPeriods = [];
    for (const p of periods) {
      const [snapshot, periodCharges, credits, payments, ledgerEntries, documents] =
        await Promise.all([
          buildPeriodStatementSnapshotTx(tx, p.id),
          tx.termEnrollmentCharge.findMany({
            where: { organizationBillingPeriodId: p.id },
            include: {
              branch: { select: { id: true, name: true } },
              academicTerm: { select: { id: true, name: true } },
              studentEnrollment: {
                select: {
                  id: true,
                  status: true,
                  student: { select: { firstName: true, lastName: true, admissionNumber: true } },
                },
              },
            },
            orderBy: { billedAt: "desc" },
          }),
          tx.billingCredit.findMany({
            where: { organizationBillingPeriodId: p.id },
            include: {
              branch: { select: { id: true, name: true } },
              issuedBy: { select: { id: true, username: true, fullName: true } },
            },
            orderBy: { createdAt: "desc" },
          }),
          tx.termBillingPayment.findMany({
            where: { organizationBillingPeriodId: p.id },
            orderBy: { initiatedAt: "desc" },
          }),
          tx.billingLedgerEntry.findMany({
            where: { organizationBillingPeriodId: p.id },
            include: {
              branch: { select: { id: true, name: true } },
              academicTerm: { select: { id: true, name: true } },
              termEnrollmentCharge: {
                select: {
                  studentEnrollment: {
                    select: {
                      student: {
                        select: {
                          firstName: true,
                          lastName: true,
                          admissionNumber: true,
                        },
                      },
                    },
                  },
                },
              },
            },
            orderBy: { occurredAt: "desc" },
          }),
          tx.termBillingDocument.findMany({
            where: { organizationBillingPeriodId: p.id },
            orderBy: { issuedAt: "desc" },
          }),
        ]);

      const expectedWindow = resolveExpectedWindowFromTerms(
        orgTerms,
        p.periodCode,
        p.termSequence,
        now,
      );
      const storedDueDay = p.dueAt ? p.dueAt.toISOString().slice(0, 10) : null;
      const storedGraceDay = p.gracePeriodEndsAt
        ? p.gracePeriodEndsAt.toISOString().slice(0, 10)
        : null;
      const expDueDay = expectedWindow?.dueAt
        ? expectedWindow.dueAt.toISOString().slice(0, 10)
        : null;
      const expGraceDay = expectedWindow?.gracePeriodEndsAt
        ? expectedWindow.gracePeriodEndsAt.toISOString().slice(0, 10)
        : null;
      const needsTermDateSync = Boolean(
        expectedWindow &&
          ((expectedWindow.dueAt !== null && storedDueDay === null) ||
            (expGraceDay !== null && storedGraceDay !== expGraceDay) ||
            (expDueDay !== null &&
              storedDueDay !== null &&
              expectedWindow.dueAt !== null &&
              expectedWindow.dueAt > now &&
              storedDueDay !== expDueDay) ||
            (Boolean(p.accessRestrictedAt) &&
              (!expectedWindow.gracePeriodEndsAt || now <= expectedWindow.gracePeriodEndsAt))),
      );

      detailedPeriods.push({
        id: p.id,
        periodCode: p.periodCode,
        displayName: p.displayName,
        termSequence: p.termSequence,
        currencyCode: p.currencyCode,
        status: p.status,
        dueAt: p.dueAt,
        gracePeriodEndsAt: p.gracePeriodEndsAt,
        accessRestrictedAt: p.accessRestrictedAt,
        termExpectedDueAt: expectedWindow?.dueAt ?? null,
        termExpectedGraceEndsAt: expectedWindow?.gracePeriodEndsAt ?? null,
        needsTermDateSync,
        registeredStudentsCount: snapshot.studentCount,
        chargesTotalMinor: toMinorNumber(snapshot.summary.chargesTotalMinor),
        creditsTotalMinor: toMinorNumber(snapshot.summary.creditsTotalMinor),
        paymentsTotalMinor: toMinorNumber(snapshot.summary.paymentsTotalMinor),
        outstandingBalanceMinor: toMinorNumber(snapshot.summary.outstandingBalanceMinor),
        availableCreditMinor: toMinorNumber(snapshot.summary.availableCreditMinor),
        branchBreakdown: snapshot.branchBreakdown,
        charges: periodCharges.map((ch) => ({
          id: ch.id,
          branchId: ch.branchId,
          branchName: ch.branch.name,
          academicTermId: ch.academicTermId,
          academicTermName: ch.academicTerm.name,
          studentEnrollmentId: ch.studentEnrollmentId,
          enrollmentStatus: ch.studentEnrollment.status,
          scoredSubjectsCount: scoredCountByEnrollment.get(ch.studentEnrollmentId) ?? 0,
          studentName: `${ch.studentEnrollment.student.lastName} ${ch.studentEnrollment.student.firstName}`,
          admissionNumber: ch.studentEnrollment.student.admissionNumber,
          standardUnitMinor: toMinorNumber(ch.standardUnitMinor),
          discountMinor: toMinorNumber(ch.discountMinor),
          netAmountMinor: toMinorNumber(ch.netAmountMinor),
          currencyCode: ch.currencyCode,
          status: ch.status,
          billedAt: ch.billedAt,
        })),
        credits: credits.map((c) => ({
          id: c.id,
          amountMinor: toMinorNumber(c.amountMinor),
          currencyCode: c.currencyCode,
          reason: c.reason,
          branch: c.branch,
          termEnrollmentChargeId: c.termEnrollmentChargeId,
          issuedAt: c.createdAt,
          issuedBy: isPlatform ? c.issuedBy : { fullName: "Elimstac Platform Administration" },
        })),
        payments: payments.map((pay) => ({
          id: pay.id,
          paymentReference: pay.paymentReference,
          providerCode: pay.providerCode,
          providerTransactionId: pay.providerTransactionId,
          amountMinor: toMinorNumber(pay.amountMinor),
          currencyCode: pay.currencyCode,
          status: pay.status,
          verifiedEvidenceReference: pay.verifiedEvidenceReference,
          failureReason: pay.failureReason,
          initiatedAt: pay.initiatedAt,
          resolvedAt: pay.resolvedAt,
        })),
        ledgerEntries: ledgerEntries.map((le) => {
          const stu = le.termEnrollmentCharge?.studentEnrollment?.student ?? null;
          return {
            id: le.id,
            entryType: le.entryType,
            amountMinor: toMinorNumber(le.amountMinor),
            currencyCode: le.currencyCode,
            description: le.description,
            sourceReference: le.sourceReference,
            branchName: le.branch?.name ?? null,
            academicTermName: le.academicTerm?.name ?? null,
            studentName: stu ? `${stu.firstName} ${stu.lastName}`.trim() : null,
            admissionNumber: stu?.admissionNumber ?? null,
            occurredAt: le.occurredAt,
          };
        }),
        documents: documents.map((doc) => ({
          id: doc.id,
          documentType: doc.documentType,
          documentNumber: doc.documentNumber,
          currencyCode: doc.currencyCode,
          studentCountSnapshot: doc.studentCountSnapshot,
          chargesTotalMinor: toMinorNumber(doc.chargesTotalMinor),
          creditsTotalMinor: toMinorNumber(doc.creditsTotalMinor),
          paymentsTotalMinor: toMinorNumber(doc.paymentsTotalMinor),
          balanceDueMinor: toMinorNumber(doc.balanceDueMinor),
          availableCreditMinor: toMinorNumber(doc.availableCreditMinor),
          snapshotJson: doc.snapshotJson,
          issuedAt: doc.issuedAt,
        })),
      });
    }

    // Organizations NEVER see internal admin notes, other organizations' pricing, or private discount breakdowns.
    const applicablePricing = pricing
      ? {
          currencyCode: pricing.currencyCode,
          unitPriceMinor: toMinorNumber(pricing.netUnitMinor),
          ...(isPlatform
            ? {
                standardUnitMinor: toMinorNumber(pricing.standardUnitMinor),
                discountMinor: toMinorNumber(pricing.discountMinor),
                pricingMode: pricing.pricingMode,
                agreementId: pricing.pricingAgreementId,
                internalNotes: activeAgreement?.internalNotes ?? null,
              }
            : {}),
        }
      : null;

    return {
      organization,
      billingProfile,
      applicablePricing,
      availablePaymentProviders: listPaymentProviderAdapters(),
      lifecycleState,
      periods: detailedPeriods,
    };
  });
}

export async function listPlatformOrganizationsBilling(actor: AuthAccountDto) {
  assertPlatformActor(actor);
  const prisma = getPrismaClient();

  const [orgs, ledgerGroups] = await Promise.all([
    prisma.schoolOrganization.findMany({
      include: {
        _count: {
          select: {
            branches: true,
            billingPeriods: true,
          },
        },
        pricingAgreements: {
          where: { status: "ACTIVE" },
          select: { id: true },
          take: 1,
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.billingLedgerEntry.groupBy({
      by: ["organizationId", "entryType"],
      _sum: { amountMinor: true },
    }),
  ]);

  const totalsByOrg = new Map<
    string,
    { chargesTotalMinor: bigint; creditsTotalMinor: bigint; paymentsTotalMinor: bigint }
  >();

  for (const grp of ledgerGroups) {
    const sum = grp._sum.amountMinor ?? 0n;
    const acc = totalsByOrg.get(grp.organizationId) ?? {
      chargesTotalMinor: 0n,
      creditsTotalMinor: 0n,
      paymentsTotalMinor: 0n,
    };
    if (
      grp.entryType === "ENROLLMENT_CHARGE" ||
      grp.entryType === "ADDITIONAL_ENROLLMENT_CHARGE"
    ) {
      acc.chargesTotalMinor += sum;
    } else if (grp.entryType === "BILLING_CREDIT" || grp.entryType === "CREDIT_APPLIED") {
      acc.creditsTotalMinor += sum;
    } else if (grp.entryType === "PAYMENT_RECEIVED") {
      acc.paymentsTotalMinor += sum;
    } else if (grp.entryType === "PAYMENT_REVERSAL" || grp.entryType === "REFUND") {
      acc.paymentsTotalMinor -= sum;
    }
    totalsByOrg.set(grp.organizationId, acc);
  }

  const rows = orgs.map((org) => {
    const sums = totalsByOrg.get(org.id) ?? {
      chargesTotalMinor: 0n,
      creditsTotalMinor: 0n,
      paymentsTotalMinor: 0n,
    };
    const net = sums.chargesTotalMinor - sums.creditsTotalMinor - sums.paymentsTotalMinor;
    return {
      organizationId: org.id,
      name: org.name,
      slug: org.slug,
      status: org.status,
      branchCount: org._count.branches,
      periodCount: org._count.billingPeriods,
      hasPrivateAgreement: org.pricingAgreements.length > 0,
      totalChargesMinor: toMinorNumber(sums.chargesTotalMinor),
      totalCreditsMinor: toMinorNumber(sums.creditsTotalMinor),
      totalPaymentsMinor: toMinorNumber(sums.paymentsTotalMinor),
      outstandingBalanceMinor: toMinorNumber(net > 0n ? net : 0n),
      availableCreditMinor: toMinorNumber(net < 0n ? -net : 0n),
    };
  });

  return { organizations: rows };
}

export async function getPlatformRevenueDetails(
  actor: AuthAccountDto,
  filters?: {
    organizationId?: string;
    paymentStatus?: string;
    termSearch?: string;
    from?: string;
    to?: string;
  },
) {
  assertPlatformActor(actor);
  const prisma = getPrismaClient();

  const fromDate = filters?.from ? new Date(filters.from) : null;
  const toDate = filters?.to ? new Date(`${filters.to}T23:59:59.999Z`) : null;
  const dateFilter =
    fromDate || toDate
      ? {
          ...(fromDate && !Number.isNaN(fromDate.getTime()) ? { gte: fromDate } : {}),
          ...(toDate && !Number.isNaN(toDate.getTime()) ? { lte: toDate } : {}),
        }
      : undefined;

  const termFilter = filters?.termSearch?.trim();

  const [payments, documents, periods] = await Promise.all([
    prisma.termBillingPayment.findMany({
      where: {
        ...(filters?.organizationId ? { organizationId: filters.organizationId } : {}),
        ...(filters?.paymentStatus &&
        ["INITIATED", "PENDING", "SUCCESS", "FAILED", "REFUNDED", "PARTIALLY_REFUNDED"].includes(
          filters.paymentStatus,
        )
          ? {
              status: filters.paymentStatus as
                | "INITIATED"
                | "PENDING"
                | "SUCCESS"
                | "FAILED"
                | "REFUNDED"
                | "PARTIALLY_REFUNDED",
            }
          : {}),
        ...(dateFilter ? { initiatedAt: dateFilter } : {}),
        ...(termFilter
          ? {
              billingPeriod: {
                OR: [
                  { displayName: { contains: termFilter, mode: "insensitive" } },
                  { periodCode: { contains: termFilter, mode: "insensitive" } },
                ],
              },
            }
          : {}),
      },
      orderBy: { initiatedAt: "desc" },
      take: 100,
      include: {
        organization: { select: { id: true, name: true, slug: true } },
        billingPeriod: { select: { id: true, periodCode: true, displayName: true } },
      },
    }),
    prisma.termBillingDocument.findMany({
      where: {
        ...(filters?.organizationId ? { organizationId: filters.organizationId } : {}),
        ...(dateFilter ? { issuedAt: dateFilter } : {}),
        ...(termFilter
          ? {
              billingPeriod: {
                OR: [
                  { displayName: { contains: termFilter, mode: "insensitive" } },
                  { periodCode: { contains: termFilter, mode: "insensitive" } },
                ],
              },
            }
          : {}),
      },
      orderBy: { issuedAt: "desc" },
      take: 100,
      include: {
        organization: { select: { id: true, name: true, slug: true } },
        billingPeriod: { select: { id: true, periodCode: true, displayName: true } },
      },
    }),
    prisma.organizationBillingPeriod.findMany({
      where: {
        ...(filters?.organizationId ? { organizationId: filters.organizationId } : {}),
        ...(termFilter
          ? {
              OR: [
                { displayName: { contains: termFilter, mode: "insensitive" } },
                { periodCode: { contains: termFilter, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        organization: { select: { id: true, name: true, slug: true } },
        _count: { select: { charges: true } },
      },
    }),
  ]);

  const enrichedPeriods = [];
  for (const bp of periods) {
    const summary = await prisma.$transaction((tx) => computePeriodLedgerSummaryTx(tx, bp.id));
    enrichedPeriods.push({
      id: bp.id,
      organization: bp.organization,
      periodCode: bp.periodCode,
      displayName: bp.displayName,
      status: bp.status,
      registeredStudentsCount: bp._count.charges,
      chargesTotalMinor: toMinorNumber(summary.chargesTotalMinor),
      creditsTotalMinor: toMinorNumber(summary.creditsTotalMinor),
      paymentsTotalMinor: toMinorNumber(summary.paymentsTotalMinor),
      outstandingBalanceMinor: toMinorNumber(summary.outstandingBalanceMinor),
    });
  }

  return {
    payments: payments.map((p) => ({
      id: p.id,
      organization: p.organization,
      billingPeriod: p.billingPeriod,
      paymentReference: p.paymentReference,
      providerCode: p.providerCode,
      amountMinor: toMinorNumber(p.amountMinor),
      currencyCode: p.currencyCode,
      status: p.status,
      verifiedEvidenceReference: p.verifiedEvidenceReference,
      initiatedAt: p.initiatedAt,
    })),
    documents: documents.map((d) => ({
      id: d.id,
      organization: d.organization,
      billingPeriod: d.billingPeriod,
      documentType: d.documentType,
      documentNumber: d.documentNumber,
      currencyCode: d.currencyCode,
      studentCountSnapshot: d.studentCountSnapshot,
      chargesTotalMinor: toMinorNumber(d.chargesTotalMinor),
      paymentsTotalMinor: toMinorNumber(d.paymentsTotalMinor),
      balanceDueMinor: toMinorNumber(d.balanceDueMinor),
      issuedAt: d.issuedAt,
    })),
    periods: enrichedPeriods,
  };
}

async function issueBillingCreditTx(
  tx: DbTx,
  actorId: string,
  input: IssueBillingCreditDto,
) {
  const period = await tx.organizationBillingPeriod.findFirst({
    where: {
      id: input.organizationBillingPeriodId,
      organizationId: input.organizationId,
    },
  });
  if (!period) {
    throw new ApiHttpError(
      404,
      ERROR_CODES.NOT_FOUND,
      "Billing period not found for organization",
    );
  }

  let charge = null;
  if (input.termEnrollmentChargeId) {
    charge = await tx.termEnrollmentCharge.findFirst({
      where: {
        id: input.termEnrollmentChargeId,
        organizationId: input.organizationId,
        organizationBillingPeriodId: period.id,
      },
    });
    if (!charge) {
      throw new ApiHttpError(
        404,
        ERROR_CODES.NOT_FOUND,
        "Target term enrollment charge not found in billing period",
      );
    }

    const chargeLedgerRows = await tx.billingLedgerEntry.findMany({
      where: { termEnrollmentChargeId: charge.id },
      select: { entryType: true, amountMinor: true },
    });
    let netBilledMinor = 0n;
    for (const row of chargeLedgerRows) {
      if (
        row.entryType === "ENROLLMENT_CHARGE" ||
        row.entryType === "ADDITIONAL_ENROLLMENT_CHARGE"
      ) {
        netBilledMinor += row.amountMinor;
      } else if (row.entryType === "BILLING_CREDIT" || row.entryType === "CREDIT_APPLIED") {
        netBilledMinor -= row.amountMinor;
      }
    }
    const remainingCapMinor = netBilledMinor > 0n ? netBilledMinor : 0n;
    const requestedMinor = BigInt(input.amountMinor);
    if (requestedMinor > remainingCapMinor) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        "Total billing credits cannot exceed the remaining net enrollment charge amount",
      );
    }

    const nextChargeStatus =
      requestedMinor === remainingCapMinor ? "FULLY_CREDITED" : "PARTIALLY_CREDITED";
    await tx.termEnrollmentCharge.update({
      where: { id: charge.id },
      data: { status: nextChargeStatus },
    });
  }

  const credit = await tx.billingCredit.create({
    data: {
      organizationId: input.organizationId,
      branchId: input.branchId ?? charge?.branchId ?? null,
      academicTermId: input.academicTermId ?? charge?.academicTermId ?? null,
      organizationBillingPeriodId: period.id,
      termEnrollmentChargeId: charge?.id ?? null,
      currencyCode: period.currencyCode,
      amountMinor: BigInt(input.amountMinor),
      reason: input.reason,
      issuedByAccountId: actorId,
    },
  });

  await tx.billingLedgerEntry.create({
    data: {
      organizationId: input.organizationId,
      branchId: credit.branchId,
      organizationBillingPeriodId: period.id,
      academicTermId: credit.academicTermId,
      termEnrollmentChargeId: charge?.id ?? null,
      billingCreditId: credit.id,
      entryType: "BILLING_CREDIT",
      amountMinor: credit.amountMinor,
      currencyCode: credit.currencyCode,
      description: `Manual billing credit: ${input.reason}`,
      sourceReference: `CREDIT:${credit.id}`,
      idempotencyKey: `credit:${credit.id}`,
      actorAccountId: actorId,
    },
  });

  const summary = await recalculatePeriodStatusTx(tx, period.id);

  const orgOwners = await tx.userAccount.findMany({
    where: { organizationId: input.organizationId, scopeType: "ORGANIZATION", status: "ACTIVE" },
    select: { id: true },
  });
  for (const owner of orgOwners) {
    await tx.inAppNotification.create({
      data: {
        recipientAccountId: owner.id,
        scopeType: "ORGANIZATION",
        organizationId: input.organizationId,
        type: "BILLING_CREDIT_ISSUED",
        title: "Billing credit issued",
        body: `A credit of ${credit.currencyCode} ${(Number(credit.amountMinor) / 100).toFixed(
          2,
        )} was applied to ${period.displayName}. Reason: ${input.reason}`,
        linkPath: "/org",
      },
    });
  }

  return {
    credit: {
      ...credit,
      amountMinor: toMinorNumber(credit.amountMinor),
    },
    periodSummary: summary
      ? {
          chargesTotalMinor: toMinorNumber(summary.chargesTotalMinor),
          creditsTotalMinor: toMinorNumber(summary.creditsTotalMinor),
          paymentsTotalMinor: toMinorNumber(summary.paymentsTotalMinor),
          outstandingBalanceMinor: toMinorNumber(summary.outstandingBalanceMinor),
          availableCreditMinor: toMinorNumber(summary.availableCreditMinor),
          status: summary.status,
        }
      : null,
  };
}

export async function issueBillingCredit(actor: AuthAccountDto, input: IssueBillingCreditDto) {
  assertPlatformActor(actor);
  const prisma = getPrismaClient();
  return prisma.$transaction((tx) => issueBillingCreditTx(tx, actor.id, input));
}

/**
 * Automatic billing decision when a student enrollment is withdrawn:
 * For active term charges where zero scores (draft or submitted) and zero report cards exist
 * for this student in that term, automatically waive the charge via an audit-safe BILLING_CREDIT.
 * If scores/report cards already exist, or the term is already COMPLETED, keep the charge ACTIVE.
 */
export async function handleWithdrawalBillingDecisionTx(
  tx: DbTx,
  enrollmentId: string,
  actorAccountId: string,
): Promise<{ autoWaivedCount: number; retainedCount: number }> {
  const activeCharges = await tx.termEnrollmentCharge.findMany({
    where: {
      studentEnrollmentId: enrollmentId,
      status: "ACTIVE",
    },
    include: {
      branch: { select: { name: true } },
      academicTerm: { select: { id: true, name: true, status: true } },
      studentEnrollment: {
        select: {
          student: { select: { firstName: true, lastName: true, admissionNumber: true } },
        },
      },
    },
  });

  let autoWaivedCount = 0;
  let retainedCount = 0;

  for (const charge of activeCharges) {
    if (charge.academicTerm.status !== "ACTIVE") {
      retainedCount += 1;
      continue;
    }

    const [scoredResults, draftComponentScores, generatedCards] = await Promise.all([
      tx.studentSubjectResult.count({
        where: {
          studentEnrollmentId: enrollmentId,
          resultSheet: { academicTermId: charge.academicTermId },
          OR: [{ subjectTermStatus: "SCORED" }, { totalScore: { not: null } }],
        },
      }),
      tx.assessmentScore.count({
        where: {
          studentSubjectResult: {
            studentEnrollmentId: enrollmentId,
            resultSheet: { academicTermId: charge.academicTermId },
          },
          score: { not: null },
        },
      }),
      tx.generatedReportCard.count({
        where: {
          studentEnrollmentId: enrollmentId,
          academicTermId: charge.academicTermId,
        },
      }),
    ]);

    if (scoredResults > 0 || draftComponentScores > 0 || generatedCards > 0) {
      retainedCount += 1;
      continue;
    }

    const ledgerRows = await tx.billingLedgerEntry.findMany({
      where: { termEnrollmentChargeId: charge.id },
      select: { entryType: true, amountMinor: true },
    });
    let netOutstandingForCharge = 0n;
    for (const row of ledgerRows) {
      if (
        row.entryType === "ENROLLMENT_CHARGE" ||
        row.entryType === "ADDITIONAL_ENROLLMENT_CHARGE"
      ) {
        netOutstandingForCharge += row.amountMinor;
      } else if (row.entryType === "BILLING_CREDIT" || row.entryType === "CREDIT_APPLIED") {
        netOutstandingForCharge -= row.amountMinor;
      }
    }
    if (netOutstandingForCharge <= 0n) {
      continue;
    }

    const priorAutoCredits = await tx.billingLedgerEntry.count({
      where: {
        termEnrollmentChargeId: charge.id,
        idempotencyKey: { startsWith: "auto-withdraw-credit:" },
      },
    });

    const reason = `Automatic withdrawal waiver: ${charge.studentEnrollment.student.firstName} ${charge.studentEnrollment.student.lastName} (${charge.studentEnrollment.student.admissionNumber}) withdrawn from ${charge.academicTerm.name} with no recorded assessment scores`;

    await tx.termEnrollmentCharge.update({
      where: { id: charge.id },
      data: { status: "FULLY_CREDITED" },
    });

    // Respect DB trigger trg_billing_credit_platform_issuer: credit row uses an active PLATFORM issuer while ledger logs the withdrawal actor.
    const platformIssuer = await tx.userAccount.findFirst({
      where: { scopeType: "PLATFORM", status: "ACTIVE" },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });

    const credit = platformIssuer
      ? await tx.billingCredit.create({
          data: {
            organizationId: charge.organizationId,
            branchId: charge.branchId,
            academicTermId: charge.academicTermId,
            organizationBillingPeriodId: charge.organizationBillingPeriodId,
            termEnrollmentChargeId: charge.id,
            currencyCode: charge.currencyCode,
            amountMinor: netOutstandingForCharge,
            reason,
            issuedByAccountId: platformIssuer.id,
          },
        })
      : null;

    await tx.billingLedgerEntry.create({
      data: {
        organizationId: charge.organizationId,
        branchId: charge.branchId,
        organizationBillingPeriodId: charge.organizationBillingPeriodId,
        academicTermId: charge.academicTermId,
        termEnrollmentChargeId: charge.id,
        billingCreditId: credit?.id ?? null,
        entryType: "BILLING_CREDIT",
        amountMinor: netOutstandingForCharge,
        currencyCode: charge.currencyCode,
        description: reason,
        sourceReference: `AUTO_WITHDRAW:${enrollmentId}`,
        idempotencyKey: `auto-withdraw-credit:${charge.id}:${priorAutoCredits + 1}`,
        actorAccountId,
      },
    });

    await recalculatePeriodStatusTx(tx, charge.organizationBillingPeriodId);
    autoWaivedCount += 1;
  }

  return { autoWaivedCount, retainedCount };
}

export async function initiateTermPayment(
  actor: AuthAccountDto,
  periodId: string,
  input: InitiateTermPaymentDto,
) {
  const prisma = getPrismaClient();

  const period = await prisma.organizationBillingPeriod.findUnique({
    where: { id: periodId },
    include: { organization: { select: { id: true, name: true } } },
  });
  if (!period) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Billing period not found");
  }
  assertOrganizationAccess(actor, period.organizationId);

  if (input.idempotencyKey) {
    const existing = await prisma.termBillingPayment.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      if (existing.organizationId !== period.organizationId) {
        throw new ApiHttpError(403, ERROR_CODES.FORBIDDEN, "Cross-organization idempotency key");
      }
      return {
        idempotentReplay: true,
        payment: {
          ...existing,
          amountMinor: toMinorNumber(existing.amountMinor),
        },
      };
    }
  }

  const adapter = getPaymentProviderAdapter(input.providerCode);
  const paymentReference = `BLX-PAY-${period.periodCode}-${randomUUID().slice(0, 8).toUpperCase()}`;

  const profile = await prisma.organizationBillingProfile.findUnique({
    where: { organizationId: period.organizationId },
  });

  const adapterResult = await adapter.initiatePayment({
    organizationId: period.organizationId,
    organizationBillingPeriodId: period.id,
    paymentReference,
    amountMinor: input.amountMinor,
    currencyCode: period.currencyCode,
    customerEmail: profile?.billingEmail ?? null,
    customerName: profile?.billingName ?? period.organization.name,
  });

  const payment = await prisma.termBillingPayment.create({
    data: {
      organizationId: period.organizationId,
      organizationBillingPeriodId: period.id,
      providerCode: adapterResult.providerCode,
      paymentReference: adapterResult.providerReference,
      idempotencyKey: input.idempotencyKey ?? null,
      amountMinor: BigInt(input.amountMinor),
      currencyCode: period.currencyCode,
      status: "PENDING",
      initiatedByAccountId: actor.id,
      metadataJson: {
        instructions: adapterResult.instructions,
        checkoutUrl: adapterResult.checkoutUrl,
        requiresManualConfirmation: adapterResult.requiresManualConfirmation,
        ...(adapterResult.metadata ?? {}),
      },
    },
  });

  return {
    idempotentReplay: false,
    payment: {
      ...payment,
      amountMinor: toMinorNumber(payment.amountMinor),
    },
    initiation: adapterResult,
  };
}

export async function initiateCombinedOrgPayment(
  actor: AuthAccountDto,
  input: InitiateCombinedOrgPaymentDto,
) {
  const prisma = getPrismaClient();

  let targetOrgId = input.organizationId ?? actor.organizationId ?? null;
  if (!targetOrgId && input.periodIds && input.periodIds.length > 0) {
    const first = await prisma.organizationBillingPeriod.findUnique({
      where: { id: input.periodIds[0] },
      select: { organizationId: true },
    });
    targetOrgId = first?.organizationId ?? null;
  }
  if (!targetOrgId) {
    throw new ApiHttpError(400, ERROR_CODES.VALIDATION_ERROR, "Organization context is required");
  }
  assertOrganizationAccess(actor, targetOrgId);

  if (input.idempotencyKey) {
    const existingBatch = await prisma.termBillingPayment.findMany({
      where: {
        organizationId: targetOrgId,
        idempotencyKey: { startsWith: `${input.idempotencyKey}:` },
      },
      orderBy: { createdAt: "asc" },
    });
    if (existingBatch.length > 0) {
      return {
        idempotentReplay: true,
        groupReference:
          ((existingBatch[0]!.metadataJson as Record<string, unknown> | null)?.batchReference as
            | string
            | undefined) ?? existingBatch[0]!.paymentReference,
        totalAmountMinor: existingBatch.reduce((acc, p) => acc + toMinorNumber(p.amountMinor), 0),
        payments: existingBatch.map((p) => ({
          ...p,
          amountMinor: toMinorNumber(p.amountMinor),
        })),
      };
    }
  }

  const org = await prisma.schoolOrganization.findUnique({
    where: { id: targetOrgId },
    select: { id: true, name: true },
  });
  if (!org) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "School organization not found");
  }

  const candidatePeriods = await prisma.organizationBillingPeriod.findMany({
    where: {
      organizationId: targetOrgId,
      ...(input.periodIds && input.periodIds.length > 0
        ? { id: { in: input.periodIds } }
        : {}),
    },
    orderBy: [{ termSequence: "asc" }, { periodCode: "asc" }],
  });
  if (candidatePeriods.length === 0) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "No billing periods found for organization");
  }
  if (
    input.periodIds &&
    input.periodIds.length > 0 &&
    candidatePeriods.length !== new Set(input.periodIds).size
  ) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "One or more selected billing periods do not belong to this organization",
    );
  }

  const periodSnapshots = await prisma.$transaction(async (tx) => {
    const out = [];
    for (const p of candidatePeriods) {
      const snap = await buildPeriodStatementSnapshotTx(tx, p.id);
      out.push({
        period: p,
        outstandingMinor: toMinorNumber(snap.summary.outstandingBalanceMinor),
      });
    }
    return out;
  });

  const unpaidSnapshots = periodSnapshots.filter((x) => x.outstandingMinor > 0);
  const targets =
    unpaidSnapshots.length > 0
      ? unpaidSnapshots
      : [periodSnapshots[periodSnapshots.length - 1]!];

  const totalOutstandingMinor = unpaidSnapshots.reduce((sum, x) => sum + x.outstandingMinor, 0);
  const totalPayMinor = input.amountMinor ?? totalOutstandingMinor;
  if (totalPayMinor <= 0) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "No outstanding billing balance found. Enter a positive amount for advance credit.",
    );
  }

  const allocations: Array<{
    period: (typeof candidatePeriods)[number];
    amountMinor: number;
  }> = [];
  let remaining = totalPayMinor;
  for (let i = 0; i < targets.length; i += 1) {
    if (remaining <= 0) break;
    const item = targets[i]!;
    const isLast = i === targets.length - 1;
    const alloc = isLast
      ? remaining
      : Math.min(remaining, Math.max(0, item.outstandingMinor));
    if (alloc > 0) {
      allocations.push({ period: item.period, amountMinor: alloc });
      remaining -= alloc;
    }
  }

  const primaryPeriod = allocations[0]!.period;
  const adapter = getPaymentProviderAdapter(input.providerCode);
  const groupReference = `BLX-GRP-${randomUUID().slice(0, 8).toUpperCase()}`;
  const profile = await prisma.organizationBillingProfile.findUnique({
    where: { organizationId: targetOrgId },
  });

  const adapterResult = await adapter.initiatePayment({
    organizationId: targetOrgId,
    organizationBillingPeriodId: primaryPeriod.id,
    paymentReference: groupReference,
    amountMinor: totalPayMinor,
    currencyCode: primaryPeriod.currencyCode,
    customerEmail: profile?.billingEmail ?? null,
    customerName: profile?.billingName ?? org.name,
  });

  const instructionsText =
    allocations.length > 1
      ? `${adapterResult.instructions} Combined settlement (${adapterResult.providerReference}) covers ${allocations.length} billing term(s): ${allocations
          .map((a) => `${a.period.displayName} (${(a.amountMinor / 100).toFixed(2)})`)
          .join(", ")}.`
      : adapterResult.instructions;

  const createdPayments = await prisma.$transaction(async (tx) => {
    const created = [];
    for (let i = 0; i < allocations.length; i += 1) {
      const alloc = allocations[i]!;
      const suffix = allocations.length > 1 ? `-T${i + 1}` : "";
      const row = await tx.termBillingPayment.create({
        data: {
          organizationId: targetOrgId,
          organizationBillingPeriodId: alloc.period.id,
          providerCode: adapterResult.providerCode,
          paymentReference: `${adapterResult.providerReference}${suffix}`,
          idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:${i}` : null,
          amountMinor: BigInt(alloc.amountMinor),
          currencyCode: alloc.period.currencyCode,
          status: "PENDING",
          initiatedByAccountId: actor.id,
          metadataJson: {
            instructions: instructionsText,
            checkoutUrl: adapterResult.checkoutUrl,
            requiresManualConfirmation: adapterResult.requiresManualConfirmation,
            ...(allocations.length > 1
              ? {
                  batchReference: adapterResult.providerReference,
                  batchTotalMinor: totalPayMinor,
                  allocatedPeriodsCount: allocations.length,
                }
              : {}),
            ...(adapterResult.metadata ?? {}),
          },
        },
      });
      created.push(row);
    }
    return created;
  });

  return {
    idempotentReplay: false,
    groupReference: adapterResult.providerReference,
    totalAmountMinor: totalPayMinor,
    payments: createdPayments.map((p) => ({
      ...p,
      amountMinor: toMinorNumber(p.amountMinor),
    })),
    initiation: {
      ...adapterResult,
      instructions: instructionsText,
    },
  };
}

async function settleTermBillingPaymentTx(
  tx: DbTx,
  actorId: string,
  payment: {
    id: string;
    organizationId: string;
    organizationBillingPeriodId: string;
    paymentReference: string;
    providerTransactionId: string | null;
    amountMinor: bigint;
    currencyCode: string;
  },
  input: ConfirmTermPaymentDto,
) {
  const updatedPayment = await tx.termBillingPayment.update({
    where: { id: payment.id },
    data: {
      status: "SUCCESS",
      verifiedEvidenceReference: input.verifiedEvidenceReference,
      providerTransactionId: input.providerTransactionId ?? payment.providerTransactionId,
      confirmedByAccountId: actorId,
      resolvedAt: new Date(),
    },
  });

  await tx.billingLedgerEntry.create({
    data: {
      organizationId: payment.organizationId,
      organizationBillingPeriodId: payment.organizationBillingPeriodId,
      termBillingPaymentId: payment.id,
      entryType: "PAYMENT_RECEIVED",
      amountMinor: payment.amountMinor,
      currencyCode: payment.currencyCode,
      description: `Verified payment confirmed (${payment.paymentReference})`,
      sourceReference: input.verifiedEvidenceReference,
      idempotencyKey: `payment-confirm:${payment.id}`,
      actorAccountId: actorId,
    },
  });

  await recalculatePeriodStatusTx(tx, payment.organizationBillingPeriodId);
  const snapshot = await buildPeriodStatementSnapshotTx(tx, payment.organizationBillingPeriodId);

  const existingDocCount = await tx.termBillingDocument.count({
    where: { organizationId: payment.organizationId },
  });
  const docNumber = `RCP-${snapshot.period.periodCode}-${String(existingDocCount + 1).padStart(
    4,
    "0",
  )}`;

  const receipt = await tx.termBillingDocument.create({
    data: {
      organizationId: payment.organizationId,
      organizationBillingPeriodId: payment.organizationBillingPeriodId,
      termBillingPaymentId: payment.id,
      documentType: "RECEIPT",
      documentNumber: docNumber,
      currencyCode: payment.currencyCode,
      studentCountSnapshot: snapshot.studentCount,
      chargesTotalMinor: snapshot.summary.chargesTotalMinor,
      creditsTotalMinor: snapshot.summary.creditsTotalMinor,
      paymentsTotalMinor: snapshot.summary.paymentsTotalMinor,
      balanceDueMinor: snapshot.summary.outstandingBalanceMinor,
      availableCreditMinor: snapshot.summary.availableCreditMinor,
      snapshotJson: {
        documentType: "RECEIPT",
        paymentReference: payment.paymentReference,
        amountPaidMinor: toMinorNumber(payment.amountMinor),
        verifiedEvidenceReference: input.verifiedEvidenceReference,
        branchBreakdown: snapshot.branchBreakdown,
        billingProfile: snapshot.billingProfile,
      },
      issuedByAccountId: actorId,
    },
  });

  return { updatedPayment, receipt };
}

export async function confirmTermPayment(
  actor: AuthAccountDto,
  paymentId: string,
  input: ConfirmTermPaymentDto,
) {
  assertPlatformActor(actor);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const payment = await tx.termBillingPayment.findUnique({
      where: { id: paymentId },
    });
    if (!payment) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Payment transaction not found");
    }

    if (payment.status === "SUCCESS") {
      const existingDoc = await tx.termBillingDocument.findFirst({
        where: { termBillingPaymentId: payment.id, documentType: "RECEIPT" },
      });
      return {
        alreadyConfirmed: true,
        payment: { ...payment, amountMinor: toMinorNumber(payment.amountMinor) },
        receipt: existingDoc
          ? {
              ...existingDoc,
              chargesTotalMinor: toMinorNumber(existingDoc.chargesTotalMinor),
              creditsTotalMinor: toMinorNumber(existingDoc.creditsTotalMinor),
              paymentsTotalMinor: toMinorNumber(existingDoc.paymentsTotalMinor),
              balanceDueMinor: toMinorNumber(existingDoc.balanceDueMinor),
              availableCreditMinor: toMinorNumber(existingDoc.availableCreditMinor),
            }
          : null,
      };
    }

    if (payment.status !== "PENDING" && payment.status !== "INITIATED") {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        `Cannot confirm payment in status ${payment.status}`,
      );
    }

    const batchReference = (payment.metadataJson as Record<string, unknown> | null)?.batchReference;
    const siblingPayments =
      typeof batchReference === "string" && batchReference.trim()
        ? await tx.termBillingPayment.findMany({
            where: {
              organizationId: payment.organizationId,
              status: { in: ["PENDING", "INITIATED"] },
              metadataJson: { path: ["batchReference"], equals: batchReference },
            },
            orderBy: { createdAt: "asc" },
          })
        : [payment];

    const targets = siblingPayments.some((p) => p.id === payment.id)
      ? siblingPayments
      : [payment, ...siblingPayments];

    let primarySettled: Awaited<ReturnType<typeof settleTermBillingPaymentTx>> | null = null;
    const settledBatchCount = targets.length;

    for (const target of targets) {
      const settled = await settleTermBillingPaymentTx(tx, actor.id, target, input);
      if (target.id === payment.id) {
        primarySettled = settled;
      }
    }

    const chosen = primarySettled!;
    return {
      alreadyConfirmed: false,
      settledBatchCount,
      payment: {
        ...chosen.updatedPayment,
        amountMinor: toMinorNumber(chosen.updatedPayment.amountMinor),
      },
      receipt: {
        ...chosen.receipt,
        chargesTotalMinor: toMinorNumber(chosen.receipt.chargesTotalMinor),
        creditsTotalMinor: toMinorNumber(chosen.receipt.creditsTotalMinor),
        paymentsTotalMinor: toMinorNumber(chosen.receipt.paymentsTotalMinor),
        balanceDueMinor: toMinorNumber(chosen.receipt.balanceDueMinor),
        availableCreditMinor: toMinorNumber(chosen.receipt.availableCreditMinor),
      },
    };
  });
}

export async function failTermPayment(
  actor: AuthAccountDto,
  paymentId: string,
  failureReason: string,
) {
  assertPlatformActor(actor);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const payment = await tx.termBillingPayment.findUnique({ where: { id: paymentId } });
    if (!payment) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Payment transaction not found");
    }
    if (payment.status === "SUCCESS") {
      throw new ApiHttpError(409, ERROR_CODES.CONFLICT, "Cannot fail an already confirmed payment");
    }

    const updated = await tx.termBillingPayment.update({
      where: { id: payment.id },
      data: {
        status: "FAILED",
        failureReason,
        confirmedByAccountId: actor.id,
        resolvedAt: new Date(),
      },
    });

    await tx.billingLedgerEntry.upsert({
      where: { idempotencyKey: `payment-fail:${payment.id}` },
      update: {},
      create: {
        organizationId: payment.organizationId,
        organizationBillingPeriodId: payment.organizationBillingPeriodId,
        termBillingPaymentId: payment.id,
        entryType: "PAYMENT_FAILED",
        amountMinor: payment.amountMinor,
        currencyCode: payment.currencyCode,
        description: `Payment failed (${payment.paymentReference}): ${failureReason}`,
        sourceReference: payment.paymentReference,
        idempotencyKey: `payment-fail:${payment.id}`,
        actorAccountId: actor.id,
      },
    });

    return {
      payment: { ...updated, amountMinor: toMinorNumber(updated.amountMinor) },
    };
  });
}

export async function issueBillingStatementDocument(
  actor: AuthAccountDto,
  periodId: string,
  documentType: "INVOICE" | "STATEMENT_SNAPSHOT" = "INVOICE",
) {
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const snapshot = await buildPeriodStatementSnapshotTx(tx, periodId);
    assertOrganizationAccess(actor, snapshot.period.organizationId);

    const existingDocCount = await tx.termBillingDocument.count({
      where: { organizationId: snapshot.period.organizationId },
    });
    const prefix = documentType === "INVOICE" ? "INV" : "STM";
    const documentNumber = `${prefix}-${snapshot.period.periodCode}-${String(
      existingDocCount + 1,
    ).padStart(4, "0")}`;

    const doc = await tx.termBillingDocument.create({
      data: {
        organizationId: snapshot.period.organizationId,
        organizationBillingPeriodId: snapshot.period.id,
        documentType,
        documentNumber,
        currencyCode: snapshot.period.currencyCode,
        studentCountSnapshot: snapshot.studentCount,
        chargesTotalMinor: snapshot.summary.chargesTotalMinor,
        creditsTotalMinor: snapshot.summary.creditsTotalMinor,
        paymentsTotalMinor: snapshot.summary.paymentsTotalMinor,
        balanceDueMinor: snapshot.summary.outstandingBalanceMinor,
        availableCreditMinor: snapshot.summary.availableCreditMinor,
        snapshotJson: {
          documentType,
          periodCode: snapshot.period.periodCode,
          displayName: snapshot.period.displayName,
          organizationName: snapshot.period.organization.name,
          branchBreakdown: snapshot.branchBreakdown,
          billingProfile: snapshot.billingProfile,
        },
        issuedByAccountId: actor.id,
      },
    });

    return {
      document: {
        ...doc,
        chargesTotalMinor: toMinorNumber(doc.chargesTotalMinor),
        creditsTotalMinor: toMinorNumber(doc.creditsTotalMinor),
        paymentsTotalMinor: toMinorNumber(doc.paymentsTotalMinor),
        balanceDueMinor: toMinorNumber(doc.balanceDueMinor),
        availableCreditMinor: toMinorNumber(doc.availableCreditMinor),
      },
    };
  });
}

export async function getBillingDocumentById(actor: AuthAccountDto, documentId: string) {
  const prisma = getPrismaClient();
  const doc = await prisma.termBillingDocument.findUnique({
    where: { id: documentId },
  });
  if (!doc) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Billing document not found");
  }
  assertOrganizationAccess(actor, doc.organizationId);

  return {
    document: {
      ...doc,
      chargesTotalMinor: toMinorNumber(doc.chargesTotalMinor),
      creditsTotalMinor: toMinorNumber(doc.creditsTotalMinor),
      paymentsTotalMinor: toMinorNumber(doc.paymentsTotalMinor),
      balanceDueMinor: toMinorNumber(doc.balanceDueMinor),
      availableCreditMinor: toMinorNumber(doc.availableCreditMinor),
    },
  };
}

export async function updatePeriodAccessSettings(
  actor: AuthAccountDto,
  periodId: string,
  input: UpdatePeriodAccessDto,
) {
  assertPlatformActor(actor);
  const prisma = getPrismaClient();

  const existing = await prisma.organizationBillingPeriod.findUnique({
    where: { id: periodId },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Billing period not found");
  }

  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const dayMs = 24 * 60 * 60 * 1000;
    const nextDue =
      input.dueAt !== undefined ? (input.dueAt ? new Date(input.dueAt) : null) : existing.dueAt;
    const nextGrace =
      input.gracePeriodEndsAt !== undefined
        ? input.gracePeriodEndsAt
          ? new Date(input.gracePeriodEndsAt)
          : null
        : existing.gracePeriodEndsAt;

    if (!input.simulationPreset && nextDue && nextGrace && nextGrace < nextDue) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        "Grace Ends date must be on or after Due Date",
      );
    }

    let patch: Record<string, unknown> = {
      ...(input.status ? { status: input.status } : {}),
      ...(input.dueAt !== undefined
        ? { dueAt: input.dueAt ? new Date(input.dueAt) : null }
        : {}),
      ...(input.gracePeriodEndsAt !== undefined
        ? {
            gracePeriodEndsAt: input.gracePeriodEndsAt ? new Date(input.gracePeriodEndsAt) : null,
          }
        : {}),
      ...(input.restrictAccess !== undefined
        ? { accessRestrictedAt: input.restrictAccess ? now : null }
        : {}),
    };

    if (input.simulationPreset === "RESET_OPEN") {
      const orgTerms = await tx.academicTerm.findMany({
        where: { branch: { organizationId: existing.organizationId } },
        select: {
          sequenceNumber: true,
          startDate: true,
          endDate: true,
          academicSession: { select: { startDate: true } },
        },
      });
      const expectedWindow = resolveExpectedWindowFromTerms(
        orgTerms,
        existing.periodCode,
        existing.termSequence,
        now,
      );
      patch = {
        status: "OPEN",
        dueAt: expectedWindow?.dueAt ?? null,
        gracePeriodEndsAt: expectedWindow?.gracePeriodEndsAt ?? null,
        accessRestrictedAt: null,
      };
    } else if (input.simulationPreset === "SIMULATE_GRACE_PERIOD") {
      patch = {
        status: "GRACE_PERIOD",
        dueAt: new Date(now.getTime() - 2 * dayMs),
        gracePeriodEndsAt: new Date(now.getTime() + 7 * dayMs),
        accessRestrictedAt: null,
      };
    } else if (input.simulationPreset === "SIMULATE_OVERDUE_RESTRICT") {
      patch = {
        status: "OVERDUE",
        dueAt: new Date(now.getTime() - 16 * dayMs),
        gracePeriodEndsAt: new Date(now.getTime() - 1 * dayMs),
        accessRestrictedAt: now,
      };
    } else if (
      (input.dueAt !== undefined || input.gracePeriodEndsAt !== undefined) &&
      input.restrictAccess !== true &&
      existing.status !== "SUSPENDED" &&
      !input.status
    ) {
      // Allow moving due/grace dates forward to clear overdue restriction cleanly before recalculating
      if (!nextGrace || now <= nextGrace) {
        patch.status = "OPEN";
        patch.accessRestrictedAt = null;
      }
    }

    const updated = await tx.organizationBillingPeriod.update({
      where: { id: periodId },
      data: patch,
    });

    if (
      input.simulationPreset === "RESET_OPEN" ||
      (!input.simulationPreset &&
        !input.status &&
        (input.dueAt !== undefined || input.gracePeriodEndsAt !== undefined))
    ) {
      const recalc = await recalculatePeriodStatusTx(tx, periodId);
      if (recalc) {
        return {
          period: { ...updated, status: recalc.status, accessRestrictedAt: recalc.accessRestrictedAt },
        };
      }
    }

    return { period: updated };
  });
}

export async function processGatewayWebhook(
  providerCode: string,
  headers: Record<string, string | string[] | undefined>,
  rawBody: unknown,
) {
  const adapter = getPaymentProviderAdapter(providerCode);
  const parsed = await adapter.verifyWebhookAndParse(headers, rawBody);
  const prisma = getPrismaClient();

  const normalizedProvider = adapter.providerCode;
  const payloadHash =
    parsed.payloadHash ||
    createHash("sha256").update(JSON.stringify(rawBody ?? {})).digest("hex");

  return prisma.$transaction(async (tx) => {
    const existingWebhook = await tx.paymentWebhookEvent.findUnique({
      where: {
        provider_providerEventId: {
          provider: normalizedProvider,
          providerEventId: parsed.providerEventId,
        },
      },
    });

    if (existingWebhook && existingWebhook.processingStatus === "PROCESSED") {
      return { idempotentReplay: true, processingStatus: "PROCESSED" };
    }

    let payment = await tx.termBillingPayment.findUnique({
      where: { paymentReference: parsed.paymentReference },
    });
    if (!payment) {
      payment = await tx.termBillingPayment.findFirst({
        where: {
          metadataJson: { path: ["batchReference"], equals: parsed.paymentReference },
        },
        orderBy: { createdAt: "asc" },
      });
    }

    const webhookEvent =
      existingWebhook ??
      (await tx.paymentWebhookEvent.create({
        data: {
          provider: normalizedProvider,
          providerEventId: parsed.providerEventId,
          eventType: parsed.eventType,
          payloadHash,
          payloadJson: parsed.rawPayload as Prisma.InputJsonValue,
          signatureVerifiedAt: new Date(),
          processingStatus: "PROCESSING",
          attemptCount: 1,
          termBillingPaymentId: payment?.id ?? null,
        },
      }));

    if (!payment) {
      await tx.paymentWebhookEvent.update({
        where: { id: webhookEvent.id },
        data: {
          processingStatus: "IGNORED",
          lastError: `Unknown payment reference ${parsed.paymentReference}`,
          processedAt: new Date(),
        },
      });
      return { idempotentReplay: false, processingStatus: "IGNORED" };
    }

    const batchReference = (payment.metadataJson as Record<string, unknown> | null)?.batchReference;
    const siblingPayments =
      typeof batchReference === "string" && batchReference.trim()
        ? await tx.termBillingPayment.findMany({
            where: {
              organizationId: payment.organizationId,
              status: { in: ["PENDING", "INITIATED"] },
              metadataJson: { path: ["batchReference"], equals: batchReference },
            },
            orderBy: { createdAt: "asc" },
          })
        : [payment];
    const targetPayments = siblingPayments.some((p) => p.id === payment.id)
      ? siblingPayments
      : [payment, ...siblingPayments];

    if (parsed.outcome === "SUCCEEDED") {
      for (const target of targetPayments) {
        if (target.status !== "SUCCESS") {
          await settleTermBillingPaymentTx(tx, target.initiatedByAccountId ?? payment.initiatedByAccountId ?? "", target, {
            verifiedEvidenceReference: `WEBHOOK:${normalizedProvider}:${parsed.providerEventId}`,
            providerTransactionId: parsed.providerTransactionId,
          });
        }
      }
    } else if (parsed.outcome === "FAILED") {
      for (const target of targetPayments) {
        if (target.status === "PENDING" || target.status === "INITIATED") {
          await tx.termBillingPayment.update({
            where: { id: target.id },
            data: {
              status: "FAILED",
              providerTransactionId: parsed.providerTransactionId,
              failureReason: parsed.failureReason ?? "Gateway reported failure",
              resolvedAt: new Date(),
            },
          });
        }
      }
    }

    await tx.paymentWebhookEvent.update({
      where: { id: webhookEvent.id },
      data: {
        processingStatus: "PROCESSED",
        processedAt: new Date(),
        termBillingPaymentId: payment.id,
      },
    });

    return {
      idempotentReplay: false,
      processingStatus: "PROCESSED",
      settledCount: parsed.outcome === "SUCCEEDED" ? targetPayments.length : 0,
    };
  });
}
