import test from "node:test";
import assert from "node:assert/strict";
import { disconnectPrisma } from "@bolxolve/database";
import {
  bootstrapTenantWorkspace,
  startEphemeralTestServer,
} from "./helpers/http-fixture.mjs";

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

test(
  "Slice 3 E2E: sessions, terms, armless & armed classes, subjects, student admission, placements & transfers",
  { skip: !testDatabaseUrl },
  async () => {
    const { prisma, server, baseUrl } = await startEphemeralTestServer(testDatabaseUrl);
    let suffix = "";

    try {
      const ws = await bootstrapTenantWorkspace(prisma, baseUrl);
      suffix = ws.suffix;
      const head = ws.branchHeadClient;

      // 1. Academic Sessions + Single Active constraint
      const s1 = await head.request("POST", "/api/v1/academics/sessions", {
        name: "2026/2027 Session",
        code: "26-27",
        startDate: "2026-09-01",
        endDate: "2027-07-31",
      });
      assert.equal(s1.status, 201);
      const s1Id = s1.data.session.id;

      const s2 = await head.request("POST", "/api/v1/academics/sessions", {
        name: "2027/2028 Session",
        code: "27-28",
        startDate: "2027-09-01",
        endDate: "2028-07-31",
      });
      assert.equal(s2.status, 201);
      const s2Id = s2.data.session.id;

      assert.equal(
        (await head.request("POST", `/api/v1/academics/sessions/${s1Id}/activate`, {})).status,
        200,
      );

      // Activating a second active session without completePreviousActive must fail (409)
      const secondActive = await head.request(
        "POST",
        `/api/v1/academics/sessions/${s2Id}/activate`,
        { completePreviousActive: false },
      );
      assert.equal(secondActive.status, 409);

      // 2. Academic Terms: valid bounds + out-of-range rejection + promotion term
      const badTerm = await head.request("POST", `/api/v1/academics/sessions/${s1Id}/terms`, {
        name: "Bad Term",
        sequenceNumber: 1,
        startDate: "2026-08-01",
        endDate: "2026-12-01",
      });
      assert.equal(badTerm.status, 422);

      const term1 = await head.request("POST", `/api/v1/academics/sessions/${s1Id}/terms`, {
        name: "First Term",
        startDate: "2026-09-01",
        endDate: "2026-12-18",
        isPromotionTerm: true,
      });
      assert.equal(term1.status, 201);
      assert.equal(term1.data.term.sequenceNumber, 1);

      const term2 = await head.request("POST", `/api/v1/academics/sessions/${s1Id}/terms`, {
        name: "Second Term",
        startDate: "2027-01-10",
        endDate: "2027-04-10",
      });
      assert.equal(term2.status, 201);
      assert.equal(term2.data.term.sequenceNumber, 2);

      // Adding a later Promotion Term automatically reassigns the session promotion flag without conflict
      const term3 = await head.request("POST", `/api/v1/academics/sessions/${s1Id}/terms`, {
        name: "Third Term",
        startDate: "2027-04-20",
        endDate: "2027-07-25",
        isPromotionTerm: true,
      });
      assert.equal(term3.status, 201);
      assert.equal(term3.data.term.sequenceNumber, 3);
      assert.equal(term3.data.term.isPromotionTerm, true);
      const refreshedTerm1 = await prisma.academicTerm.findUniqueOrThrow({
        where: { id: term1.data.term.id },
        select: { isPromotionTerm: true },
      });
      assert.equal(refreshedTerm1.isPromotionTerm, false);

      // 3. Classes (with optional arms & armless class) + Subjects + Offerings
      const jss1 = await head.request("POST", "/api/v1/academics/classes", {
        name: "JSS 1",
        code: "JSS1",
      });
      assert.equal(jss1.status, 201);
      const jss1Id = jss1.data.schoolClass.id;

      const armA = await head.request("POST", `/api/v1/academics/classes/${jss1Id}/arms`, {
        name: "Gold",
        code: "GLD",
      });
      assert.equal(armA.status, 201);
      const armB = await head.request("POST", `/api/v1/academics/classes/${jss1Id}/arms`, {
        name: "Silver",
        code: "SLV",
      });
      assert.equal(armB.status, 201);

      const ss3Armless = await head.request("POST", "/api/v1/academics/classes", {
        name: "SS 3",
        code: "SS3",
      });
      assert.equal(ss3Armless.status, 201);
      const ss3Id = ss3Armless.data.schoolClass.id;

      const math = await head.request("POST", "/api/v1/academics/subjects", {
        name: "Mathematics",
        code: "MTH",
      });
      assert.equal(math.status, 201);

      const cs1 = await head.request("POST", "/api/v1/academics/class-subjects", {
        schoolClassId: jss1Id,
        subjectId: math.data.subject.id,
        academicSessionId: s1Id,
      });
      assert.equal(cs1.status, 201);

      // 4. Student registration + atomic enrollment + previousAdmissionReference + intra-session transfer
      const reg1 = await head.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-001-${suffix}`,
        firstName: "Zainab",
        lastName: "Bello",
        previousAdmissionReference: "OLD-LEKKI-2025-88",
        initialEnrollment: {
          academicSessionId: s1Id,
          schoolClassId: jss1Id,
          classArmId: armA.data.arm.id,
          enrollmentDate: "2026-09-01",
        },
      });
      assert.equal(reg1.status, 201);
      assert.equal(reg1.data.student.previousAdmissionReference, "OLD-LEKKI-2025-88");
      const enrollment1Id = reg1.data.enrollment.id;

      // Intra-session transfer from Arm A to Arm B on 2026-10-15
      const transferRes = await head.request(
        "POST",
        `/api/v1/students/enrollments/${enrollment1Id}/transfer`,
        {
          targetClassId: jss1Id,
          targetClassArmId: armB.data.arm.id,
          effectiveDate: "2026-10-15",
          changeReason: "INTRA_SESSION_TRANSFER",
        },
      );
      assert.equal(transferRes.status, 200);
      assert.equal(transferRes.data.closedPlacement.effectiveTo.slice(0, 10), "2026-10-14");
      assert.equal(transferRes.data.newPlacement.classArm.id, armB.data.arm.id);

      // Verify armless class enrollment succeeds with null arm
      const reg2 = await head.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-002-${suffix}`,
        firstName: "Emeka",
        lastName: "Nwosu",
        initialEnrollment: {
          academicSessionId: s1Id,
          schoolClassId: ss3Id,
          classArmId: null,
          enrollmentDate: "2026-09-01",
        },
      });
      assert.equal(reg2.status, 201);

      // Cross-branch isolation check: Branch A Head passing branchBId must be rejected (403)
      const crossBranch = await head.request(
        "GET",
        `/api/v1/academics/sessions?branchId=${ws.branchBId}`,
      );
      assert.equal(crossBranch.status, 403);

      // Non-DRAFT session delete is blocked for branch/org admins (403), while unused class & subject deletion succeed safely
      const activeDeleteAttempt = await head.request("DELETE", `/api/v1/academics/sessions/${s1Id}`);
      assert.equal(activeDeleteAttempt.status, 403);

      const usedClassDeleteAttempt = await head.request("DELETE", `/api/v1/academics/classes/${jss1Id}`);
      assert.equal(usedClassDeleteAttempt.status, 409);

      const tempClassRes = await head.request("POST", "/api/v1/academics/classes", {
        name: "Temp Class",
        code: "TMPCLS",
      });
      assert.equal(tempClassRes.status, 201);
      const tempSubRes = await head.request("POST", "/api/v1/academics/subjects", {
        name: "Temp Subject",
        code: "TMPSUB",
      });
      assert.equal(tempSubRes.status, 201);
      const tempCsRes = await head.request("POST", "/api/v1/academics/class-subjects", {
        schoolClassId: tempClassRes.data.schoolClass.id,
        subjectId: tempSubRes.data.subject.id,
        academicSessionId: s1Id,
      });
      assert.equal(tempCsRes.status, 201);
      assert.equal(
        (await head.request("DELETE", `/api/v1/academics/subjects/${tempSubRes.data.subject.id}`)).status,
        409,
      );
      assert.equal(
        (await head.request("DELETE", `/api/v1/academics/class-subjects/${tempCsRes.data.classSubject.id}`)).status,
        200,
      );
      assert.equal(
        (await head.request("DELETE", `/api/v1/academics/subjects/${tempSubRes.data.subject.id}`)).status,
        200,
      );
      assert.equal(
        (await head.request("DELETE", `/api/v1/academics/classes/${tempClassRes.data.schoolClass.id}`)).status,
        200,
      );

      // Safe student deletion: un-scored, un-billed student can be permanently deleted (200)
      const tempStuRes = await head.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-DEL-${suffix}`,
        firstName: "Delete",
        lastName: "Candidate",
        initialEnrollment: {
          academicSessionId: s1Id,
          schoolClassId: jss1Id,
          enrollmentDate: "2026-09-01",
        },
      });
      assert.equal(tempStuRes.status, 201);
      assert.equal(
        (await head.request("DELETE", `/api/v1/students/${tempStuRes.data.student.id}`)).status,
        200,
      );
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
