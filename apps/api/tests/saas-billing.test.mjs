import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { disconnectPrisma } from "@bolxolve/database";
import {
  bootstrapTenantWorkspace,
  HttpSessionClient,
  startEphemeralTestServer,
} from "./helpers/http-fixture.mjs";
import {
  registerPaymentProviderAdapter,
  unregisterPaymentProviderAdapter,
} from "../dist/modules/saas/payment-gateway.adapter.js";

const dbUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

test(
  "Slice 8 E2E: per-student term pricing, private agreements, multi-branch calendars, live ledger, manual credits, idempotent payments & historical invoices",
  { skip: !dbUrl },
  async () => {
    const { prisma, server, baseUrl } = await startEphemeralTestServer(dbUrl);

    try {
      // Bootstrap Organization 1 (already creates Branch A + Branch B)
      const ws1 = await bootstrapTenantWorkspace(prisma, baseUrl);
      const branchBId = ws1.branchBId;

      // Create an operational Branch Head on Branch B so Branch B can run its own academic calendar
      const branchBHeadRole = await prisma.role.findFirst({
        where: { branchId: branchBId, name: "Branch Head" },
      });
      assert.ok(branchBHeadRole);
      const headBTemp = "HeadBTemp#2026";
      const headBCreate = await ws1.orgClient.request("POST", "/api/v1/accounts", {
        fullName: `Head B ${ws1.suffix}`,
        scopeType: "BRANCH",
        branchId: branchBId,
        roleIds: [branchBHeadRole.id],
        password: headBTemp,
      });
      assert.equal(headBCreate.status, 201);
      const branchBHeadClient = new HttpSessionClient(baseUrl);
      await branchBHeadClient.request("POST", "/api/v1/auth/login", {
        username: headBCreate.data.account.username,
        password: headBTemp,
      });
      await branchBHeadClient.request("POST", "/api/v1/auth/change-password", {
        currentPassword: headBTemp,
        newPassword: "HeadBStrong#2026",
      });

      // Bootstrap Organization 2 for strict tenant isolation + private agreement checks
      const ws2 = await bootstrapTenantWorkspace(prisma, baseUrl);

      // 1. Platform configures initial standard pricing (NGN 500.00 = 50000 minor) without hardcoding in backend
      const stdRate1 = await ws1.platClient.request(
        "POST",
        "/api/v1/saas/platform/pricing/standard",
        {
          currencyCode: "NGN",
          unitAmountMinor: 50000,
          notes: "Initial standard per-student term pricing",
        },
      );
      assert.equal(stdRate1.status, 201);

      // Non-platform org owner CANNOT configure platform pricing -> 403
      const forbiddenPricing = await ws1.orgClient.request(
        "POST",
        "/api/v1/saas/platform/pricing/standard",
        { currencyCode: "NGN", unitAmountMinor: 10000 },
      );
      assert.equal(forbiddenPricing.status, 403);

      // Private negotiated pricing on Org 2 ONLY (20% discount -> 40000 minor at 50000 std, 60000 minor at 75000 std)
      const org2Agr = await ws1.platClient.request(
        "POST",
        "/api/v1/saas/platform/pricing/agreements",
        {
          organizationId: ws2.orgId,
          pricingMode: "PERCENTAGE_DISCOUNT",
          currencyCode: "NGN",
          discountBps: 2000,
          internalNotes: "CONFIDENTIAL: 20% partner school agreement",
        },
      );
      assert.equal(org2Agr.status, 201);

      // Create sessions + classes on Org 1 Branch A and Branch B with DIFFERENT term names and dates
      const sessA = await ws1.branchHeadClient.request("POST", "/api/v1/academics/sessions", {
        name: "2026/2027 Session",
        startDate: "2026-09-01",
        endDate: "2027-07-31",
      });
      assert.equal(sessA.status, 201);
      await ws1.branchHeadClient.request(
        "POST",
        `/api/v1/academics/sessions/${sessA.data.session.id}/activate`,
        { completePreviousActive: true },
      );
      const termA1 = await ws1.branchHeadClient.request(
        "POST",
        `/api/v1/academics/sessions/${sessA.data.session.id}/terms`,
        {
          name: "First Term",
          sequenceNumber: 1,
          startDate: "2026-09-01",
          endDate: "2026-12-18",
          isPromotionTerm: false,
        },
      );
      // Future Term 2 stays DRAFT (must NOT bill upfront)
      const termA2 = await ws1.branchHeadClient.request(
        "POST",
        `/api/v1/academics/sessions/${sessA.data.session.id}/terms`,
        {
          name: "Second Term",
          sequenceNumber: 2,
          startDate: "2027-01-11",
          endDate: "2027-04-02",
          isPromotionTerm: false,
        },
      );
      const clsA = await ws1.branchHeadClient.request("POST", "/api/v1/academics/classes", {
        name: "JSS 1",
        code: "JSS1",
      });

      // Branch B has different term dates & name ("Michaelmas Term": 2026-09-14 -> 2026-12-22)
      const sessB = await branchBHeadClient.request("POST", "/api/v1/academics/sessions", {
        name: "2026/2027 Island",
        startDate: "2026-09-14",
        endDate: "2027-07-30",
      });
      assert.equal(sessB.status, 201);
      await branchBHeadClient.request(
        "POST",
        `/api/v1/academics/sessions/${sessB.data.session.id}/activate`,
        { completePreviousActive: true },
      );
      const termB1 = await branchBHeadClient.request(
        "POST",
        `/api/v1/academics/sessions/${sessB.data.session.id}/terms`,
        {
          name: "Michaelmas Term",
          sequenceNumber: 1,
          startDate: "2026-09-14",
          endDate: "2026-12-22",
          isPromotionTerm: false,
        },
      );
      const clsB = await branchBHeadClient.request("POST", "/api/v1/academics/classes", {
        name: "Primary 4",
        code: "PRY4",
      });

      // Activate Term A1 and Term B1
      await ws1.branchHeadClient.request(
        "POST",
        `/api/v1/academics/terms/${termA1.data.term.id}/activate`,
        { completePreviousActive: true },
      );
      await branchBHeadClient.request(
        "POST",
        `/api/v1/academics/terms/${termB1.data.term.id}/activate`,
        { completePreviousActive: true },
      );

      // Register Student 1 & Student 2 on Branch A (NO results entered for them — must still count!)
      // Register Student 3 on Branch A WITHOUT session enrollment — must NOT count!
      const st1 = await ws1.branchHeadClient.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-B1-${randomUUID().slice(0, 6)}`,
        firstName: "Amina",
        lastName: "Bello",
        initialEnrollment: {
          academicSessionId: sessA.data.session.id,
          schoolClassId: clsA.data.schoolClass.id,
          enrollmentDate: "2026-09-05",
        },
      });
      assert.equal(st1.status, 201);

      const st2 = await ws1.branchHeadClient.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-B2-${randomUUID().slice(0, 6)}`,
        firstName: "Tunde",
        lastName: "Bakare",
        initialEnrollment: {
          academicSessionId: sessA.data.session.id,
          schoolClassId: clsA.data.schoolClass.id,
          enrollmentDate: "2026-09-06",
        },
      });
      assert.equal(st2.status, 201);

      const stUnenrolled = await ws1.branchHeadClient.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-UN-${randomUUID().slice(0, 6)}`,
        firstName: "Kemi",
        lastName: "Ade",
      });
      assert.equal(stUnenrolled.status, 201);

      // Register Student 4 on Branch B (Michaelmas Term) -> multi-branch consolidation!
      const st4B = await branchBHeadClient.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-ISL-${randomUUID().slice(0, 6)}`,
        firstName: "Emeka",
        lastName: "Obi",
        initialEnrollment: {
          academicSessionId: sessB.data.session.id,
          schoolClassId: clsB.data.schoolClass.id,
          enrollmentDate: "2026-09-16",
        },
      });
      assert.equal(st4B.status, 201);

      // Verify live billing on Org 1: 3 students total (2 Branch A + 1 Branch B, NOT stUnenrolled) * 50000 = 150000
      const billRes1 = await ws1.orgClient.request("GET", "/api/v1/saas/org/billing");
      assert.equal(billRes1.status, 200);
      assert.equal(billRes1.data.periods.length, 1);
      const period = billRes1.data.periods[0];
      assert.equal(period.registeredStudentsCount, 3);
      assert.equal(period.chargesTotalMinor, 150000);
      assert.equal(period.outstandingBalanceMinor, 150000);
      assert.equal(period.branchBreakdown.length, 2);

      // Issue immutable Invoice Snapshot #1 at 3 students / 150000
      const inv1Res = await ws1.orgClient.request(
        "POST",
        `/api/v1/saas/org/billing/periods/${period.id}/invoices`,
        { documentType: "INVOICE" },
      );
      assert.equal(inv1Res.status, 201);
      const inv1Id = inv1Res.data.document.id;
      assert.equal(inv1Res.data.document.studentCountSnapshot, 3);
      assert.equal(inv1Res.data.document.chargesTotalMinor, 150000);

      // Payment initiation (PENDING) does NOT reduce balance until confirmed
      const payInit1 = await ws1.orgClient.request(
        "POST",
        `/api/v1/saas/org/billing/periods/${period.id}/payments/initiate`,
        {
          amountMinor: 150000,
          providerCode: "MANUAL_BANK_TRANSFER",
          idempotencyKey: `init-pay-1-${randomUUID()}`,
        },
      );
      assert.equal(payInit1.status, 201);
      assert.equal(payInit1.data.payment.status, "PENDING");

      const stillUnpaid = await ws1.orgClient.request("GET", "/api/v1/saas/org/billing");
      assert.equal(stillUnpaid.data.periods[0].outstandingBalanceMinor, 150000);

      // Platform confirms payment twice (idempotency test!) -> balance drops ONCE to 0, period becomes PAID
      const confirm1 = await ws1.platClient.request(
        "POST",
        `/api/v1/saas/platform/payments/${payInit1.data.payment.id}/confirm`,
        {
          verifiedEvidenceReference: "NIBSS-TXN-991001",
          idempotencyKey: "confirm-key-1",
        },
      );
      assert.equal(confirm1.status, 200);
      assert.equal(confirm1.data.alreadyConfirmed, false);

      const confirmReplay = await ws1.platClient.request(
        "POST",
        `/api/v1/saas/platform/payments/${payInit1.data.payment.id}/confirm`,
        {
          verifiedEvidenceReference: "NIBSS-TXN-991001",
          idempotencyKey: "confirm-key-1",
        },
      );
      assert.equal(confirmReplay.status, 200);
      assert.equal(confirmReplay.data.alreadyConfirmed, true);

      const afterPaid = await ws1.orgClient.request("GET", "/api/v1/saas/org/billing");
      assert.equal(afterPaid.data.periods[0].paymentsTotalMinor, 150000);
      assert.equal(afterPaid.data.periods[0].outstandingBalanceMinor, 0);
      assert.equal(afterPaid.data.periods[0].status, "PAID");

      // Re-triggering term activation (duplicate enrollment sync check) does NOT double-charge!
      await ws1.branchHeadClient.request(
        "POST",
        `/api/v1/academics/terms/${termA1.data.term.id}/activate`,
        { completePreviousActive: true },
      );
      const afterIdempotentSync = await ws1.orgClient.request("GET", "/api/v1/saas/org/billing");
      assert.equal(afterIdempotentSync.data.periods[0].registeredStudentsCount, 3);
      assert.equal(afterIdempotentSync.data.periods[0].chargesTotalMinor, 150000);

      // Now enroll an additional student AFTER full payment -> creates new outstanding balance (+50000)!
      const st5Additional = await ws1.branchHeadClient.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-ADD-${randomUUID().slice(0, 6)}`,
        firstName: "Sadiq",
        lastName: "Musa",
        initialEnrollment: {
          academicSessionId: sessA.data.session.id,
          schoolClassId: clsA.data.schoolClass.id,
          enrollmentDate: "2026-10-01",
        },
      });
      assert.equal(st5Additional.status, 201);

      const afterAdditional = await ws1.orgClient.request("GET", "/api/v1/saas/org/billing");
      assert.equal(afterAdditional.data.periods[0].registeredStudentsCount, 4);
      assert.equal(afterAdditional.data.periods[0].chargesTotalMinor, 200000);
      assert.equal(afterAdditional.data.periods[0].paymentsTotalMinor, 150000);
      assert.equal(afterAdditional.data.periods[0].outstandingBalanceMinor, 50000);
      assert.equal(afterAdditional.data.periods[0].status, "PARTIALLY_PAID");

      // Historical Invoice #1 STILL unchanged (3 students, 150000)
      const inv1Check = await ws1.orgClient.request(
        "GET",
        `/api/v1/saas/org/billing/documents/${inv1Id}`,
      );
      assert.equal(inv1Check.status, 200);
      assert.equal(inv1Check.data.document.studentCountSnapshot, 3);
      assert.equal(inv1Check.data.document.chargesTotalMinor, 150000);

      // Withdraw Student 5 (0 scores recorded) -> automatic withdrawal credit waives charge in ACTIVE term
      const withdrawRes = await ws1.branchHeadClient.request(
        "POST",
        `/api/v1/students/enrollments/${st5Additional.data.enrollment.id}/withdraw`,
        {},
      );
      assert.equal(withdrawRes.status, 200);
      assert.equal(withdrawRes.data.billingDecision.autoWaivedCount, 1);
      const afterWithdraw = await ws1.orgClient.request("GET", "/api/v1/saas/org/billing");
      assert.equal(afterWithdraw.data.periods[0].chargesTotalMinor, 200000);
      assert.equal(afterWithdraw.data.periods[0].creditsTotalMinor, 50000);
      assert.equal(afterWithdraw.data.periods[0].outstandingBalanceMinor, 0);

      // Reinstate Student 5 -> anti-bypass re-charges the auto-waived active term!
      const reinstateRes = await ws1.branchHeadClient.request(
        "POST",
        `/api/v1/students/enrollments/${st5Additional.data.enrollment.id}/reinstate`,
        {},
      );
      assert.equal(reinstateRes.status, 200);
      const afterReinstate = await ws1.orgClient.request("GET", "/api/v1/saas/org/billing");
      assert.equal(afterReinstate.data.periods[0].chargesTotalMinor, 250000);
      assert.equal(afterReinstate.data.periods[0].creditsTotalMinor, 50000);
      assert.equal(afterReinstate.data.periods[0].outstandingBalanceMinor, 50000);

      // Org Owner CANNOT issue a manual billing credit (403)
      const orgForbiddenCredit = await ws1.orgClient.request(
        "POST",
        "/api/v1/saas/platform/credits",
        {
          organizationId: ws1.orgId,
          organizationBillingPeriodId: period.id,
          amountMinor: 50000,
          reason: "Self credit attempt",
        },
      );
      assert.equal(orgForbiddenCredit.status, 403);

      // Missing reason on credit -> 400
      const missingReasonCredit = await ws1.platClient.request(
        "POST",
        "/api/v1/saas/platform/credits",
        {
          organizationId: ws1.orgId,
          organizationBillingPeriodId: period.id,
          amountMinor: 50000,
          reason: "",
        },
      );
      assert.equal(missingReasonCredit.status, 400);

      // Platform Admin issues manual credit -> net balance reduces cleanly to 0
      const platDetail = await ws1.platClient.request(
        "GET",
        `/api/v1/saas/platform/organizations/${ws1.orgId}/billing`,
      );
      const st5Charge = platDetail.data.periods[0].charges.find(
        (c) => c.studentEnrollmentId === st5Additional.data.enrollment.id,
      );
      assert.ok(st5Charge);

      const creditOk = await ws1.platClient.request("POST", "/api/v1/saas/platform/credits", {
        organizationId: ws1.orgId,
        organizationBillingPeriodId: period.id,
        termEnrollmentChargeId: st5Charge.id,
        amountMinor: 50000,
        reason: "Verified student withdrawal credit",
      });
      assert.equal(creditOk.status, 201);
      assert.equal(creditOk.data.periodSummary.chargesTotalMinor, 250000);
      assert.equal(creditOk.data.periodSummary.creditsTotalMinor, 100000);
      assert.equal(creditOk.data.periodSummary.outstandingBalanceMinor, 0);

      // Change standard platform pricing to NGN 750.00 -> existing historical charges stay at 250000!
      const stdRate2 = await ws1.platClient.request(
        "POST",
        "/api/v1/saas/platform/pricing/standard",
        { currencyCode: "NGN", unitAmountMinor: 75000 },
      );
      assert.equal(stdRate2.status, 201);
      const afterPriceUpdate = await ws1.orgClient.request("GET", "/api/v1/saas/org/billing");
      assert.equal(afterPriceUpdate.data.periods[0].chargesTotalMinor, 250000);
      assert.equal(afterPriceUpdate.data.applicablePricing.unitPriceMinor, 75000);

      // Combined multi-term payment test: activate Term 2 and Term 3 -> pay ALL outstanding fees at once
      assert.equal(
        (
          await ws1.branchHeadClient.request(
            "POST",
            `/api/v1/academics/terms/${termA2.data.term.id}/activate`,
            { completePreviousActive: true },
          )
        ).status,
        200,
      );

      const termA3 = await ws1.branchHeadClient.request(
        "POST",
        `/api/v1/academics/sessions/${sessA.data.session.id}/terms`,
        {
          name: "Third Term",
          sequenceNumber: 3,
          startDate: "2027-04-20",
          endDate: "2027-07-20",
        },
      );
      assert.equal(termA3.status, 201);
      assert.equal(
        (
          await ws1.branchHeadClient.request(
            "POST",
            `/api/v1/academics/terms/${termA3.data.term.id}/activate`,
            { completePreviousActive: true },
          )
        ).status,
        200,
      );

      const multiTermUnpaid = await ws1.orgClient.request("GET", "/api/v1/saas/org/billing");
      const t2Out =
        multiTermUnpaid.data.periods.find((p) => p.termSequence === 2)?.outstandingBalanceMinor ?? 0;
      const t3Out =
        multiTermUnpaid.data.periods.find((p) => p.termSequence === 3)?.outstandingBalanceMinor ?? 0;
      assert.ok(t2Out > 0);
      assert.ok(t3Out > 0);

      const combinedPayRes = await ws1.orgClient.request(
        "POST",
        "/api/v1/saas/org/billing/payments/initiate",
        {
          providerCode: "MANUAL_BANK_TRANSFER",
          idempotencyKey: `comb-pay-${randomUUID()}`,
        },
      );
      assert.equal(combinedPayRes.status, 201);
      assert.equal(combinedPayRes.data.payments.length, 2);
      assert.equal(combinedPayRes.data.totalAmountMinor, t2Out + t3Out);

      const confirmCombined = await ws1.platClient.request(
        "POST",
        `/api/v1/saas/platform/payments/${combinedPayRes.data.payments[0].id}/confirm`,
        { verifiedEvidenceReference: "NIBSS-BATCH-ALL-001" },
      );
      assert.equal(confirmCombined.status, 200);
      assert.equal(confirmCombined.data.settledBatchCount, 2);

      const afterCombinedPaid = await ws1.orgClient.request("GET", "/api/v1/saas/org/billing");
      for (const p of afterCombinedPaid.data.periods) {
        assert.equal(p.outstandingBalanceMinor, 0);
        assert.equal(p.status, "PAID");
      }

      // Org 2 uses its private negotiated 20% discount (75000 -> 60000) and CANNOT see confidential internal notes!
      const sessOrg2 = await ws2.branchHeadClient.request("POST", "/api/v1/academics/sessions", {
        name: "2026/2027 Org2",
        startDate: "2026-09-01",
        endDate: "2027-07-31",
      });
      await ws2.branchHeadClient.request(
        "POST",
        `/api/v1/academics/sessions/${sessOrg2.data.session.id}/activate`,
        { completePreviousActive: true },
      );
      const termOrg2 = await ws2.branchHeadClient.request(
        "POST",
        `/api/v1/academics/sessions/${sessOrg2.data.session.id}/terms`,
        {
          name: "Term 1",
          sequenceNumber: 1,
          startDate: "2026-09-01",
          endDate: "2026-12-18",
          isPromotionTerm: false,
        },
      );
      await ws2.branchHeadClient.request(
        "POST",
        `/api/v1/academics/terms/${termOrg2.data.term.id}/activate`,
        { completePreviousActive: true },
      );
      const clsOrg2 = await ws2.branchHeadClient.request("POST", "/api/v1/academics/classes", {
        name: "JSS 1",
        code: "JSS1",
      });
      await ws2.branchHeadClient.request("POST", "/api/v1/students", {
        admissionNumber: `ORG2-${randomUUID().slice(0, 6)}`,
        firstName: "Zainab",
        lastName: "Yusuf",
        initialEnrollment: {
          academicSessionId: sessOrg2.data.session.id,
          schoolClassId: clsOrg2.data.schoolClass.id,
          enrollmentDate: "2026-09-02",
        },
      });

      const org2Billing = await ws2.orgClient.request("GET", "/api/v1/saas/org/billing");
      assert.equal(org2Billing.status, 200);
      assert.equal(org2Billing.data.applicablePricing.unitPriceMinor, 60000);
      assert.equal(org2Billing.data.applicablePricing.internalNotes, undefined);
      assert.equal(org2Billing.data.periods[0].chargesTotalMinor, 60000);

      // Tenant Isolation: Org 2 cannot read Org 1's issued invoice document (403) & branch head cannot read org billing (403)
      const crossDoc = await ws2.orgClient.request(
        "GET",
        `/api/v1/saas/org/billing/documents/${inv1Id}`,
      );
      assert.equal(crossDoc.status, 403);
      const branchForbidden = await ws1.branchHeadClient.request("GET", "/api/v1/saas/org/billing");
      assert.equal(branchForbidden.status, 403);

      // Gateway adapter replaceability + webhook replay idempotency test (cleanly unregistered in finally)
      registerPaymentProviderAdapter({
        providerCode: "TEST_ADAPTER",
        displayName: "Test Adapter",
        onlineCheckoutSupported: true,
        async initiatePayment(req) {
          return {
            providerCode: "TEST_ADAPTER",
            providerReference: req.paymentReference,
            checkoutUrl: "https://example.invalid/pay",
            requiresManualConfirmation: false,
            instructions: "Redirect",
          };
        },
        async verifyWebhookAndParse(_headers, rawBody) {
          return {
            providerEventId: rawBody.eventId,
            eventType: "charge.success",
            paymentReference: rawBody.paymentReference,
            providerTransactionId: rawBody.txnId,
            outcome: "SUCCEEDED",
            payloadHash: "hash-123",
            rawPayload: rawBody,
          };
        },
      });

      try {
        const org2PayInit = await ws2.orgClient.request(
          "POST",
          `/api/v1/saas/org/billing/periods/${org2Billing.data.periods[0].id}/payments/initiate`,
          { amountMinor: 60000, providerCode: "TEST_ADAPTER" },
        );
        assert.equal(org2PayInit.status, 201);
        const ref = org2PayInit.data.payment.paymentReference;
        const anonClient = new HttpSessionClient(baseUrl);
        const whPayload = {
          eventId: `evt-${randomUUID().slice(0, 8)}`,
          paymentReference: ref,
          txnId: `gw-${randomUUID().slice(0, 8)}`,
        };
        const wh1 = await anonClient.request("POST", "/api/v1/saas/webhooks/TEST_ADAPTER", whPayload);
        assert.equal(wh1.status, 200);
        assert.equal(wh1.data.idempotentReplay, false);

        const whReplay = await anonClient.request(
          "POST",
          "/api/v1/saas/webhooks/TEST_ADAPTER",
          whPayload,
        );
        assert.equal(whReplay.status, 200);
        assert.equal(whReplay.data.idempotentReplay, true);

        const org2Settled = await ws2.orgClient.request("GET", "/api/v1/saas/org/billing");
        assert.equal(org2Settled.data.periods[0].paymentsTotalMinor, 60000);
        assert.equal(org2Settled.data.periods[0].outstandingBalanceMinor, 0);
        assert.equal(org2Settled.data.periods[0].status, "PAID");
      } finally {
        unregisterPaymentProviderAdapter("TEST_ADAPTER");
      }

      // Term-scoped Billing Lifecycle (Paid Term 1 stays accessible while Term 2 is Grace/Overdue), SIMULATED_CHECKOUT & Auto Withdrawal Waiver
      const termOrg2T2 = await ws2.branchHeadClient.request(
        "POST",
        `/api/v1/academics/sessions/${sessOrg2.data.session.id}/terms`,
        {
          name: "Term 2",
          sequenceNumber: 2,
          startDate: "2027-01-10",
          endDate: "2027-04-10",
          isPromotionTerm: false,
        },
      );
      assert.equal(termOrg2T2.status, 201);
      const actT2Res = await ws2.branchHeadClient.request(
        "POST",
        `/api/v1/academics/terms/${termOrg2T2.data.term.id}/activate`,
        { completePreviousActive: true },
      );
      assert.equal(actT2Res.status, 200);

      const ws2T2Billing = await ws2.orgClient.request("GET", "/api/v1/saas/org/billing");
      const ws2PeriodT2 = ws2T2Billing.data.periods.find((p) => p.termSequence === 2);
      assert.ok(ws2PeriodT2);
      assert.ok(ws2PeriodT2.outstandingBalanceMinor > 0);
      assert.equal(ws2T2Billing.data.lifecycleState.state, "OK");

      // 1. Simulate GRACE_PERIOD on Term 2 ONLY -> Term 1 (PAID) custom PDF NOT blocked by billing, Term 2 batch/custom PDF blocked (403), student registration allowed (201)
      const simGraceRes = await ws1.platClient.request(
        "PATCH",
        `/api/v1/saas/platform/periods/${ws2PeriodT2.id}/access`,
        { simulationPreset: "SIMULATE_GRACE_PERIOD" },
      );
      assert.equal(simGraceRes.status, 200);
      assert.equal(simGraceRes.data.period.status, "GRACE_PERIOD");

      const graceBillingCheck = await ws2.orgClient.request("GET", "/api/v1/saas/org/billing");
      assert.equal(graceBillingCheck.data.lifecycleState.state, "GRACE_PERIOD");
      assert.equal(graceBillingCheck.data.lifecycleState.resultViewingBlocked, true);
      assert.equal(graceBillingCheck.data.lifecycleState.writeOperationsBlocked, false);

      // Listing report cards remains available (200) so paid historical terms stay visible
      const reportsListDuringGrace = await ws2.branchHeadClient.request("GET", "/api/v1/reports/cards");
      assert.equal(reportsListDuringGrace.status, 200);

      // Generating reports specifically for Term 2 (grace locked) returns 403
      const genT2Blocked = await ws2.branchHeadClient.request("POST", "/api/v1/reports/batches", {
        reportScope: "TERM",
        academicTermId: termOrg2T2.data.term.id,
        schoolClassId: clsOrg2.data.schoolClass.id,
      });
      assert.equal(genT2Blocked.status, 403);

      // Generating for Term 1 (already PAID) is NOT blocked by billing (422 only because no subjects created in clsOrg2)
      const genT1Allowed = await ws2.branchHeadClient.request("POST", "/api/v1/reports/batches", {
        reportScope: "TERM",
        academicTermId: termOrg2.data.term.id,
        schoolClassId: clsOrg2.data.schoolClass.id,
      });
      assert.notEqual(genT1Allowed.status, 403);

      // New student registration stays OPEN during GRACE_PERIOD
      const ws2St2 = await ws2.branchHeadClient.request("POST", "/api/v1/students", {
        admissionNumber: `ORG2-ST2-${randomUUID().slice(0, 6)}`,
        firstName: "Chidi",
        lastName: "Okafor",
        initialEnrollment: {
          academicSessionId: sessOrg2.data.session.id,
          schoolClassId: clsOrg2.data.schoolClass.id,
          enrollmentDate: "2027-01-12",
        },
      });
      assert.equal(ws2St2.status, 201);

      // 2. Simulate OVERDUE & RESTRICTED on Term 2 -> student admissions blocked (403)
      const simOverdueRes = await ws1.platClient.request(
        "PATCH",
        `/api/v1/saas/platform/periods/${ws2PeriodT2.id}/access`,
        { simulationPreset: "SIMULATE_OVERDUE_RESTRICT" },
      );
      assert.equal(simOverdueRes.status, 200);
      assert.equal(simOverdueRes.data.period.status, "OVERDUE");

      const overdueAdmissionAttempt = await ws2.branchHeadClient.request("POST", "/api/v1/students", {
        admissionNumber: `ORG2-BLK-${randomUUID().slice(0, 6)}`,
        firstName: "Blocked",
        lastName: "Student",
        initialEnrollment: {
          academicSessionId: sessOrg2.data.session.id,
          schoolClassId: clsOrg2.data.schoolClass.id,
          enrollmentDate: "2027-01-13",
        },
      });
      assert.equal(overdueAdmissionAttempt.status, 403);

      // Overdue orgs (Org Owner or Branch Head) also cannot create sessions or terms until settled
      const overdueCreateSessionOwner = await ws2.orgClient.request(
        "POST",
        "/api/v1/academics/sessions",
        {
          branchId: ws2.branchAId,
          name: "2028/2029",
          startDate: "2028-09-01",
          endDate: "2029-07-31",
        },
      );
      assert.equal(overdueCreateSessionOwner.status, 403);

      const overdueCreateTermHead = await ws2.branchHeadClient.request(
        "POST",
        `/api/v1/academics/sessions/${sessOrg2.data.session.id}/terms`,
        {
          name: "Third Term",
          sequenceNumber: 3,
          startDate: "2027-04-20",
          endDate: "2027-07-20",
        },
      );
      assert.equal(overdueCreateTermHead.status, 403);

      // 3. Auto withdrawal decision: withdrawing ws2St2 (0 inputted scores) in active Term 2 auto-waives Term 2 charge without manual review
      const withdrawSt2Res = await ws2.branchHeadClient.request(
        "POST",
        `/api/v1/students/enrollments/${ws2St2.data.enrollment.id}/withdraw`,
        {},
      );
      assert.equal(withdrawSt2Res.status, 200);
      assert.equal(withdrawSt2Res.data.billingDecision.autoWaivedCount, 1);

      const ws2AfterAutoWaive = await ws2.orgClient.request("GET", "/api/v1/saas/org/billing");
      const t2AfterWaive = ws2AfterAutoWaive.data.periods.find((p) => p.id === ws2PeriodT2.id);
      const st2T2Charge = t2AfterWaive.charges.find(
        (c) => c.studentEnrollmentId === ws2St2.data.enrollment.id,
      );
      assert.ok(st2T2Charge);
      assert.equal(st2T2Charge.status, "FULLY_CREDITED");

      // 4. Settle remaining Term 2 balance using SIMULATED_CHECKOUT -> automatically clears restriction & unlocks Term 2 reports!
      const remainingMinor = t2AfterWaive.outstandingBalanceMinor;
      assert.ok(remainingMinor > 0);

      const simInitRes = await ws2.orgClient.request(
        "POST",
        "/api/v1/saas/org/billing/payments/initiate",
        {
          periodIds: [ws2PeriodT2.id],
          amountMinor: remainingMinor,
          providerCode: "SIMULATED_CHECKOUT",
        },
      );
      assert.equal(simInitRes.status, 201);

      const anonSimClient = new HttpSessionClient(baseUrl);
      const simWebhookRes = await anonSimClient.request(
        "POST",
        "/api/v1/saas/webhooks/SIMULATED_CHECKOUT",
        {
          eventId: `sim-evt-${randomUUID().slice(0, 8)}`,
          paymentReference: simInitRes.data.groupReference,
          outcome: "SUCCEEDED",
        },
      );
      assert.equal(simWebhookRes.status, 200);

      const ws2Unlocked = await ws2.orgClient.request("GET", "/api/v1/saas/org/billing");
      const t2Unlocked = ws2Unlocked.data.periods.find((p) => p.id === ws2PeriodT2.id);
      assert.equal(t2Unlocked.outstandingBalanceMinor, 0);
      assert.equal(t2Unlocked.status, "PAID");
      assert.equal(t2Unlocked.accessRestrictedAt, null);
      assert.equal(ws2Unlocked.data.lifecycleState.state, "OK");

      const genT2AfterUnlock = await ws2.branchHeadClient.request("POST", "/api/v1/reports/batches", {
        reportScope: "TERM",
        academicTermId: termOrg2T2.data.term.id,
        schoolClassId: clsOrg2.data.schoolClass.id,
      });
      assert.notEqual(genT2AfterUnlock.status, 403);
    } finally {
      await disconnectPrisma();
      server.close();
    }
  },
);
