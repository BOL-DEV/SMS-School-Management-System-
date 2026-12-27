import test from "node:test";
import assert from "node:assert/strict";
import { disconnectPrisma } from "@bolxolve/database";
import {
  bootstrapTenantWorkspace,
  HttpSessionClient,
  startEphemeralTestServer,
} from "./helpers/http-fixture.mjs";

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

test(
  "Slice 7 E2E: incomplete-subject report gate (SO-05), TERM & ANNUAL PDFs, signed downloads, InAppNotifications & self-only Student Portal",
  { skip: !testDatabaseUrl },
  async () => {
    const { prisma, server, baseUrl } = await startEphemeralTestServer(testDatabaseUrl);
    let suffix = "";

    try {
      const ws = await bootstrapTenantWorkspace(prisma, baseUrl, {
        resultEntryMode: "CLASS_TEACHER",
        approvalMode: "DIRECT_PUBLISH",
      });
      suffix = ws.suffix;
      const head = ws.branchHeadClient;

      const s1 = (
        await head.request("POST", "/api/v1/academics/sessions", {
          name: "2026/2027",
          startDate: "2026-09-01",
          endDate: "2027-07-31",
        })
      ).data.session;
      await head.request("POST", `/api/v1/academics/sessions/${s1.id}/activate`, {});
      const term1 = (
        await head.request("POST", `/api/v1/academics/sessions/${s1.id}/terms`, {
          name: "First Term",
          sequenceNumber: 1,
          startDate: "2026-09-01",
          endDate: "2026-12-18",
        })
      ).data.term;

      const jss1 = (
        await head.request("POST", "/api/v1/academics/classes", { name: "JSS 1", code: "JSS1" })
      ).data.schoolClass;
      const mathSub = (
        await head.request("POST", "/api/v1/academics/subjects", { name: "Mathematics", code: "MTH" })
      ).data.subject;
      const engSub = (
        await head.request("POST", "/api/v1/academics/subjects", { name: "English", code: "ENG" })
      ).data.subject;

      const csMath = (
        await head.request("POST", "/api/v1/academics/class-subjects", {
          schoolClassId: jss1.id,
          subjectId: mathSub.id,
          academicSessionId: s1.id,
        })
      ).data.classSubject;
      const csEng = (
        await head.request("POST", "/api/v1/academics/class-subjects", {
          schoolClassId: jss1.id,
          subjectId: engSub.id,
          academicSessionId: s1.id,
        })
      ).data.classSubject;

      // Enroll Student A & Student B
      const stuARes = await head.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-A-${suffix}`,
        firstName: "Aisha",
        lastName: "Danjuma",
        initialEnrollment: {
          academicSessionId: s1.id,
          schoolClassId: jss1.id,
          enrollmentDate: "2026-09-01",
        },
      });
      const stuBRes = await head.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-B-${suffix}`,
        firstName: "Kelechi",
        lastName: "Uche",
        initialEnrollment: {
          academicSessionId: s1.id,
          schoolClassId: jss1.id,
          enrollmentDate: "2026-09-01",
        },
      });
      const stuAId = stuARes.data.student.id;
      const stuBId = stuBRes.data.student.id;
      const enrollAId = stuARes.data.enrollment.id;

      // Teacher setup
      const ctRes = await head.request("POST", "/api/v1/teachers", {
        fullName: `Form Master ${suffix}`,
        password: "FormMaster#2026",
        roleNames: ["Class Teacher"],
      });
      await head.request("POST", "/api/v1/teachers/class-assignments", {
        teacherProfileId: ctRes.data.teacherProfile.id,
        schoolClassId: jss1.id,
        academicSessionId: s1.id,
        effectiveFrom: "2026-09-01",
      });
      const ctClient = new HttpSessionClient(baseUrl);
      await ctClient.request("POST", "/api/v1/auth/login", {
        username: ctRes.data.account.username,
        password: "FormMaster#2026",
      });
      await ctClient.request("POST", "/api/v1/auth/change-password", {
        currentPassword: "FormMaster#2026",
        newPassword: "FormMasterFinal#2026",
      });

      const scale = (
        await head.request("POST", "/api/v1/assessments/grading-scales", {
          name: "JSS Scale",
          version: 1,
          bands: [
            { minPercentage: 70, maxPercentage: 100, gradeLabel: "A", remark: "Excellent", displayOrder: 1 },
            { minPercentage: 0, maxPercentage: 69.99, gradeLabel: "B", remark: "Good", displayOrder: 2 },
          ],
        })
      ).data.gradingScale;
      await head.request("POST", `/api/v1/assessments/grading-scales/${scale.id}/activate`, {});

      // Publish ONLY Math first -> English is still missing!
      const mathStruct = (
        await head.request("POST", "/api/v1/assessments/structures", {
          classSubjectId: csMath.id,
          academicTermId: term1.id,
          gradingScaleId: scale.id,
          components: [{ name: "Exam", code: "EXAM", maxScore: 100, displayOrder: 1 }],
        })
      ).data.structure;
      const mathInit = await head.request("POST", "/api/v1/results/sheets/initialize", {
        classSubjectId: csMath.id,
        academicTermId: term1.id,
        assessmentStructureId: mathStruct.id,
      });
      await ctClient.request("PUT", `/api/v1/results/sheets/${mathInit.data.sheet.id}/scores`, {
        entries: mathInit.data.sheet.studentSubjectResults.map((r) => ({
          studentSubjectResultId: r.id,
          assessmentComponentId: mathStruct.components[0].id,
          entryStatus: "SCORED",
          score: 80,
        })),
      });
      await ctClient.request("POST", `/api/v1/results/sheets/${mathInit.data.sheet.id}/submit`, {});

      // Full batch generation fails (422) while ENG is still unpublished,
      // while Class Teacher can still release partial available results via /class-release!
      const blockedBatch = await head.request("POST", "/api/v1/reports/batches", {
        reportScope: "TERM",
        academicTermId: term1.id,
        schoolClassId: jss1.id,
        autoPublish: false,
      });
      assert.equal(blockedBatch.status, 422);
      assert.match(blockedBatch.data.error.message, /ENG/);

      const partialRelease = await ctClient.request("POST", "/api/v1/reports/class-release", {
        academicTermId: term1.id,
        schoolClassId: jss1.id,
      });
      assert.equal(partialRelease.status, 201);
      assert.equal(partialRelease.data.cards.length, 2);

      // Provision Student A & Student B portal logins BEFORE publishing final English subject
      // so publishing English auto-releases Term Report Cards and notifies students!
      const portARes = await head.request("POST", "/api/v1/portal/accounts/provision", {
        studentId: stuAId,
        password: "StudentA#2026",
      });
      const portBRes = await head.request("POST", "/api/v1/portal/accounts/provision", {
        studentId: stuBId,
        password: "StudentB#2026",
      });
      assert.equal(portARes.status, 201);
      assert.equal(portBRes.status, 201);
      const dupPortRes = await head.request("POST", "/api/v1/portal/accounts/provision", {
        studentId: stuAId,
        password: "StudentA#2026",
      });
      assert.equal(dupPortRes.status, 409);

      // Now publish English too (Student A = 90, Student B = 60) -> auto-generates & publishes TERM report cards!
      const engStruct = (
        await head.request("POST", "/api/v1/assessments/structures", {
          classSubjectId: csEng.id,
          academicTermId: term1.id,
          gradingScaleId: scale.id,
          components: [{ name: "Exam", code: "EXAM", maxScore: 100, displayOrder: 1 }],
        })
      ).data.structure;
      const engInit = await head.request("POST", "/api/v1/results/sheets/initialize", {
        classSubjectId: csEng.id,
        academicTermId: term1.id,
        assessmentStructureId: engStruct.id,
      });
      await ctClient.request("PUT", `/api/v1/results/sheets/${engInit.data.sheet.id}/scores`, {
        entries: engInit.data.sheet.studentSubjectResults.map((r) => ({
          studentSubjectResultId: r.id,
          assessmentComponentId: engStruct.components[0].id,
          entryStatus: "SCORED",
          score: r.studentEnrollment.student.id === stuAId ? 90 : 60,
        })),
      });
      await ctClient.request("POST", `/api/v1/results/sheets/${engInit.data.sheet.id}/submit`, {});

      // Comment for Student A
      await ctClient.request("PUT", "/api/v1/reports/comments", {
        studentEnrollmentId: enrollAId,
        academicTermId: term1.id,
        commentType: "CLASS_TEACHER",
        body: "Consistent term focus.",
      });

      const stuAClient = new HttpSessionClient(baseUrl);
      await stuAClient.request("POST", "/api/v1/auth/login", {
        username: portARes.data.account.username,
        password: "StudentA#2026",
      });
      await stuAClient.request("POST", "/api/v1/auth/change-password", {
        currentPassword: "StudentA#2026",
        newPassword: "StudentAFinal#2026",
      });

      // Student Portal defaults to enabled; disabling it rejects overview (403) until re-enabled
      assert.equal((await stuAClient.request("GET", "/api/v1/portal/me/overview")).status, 200);
      assert.equal(
        (await head.request("PUT", "/api/v1/portal/settings", { portalEnabled: false })).status,
        200,
      );
      assert.equal((await stuAClient.request("GET", "/api/v1/portal/me/overview")).status, 403);

      // Re-enable Student Portal
      assert.equal(
        (await head.request("PUT", "/api/v1/portal/settings", { portalEnabled: true })).status,
        200,
      );

      // Also generate ANNUAL report cards (auto-finalizes AnnualResult under the hood)
      // First configure Principal ranged comment rules aligned with the active JSS grading scale
      const rulesGetRes = await head.request("GET", "/api/v1/reports/principal-comment-rules");
      assert.equal(rulesGetRes.status, 200);
      assert.equal(rulesGetRes.data.activeGradingScale.bands.length, 2);

      const rulesPutRes = await head.request("PUT", "/api/v1/reports/principal-comment-rules", {
        rules: [
          {
            gradeLabel: "A",
            minPercentage: 75,
            maxPercentage: 100,
            comment: "Excellent result from the Principal range rule!",
          },
          {
            gradeLabel: "B",
            minPercentage: 0,
            maxPercentage: 74.99,
            comment: "Good effort, aim even higher next term.",
          },
        ],
      });
      assert.equal(rulesPutRes.status, 200);
      assert.equal(rulesPutRes.data.rules.length, 2);

      const annualBatch = await head.request("POST", "/api/v1/reports/batches", {
        reportScope: "ANNUAL",
        academicSessionId: s1.id,
        schoolClassId: jss1.id,
        autoPublish: true,
      });
      assert.equal(annualBatch.status, 201);
      assert.equal(annualBatch.data.cards.length, 2);
      const stuAAnnualCard = annualBatch.data.cards.find((c) => c.studentEnrollmentId === enrollAId);
      assert.ok(stuAAnnualCard);
      assert.ok(
        stuAAnnualCard.contentSnapshot.comments.some(
          (c) =>
            c.type === "BRANCH_HEAD" &&
            c.body === "Excellent result from the Principal range rule!",
        ),
      );
      const stuBAnnualCard = annualBatch.data.cards.find((c) => c.studentEnrollmentId !== enrollAId);
      assert.ok(stuBAnnualCard);
      assert.ok(
        stuBAnnualCard.contentSnapshot.comments.some(
          (c) =>
            c.type === "BRANCH_HEAD" &&
            c.body === "Good effort, aim even higher next term.",
        ),
      );
      const termCardsList = (await head.request("GET", "/api/v1/reports/cards")).data.cards;
      const stuBCard = termCardsList.find(
        (c) => c.studentEnrollmentId !== enrollAId && c.reportScope === "TERM" && c.status === "PUBLISHED",
      );

      // Student A sees own published Term + Annual + Report Cards (TERM auto-released + ANNUAL), and receives InAppNotifications!
      const stuOverview = await stuAClient.request("GET", "/api/v1/portal/me/overview");
      assert.equal(stuOverview.status, 200);
      assert.equal(stuOverview.data.student.id, stuAId);
      assert.equal(stuOverview.data.student.status, "ACTIVE");
      assert.equal(stuOverview.data.enrollments[0].enrollmentStatus, "ACTIVE");
      assert.deepEqual(stuOverview.data.positionPolicy, {
        showSubjectPosition: false,
        showClassPosition: false,
      });
      assert.equal(stuOverview.data.enrollments[0].offeredSubjects.length, 2);
      assert.equal(stuOverview.data.enrollments[0].publishedTermResults.length, 2);
      assert.ok(stuOverview.data.enrollments[0].publishedTermResults[0].academicTermId);
      assert.equal(stuOverview.data.enrollments[0].annualResult.overallAverageDisplay, 85);
      assert.equal(stuOverview.data.enrollments[0].publishedReportCards.length, 2);

      // Positions default to hidden when branch visibility toggles are false
      const hiddenPosRes = await stuAClient.request("POST", "/api/v1/portal/me/positions", {
        studentEnrollmentId: enrollAId,
        academicTermIds: [term1.id],
      });
      assert.equal(hiddenPosRes.status, 200);
      assert.deepEqual(hiddenPosRes.data, { classPosition: null, subjectPositions: {} });

      const notifs = await stuAClient.request("GET", "/api/v1/notifications");
      assert.equal(notifs.status, 200);
      assert.equal(notifs.data.unreadCount, 2);
      await stuAClient.request("POST", `/api/v1/notifications/${notifs.data.notifications[0].id}/read`, {});
      const notifsAfter = await stuAClient.request("GET", "/api/v1/notifications");
      assert.equal(notifsAfter.data.unreadCount, 1);

      // Student A can download own signed PDF (%PDF-1.4), and CANNOT request download URL for Student B's card (403)
      const stuACardId = stuOverview.data.enrollments[0].publishedReportCards[0].id;
      const signedRes = await stuAClient.request(
        "GET",
        `/api/v1/portal/me/report-cards/${stuACardId}/download-url`,
      );
      assert.equal(signedRes.status, 200);
      const pdfHttpRes = await fetch(`${baseUrl}${signedRes.data.downloadPath}`);
      assert.equal(pdfHttpRes.status, 200);
      assert.equal(pdfHttpRes.headers.get("content-type"), "application/pdf");
      const pdfText = await pdfHttpRes.text();
      assert.ok(pdfText.startsWith("%PDF-1.4"));

      assert.ok(stuBCard);
      const crossStudentAttempt = await stuAClient.request(
        "GET",
        `/api/v1/portal/me/report-cards/${stuBCard.id}/download-url`,
      );
      assert.equal(crossStudentAttempt.status, 403);

      // Branch Head can suspend Student A portal login (e.g. unpaid fees / suspension) -> revokes session & blocks login
      const suspendRes = await head.request(
        "PATCH",
        `/api/v1/accounts/${portARes.data.account.id}/status`,
        { status: "SUSPENDED" },
      );
      assert.equal(suspendRes.status, 200);
      assert.equal(suspendRes.data.account.status, "SUSPENDED");
      assert.equal((await stuAClient.request("GET", "/api/v1/portal/me/overview")).status, 401);
      const suspendedLogin = await stuAClient.request("POST", "/api/v1/auth/login", {
        username: portARes.data.account.username,
        password: "StudentAFinal#2026",
      });
      assert.equal(suspendedLogin.status, 403);

      // Reactivating restores portal login cleanly
      const reactivateRes = await head.request(
        "PATCH",
        `/api/v1/accounts/${portARes.data.account.id}/status`,
        { status: "ACTIVE" },
      );
      assert.equal(reactivateRes.status, 200);
      assert.equal(
        (
          await stuAClient.request("POST", "/api/v1/auth/login", {
            username: portARes.data.account.username,
            password: "StudentAFinal#2026",
          })
        ).status,
        200,
      );
      assert.equal((await stuAClient.request("GET", "/api/v1/portal/me/overview")).status, 200);

      // Branch Head can also suspend Student directly (even when portal login is not yet enabled)
      const stuCRes = await head.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-C-${suffix}`,
        firstName: "Zainab",
        lastName: "Musa",
        initialEnrollment: {
          academicSessionId: s1.id,
          schoolClassId: jss1.id,
          enrollmentDate: "2026-09-01",
        },
      });
      assert.equal(stuCRes.status, 201);
      const stuCId = stuCRes.data.student.id;

      const suspendStudentNoPortal = await head.request("PATCH", `/api/v1/students/${stuCId}`, {
        status: "SUSPENDED",
        suspensionReason: "Unpaid school fees due",
      });
      assert.equal(suspendStudentNoPortal.status, 200);
      assert.equal(suspendStudentNoPortal.data.student.status, "SUSPENDED");
      assert.equal(suspendStudentNoPortal.data.student.suspensionReason, "Unpaid school fees due");

      // Provisioning portal login for an already-suspended student keeps portal account SUSPENDED & blocks login
      const portCRes = await head.request("POST", "/api/v1/portal/accounts/provision", {
        studentId: stuCId,
        password: "StudentC#2026",
      });
      assert.equal(portCRes.status, 201);
      assert.equal(portCRes.data.account.status, "SUSPENDED");

      const stuCClient = new HttpSessionClient(baseUrl);
      const suspendedCLogin = await stuCClient.request("POST", "/api/v1/auth/login", {
        username: portCRes.data.account.username,
        password: "StudentC#2026",
      });
      assert.equal(suspendedCLogin.status, 403);
      assert.match(suspendedCLogin.data.error.message, /Unpaid school fees due/);

      // Reactivating the student via PATCH /students/:id clears suspensionReason & restores portal access
      const reactivateStudentC = await head.request("PATCH", `/api/v1/students/${stuCId}`, {
        status: "ACTIVE",
      });
      assert.equal(reactivateStudentC.status, 200);
      assert.equal(reactivateStudentC.data.student.status, "ACTIVE");
      assert.equal(reactivateStudentC.data.student.suspensionReason, null);
      assert.equal(
        (
          await stuCClient.request("POST", "/api/v1/auth/login", {
            username: portCRes.data.account.username,
            password: "StudentC#2026",
          })
        ).status,
        200,
      );

      // Student-level suspension also revokes an existing logged-in Student A session & blocks re-login
      const suspendStudentA = await head.request("PATCH", `/api/v1/students/${stuAId}`, {
        status: "SUSPENDED",
      });
      assert.equal(suspendStudentA.status, 200);
      assert.equal((await stuAClient.request("GET", "/api/v1/portal/me/overview")).status, 401);
      assert.equal(
        (
          await stuAClient.request("POST", "/api/v1/auth/login", {
            username: portARes.data.account.username,
            password: "StudentAFinal#2026",
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await head.request("PATCH", `/api/v1/students/${stuAId}`, {
            status: "ACTIVE",
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await stuAClient.request("POST", "/api/v1/auth/login", {
            username: portARes.data.account.username,
            password: "StudentAFinal#2026",
          })
        ).status,
        200,
      );

      // Class Teacher can generate & download a custom PDF report card for 1+ selected terms
      const customPdfHttpRes = await fetch(`${baseUrl}/api/v1/reports/custom-pdf`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: ctClient._cookieHeader(),
          "x-csrf-token": ctClient.cookies.get("bolxolve_csrf") ?? "",
        },
        body: JSON.stringify({
          studentEnrollmentId: enrollAId,
          academicTermIds: [term1.id],
        }),
      });
      assert.equal(customPdfHttpRes.status, 200);
      assert.equal(customPdfHttpRes.headers.get("content-type"), "application/pdf");
      const customPdfText = await customPdfHttpRes.text();
      assert.ok(customPdfText.startsWith("%PDF-1.4"));

      // Student A can download their own self-service multi-term/single-term custom PDF report card
      const stuCustomPdfRes = await fetch(`${baseUrl}/api/v1/portal/me/custom-pdf`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: stuAClient._cookieHeader(),
          "x-csrf-token": stuAClient.cookies.get("bolxolve_csrf") ?? "",
        },
        body: JSON.stringify({
          studentEnrollmentId: enrollAId,
          academicTermIds: [term1.id],
        }),
      });
      assert.equal(stuCustomPdfRes.status, 200);
      assert.equal(stuCustomPdfRes.headers.get("content-type"), "application/pdf");
      const stuCustomPdfText = await stuCustomPdfRes.text();
      assert.ok(stuCustomPdfText.startsWith("%PDF-1.4"));

      // Enable branch position toggles -> Student A sees computed class & per-subject positions
      const branchesList = (await head.request("GET", "/api/v1/branches")).data.branches;
      const targetBranchId = branchesList[0].id;
      const toggleRes = await head.request("PUT", `/api/v1/branches/${targetBranchId}/settings`, {
        showSubjectPosition: true,
        showClassPosition: true,
      });
      assert.equal(toggleRes.status, 200);

      const stuOverviewAfter = await stuAClient.request("GET", "/api/v1/portal/me/overview");
      assert.deepEqual(stuOverviewAfter.data.positionPolicy, {
        showSubjectPosition: true,
        showClassPosition: true,
      });

      const shownPosRes = await stuAClient.request("POST", "/api/v1/portal/me/positions", {
        studentEnrollmentId: enrollAId,
        academicTermIds: [term1.id],
      });
      assert.equal(shownPosRes.status, 200);
      assert.ok(
        typeof shownPosRes.data.classPosition === "string" &&
          /^\d+(st|nd|rd|th)$/.test(shownPosRes.data.classPosition),
      );
      assert.ok(/^\d+(st|nd|rd|th)$/.test(shownPosRes.data.subjectPositions.MTH ?? ""));
      assert.ok(/^\d+(st|nd|rd|th)$/.test(shownPosRes.data.subjectPositions.ENG ?? ""));

      // Teacher custom PDF with explicit position flags enabled returns valid PDF
      const rankedPdfRes = await fetch(`${baseUrl}/api/v1/reports/custom-pdf`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: ctClient._cookieHeader(),
          "x-csrf-token": ctClient.cookies.get("bolxolve_csrf") ?? "",
        },
        body: JSON.stringify({
          studentEnrollmentId: enrollAId,
          academicTermIds: [term1.id],
          includeSubjectPosition: true,
          includeClassPosition: true,
        }),
      });
      assert.equal(rankedPdfRes.status, 200);
      assert.ok((await rankedPdfRes.text()).startsWith("%PDF-1.4"));

      // Branch Head configures & activates a classic visual report card template + downloads sample PDF
      const presetSaveRes = await head.request("PUT", "/api/v1/reports/templates/branch", {
        name: "Branch Official Report Card",
        activate: true,
        definition: {
          mode: "preset",
          preset: "classic",
          primaryColor: "#0f522b",
          motto: "Knowledge and Character",
          footerNote: "Official Branch Copy",
          showGradingScaleLegend: true,
          showGradeRemark: true,
          showComments: true,
        },
      });
      assert.equal(presetSaveRes.status, 200);
      assert.equal(presetSaveRes.data.version.definition.preset, "classic");

      const samplePresetPdfRes = await fetch(`${baseUrl}/api/v1/reports/templates/sample-pdf`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: head._cookieHeader(),
          "x-csrf-token": head.cookies.get("bolxolve_csrf") ?? "",
        },
        body: JSON.stringify({
          definition: { mode: "preset", preset: "classic", primaryColor: "#0f522b" },
        }),
      });
      assert.equal(samplePresetPdfRes.status, 200);
      assert.ok((await samplePresetPdfRes.text()).startsWith("%PDF-1.4"));

      // Non-platform Branch Head cannot save a custom PDFKit script (403)
      const forbiddenCustomSave = await head.request("PUT", "/api/v1/reports/templates/branch", {
        name: "Unauthorized Script",
        activate: true,
        definition: {
          mode: "custom",
          preset: "modern",
          primaryColor: "#1e3a8a",
          customPdfScript: `async function renderReportCardPDF(doc) { doc.text("Hi", 40, 40); }`,
        },
      });
      assert.equal(forbiddenCustomSave.status, 403);

      // Platform Super Admin activates a custom PDFKit script for the branch and previews sample + real student PDF
      const customSaveRes = await ws.platClient.request("PUT", "/api/v1/reports/templates/branch", {
        branchId: targetBranchId,
        name: "Branch Custom Script",
        activate: true,
        definition: {
          mode: "custom",
          preset: "modern",
          primaryColor: "#1e3a8a",
          customPdfScript: `async function renderReportCardPDF(doc, report, school, helpers) {
            doc.font("Helvetica-Bold").fontSize(14).text(school.organizationName + " - " + school.branchName, 36, 40);
            doc.font("Helvetica").fontSize(11).text(report.student.fullName + " (" + helpers.formatPercent(report.summary.overallAverage) + ")", 36, 65);
          }`,
        },
      });
      assert.equal(customSaveRes.status, 200);
      assert.equal(customSaveRes.data.version.definition.mode, "custom");

      const sampleCustomPdfRes = await fetch(`${baseUrl}/api/v1/reports/templates/sample-pdf`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: ws.platClient._cookieHeader(),
          "x-csrf-token": ws.platClient.cookies.get("bolxolve_csrf") ?? "",
        },
        body: JSON.stringify({
          branchId: targetBranchId,
          definition: customSaveRes.data.version.definition,
        }),
      });
      assert.equal(sampleCustomPdfRes.status, 200);
      assert.ok((await sampleCustomPdfRes.text()).startsWith("%PDF-1.4"));

      // Real student custom PDF renders cleanly using the newly activated custom PDFKit script
      const studentWithCustomPdfRes = await fetch(`${baseUrl}/api/v1/portal/me/custom-pdf`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: stuAClient._cookieHeader(),
          "x-csrf-token": stuAClient.cookies.get("bolxolve_csrf") ?? "",
        },
        body: JSON.stringify({
          studentEnrollmentId: enrollAId,
          academicTermIds: [term1.id],
        }),
      });
      assert.equal(studentWithCustomPdfRes.status, 200);
      assert.ok((await studentWithCustomPdfRes.text()).startsWith("%PDF-1.4"));

      // Single designated Branch Signatory + Class Teacher Signature conflict-free checks
      const TINY_PNG_BASE64 =
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
      const secondMgrRes = await ws.orgClient.request("POST", "/api/v1/accounts", {
        fullName: `Second Manager ${suffix}`,
        password: "SecondMgr#2026",
        scopeType: "BRANCH",
        branchId: targetBranchId,
        permissionKeys: ["reports.view", "reports.generate", "reports.publish"],
        roleName: "Branch Vice Principal",
      });
      assert.equal(secondMgrRes.status, 201);
      const secondMgrClient = new HttpSessionClient(baseUrl);
      await secondMgrClient.request("POST", "/api/v1/auth/login", {
        username: secondMgrRes.data.account.username,
        password: "SecondMgr#2026",
      });

      // Designate Head of Branch as single principal signatory
      const sigDesignateRes = await head.request(
        "PUT",
        `/api/v1/branches/${targetBranchId}/settings`,
        { principalSignatoryAccountId: ws.branchHeadAccountId },
      );
      assert.equal(sigDesignateRes.status, 200);

      // Second branch manager CANNOT upload branch signature (403)
      const secondSigUpload = await secondMgrClient.request(
        "POST",
        "/api/v1/auth/profile/signature",
        { mimeType: "image/png", base64Data: TINY_PNG_BASE64 },
      );
      assert.equal(secondSigUpload.status, 403);

      // Designated Branch Manager and active Class Teacher CAN upload signatures (200)
      const headSigUpload = await head.request("POST", "/api/v1/auth/profile/signature", {
        mimeType: "image/png",
        base64Data: TINY_PNG_BASE64,
      });
      assert.equal(headSigUpload.status, 200);
      assert.ok(headSigUpload.data.signatureUrl.startsWith("/api/v1/media/signatures/"));

      const ctSigUpload = await ctClient.request("POST", "/api/v1/auth/profile/signature", {
        mimeType: "image/png",
        base64Data: TINY_PNG_BASE64,
      });
      assert.equal(ctSigUpload.status, 200);
      assert.ok(ctSigUpload.data.signatureUrl.startsWith("/api/v1/media/signatures/"));

      // Class Teacher can save a note directly + read via GET /reports/comments
      const ctNoteRes = await ctClient.request("PUT", "/api/v1/reports/comments", {
        studentEnrollmentId: enrollAId,
        academicTermId: term1.id,
        commentType: "CLASS_TEACHER",
        body: "Very diligent class participant.",
      });
      assert.equal(ctNoteRes.status, 200);
      const getNotesRes = await ctClient.request(
        "GET",
        `/api/v1/reports/comments?academicTermId=${term1.id}&studentEnrollmentId=${enrollAId}`,
      );
      assert.equal(getNotesRes.status, 200);
      assert.ok(getNotesRes.data.comments.some((c) => c.body === "Very diligent class participant."));

      // Re-switch branch template to modern preset and verify PDF embeds signatures & notes cleanly
      const revertPreset = await head.request("PUT", "/api/v1/reports/templates/branch", {
        name: "Branch Official Report Card",
        activate: true,
        definition: {
          mode: "preset",
          preset: "modern",
          primaryColor: "#1e3a8a",
          showComments: true,
          showGradingScaleLegend: true,
          showGradeRemark: true,
        },
      });
      assert.equal(revertPreset.status, 200);
      const signedStudentPdf = await fetch(`${baseUrl}/api/v1/portal/me/custom-pdf`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: stuAClient._cookieHeader(),
          "x-csrf-token": stuAClient.cookies.get("bolxolve_csrf") ?? "",
        },
        body: JSON.stringify({
          studentEnrollmentId: enrollAId,
          academicTermIds: [term1.id],
        }),
      });
      assert.equal(signedStudentPdf.status, 200);
      const disp = signedStudentPdf.headers.get("content-disposition") ?? "";
      assert.match(disp, /^attachment;\s*filename="[^"]+-JSS_1-First_Term\.pdf"$/);
      assert.doesNotMatch(disp, /-v\d+\.pdf/);
      assert.ok((await signedStudentPdf.text()).startsWith("%PDF-1.4"));

      // Organization default report template & branch inheritance / override / revert
      const saveOrgTemplateRes = await ws.orgClient.request(
        "PUT",
        "/api/v1/reports/templates/organization",
        {
          definition: {
            mode: "preset",
            preset: "classic",
            primaryColor: "#0f766e",
            motto: "Integrity & Honor",
            showComments: true,
            showGradingScaleLegend: true,
            showGradeRemark: true,
          },
        },
      );
      assert.equal(saveOrgTemplateRes.status, 200);
      assert.equal(saveOrgTemplateRes.data.definition.preset, "classic");

      const orgSamplePdfRes = await fetch(`${baseUrl}/api/v1/reports/templates/organization/sample-pdf`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: ws.orgClient._cookieHeader(),
          "x-csrf-token": ws.orgClient.cookies.get("bolxolve_csrf") ?? "",
        },
        body: JSON.stringify({}),
      });
      assert.equal(orgSamplePdfRes.status, 200);
      assert.ok((await orgSamplePdfRes.text()).startsWith("%PDF-1.4"));

      // Branch B (never overridden) inherits Organization default cleanly
      const branchBTemplateRes = await ws.orgClient.request(
        "GET",
        `/api/v1/reports/templates/active?branchId=${encodeURIComponent(ws.branchBId)}`,
      );
      assert.equal(branchBTemplateRes.status, 200);
      assert.equal(branchBTemplateRes.data.effectiveSource, "ORGANIZATION");
      assert.equal(branchBTemplateRes.data.effectiveDefinition.preset, "classic");
      assert.equal(branchBTemplateRes.data.effectiveDefinition.motto, "Integrity & Honor");

      // Branch A has an explicit override -> effectiveSource === "BRANCH"; reverting returns to ORGANIZATION
      const branchABeforeRevert = await head.request("GET", "/api/v1/reports/templates/active");
      assert.equal(branchABeforeRevert.status, 200);
      assert.equal(branchABeforeRevert.data.effectiveSource, "BRANCH");

      const branchARevert = await head.request("DELETE", "/api/v1/reports/templates/branch");
      assert.equal(branchARevert.status, 200);
      assert.equal(branchARevert.data.effectiveSource, "ORGANIZATION");
      assert.equal(branchARevert.data.effectiveDefinition.preset, "classic");
    } finally {
      await new Promise((resolve) => server.close(resolve));
      if (suffix) {
        await prisma.authSession.deleteMany({
          where: { account: { username: { contains: suffix } } },
        });
      }
      await disconnectPrisma();
    }
  },
);
