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
  "Slice 4 E2E: dual teacher roles, whole-class/arm non-overlap & Class Teacher request approval",
  { skip: !testDatabaseUrl },
  async () => {
    const { prisma, server, baseUrl } = await startEphemeralTestServer(testDatabaseUrl);
    let suffix = "";

    try {
      const ws = await bootstrapTenantWorkspace(prisma, baseUrl);
      suffix = ws.suffix;
      const head = ws.branchHeadClient;

      const session = (
        await head.request("POST", "/api/v1/academics/sessions", {
          name: "2026/2027",
          startDate: "2026-09-01",
          endDate: "2027-07-31",
        })
      ).data.session;
      await head.request("POST", `/api/v1/academics/sessions/${session.id}/activate`, {});

      const cls = (
        await head.request("POST", "/api/v1/academics/classes", { name: "SS 1", code: "SS1" })
      ).data.schoolClass;
      const armA = (
        await head.request("POST", `/api/v1/academics/classes/${cls.id}/arms`, { name: "Science" })
      ).data.arm;
      const math = (
        await head.request("POST", "/api/v1/academics/subjects", {
          name: "Further Mathematics",
          code: "FMTH",
        })
      ).data.subject;
      const cs = (
        await head.request("POST", "/api/v1/academics/class-subjects", {
          schoolClassId: cls.id,
          subjectId: math.id,
          academicSessionId: session.id,
        })
      ).data.classSubject;

      // Teacher 1 holds BOTH Class Teacher and Subject Teacher roles
      const t1Res = await head.request("POST", "/api/v1/teachers", {
        fullName: `Olumide Adeyemi ${suffix}`,
        password: "TeacherPass#1",
        roleNames: ["Class Teacher", "Subject Teacher"],
      });
      assert.equal(t1Res.status, 201);
      const t1ProfileId = t1Res.data.teacherProfile.id;

      // Teacher 2 holds Subject Teacher role only
      const t2Res = await head.request("POST", "/api/v1/teachers", {
        fullName: `Ngozi Okeke ${suffix}`,
        password: "TeacherPass#2",
        roleNames: ["Subject Teacher"],
      });
      assert.equal(t2Res.status, 201);
      const t2ProfileId = t2Res.data.teacherProfile.id;

      // Assign Teacher 1 as Whole-Class Teacher (classArmId = null)
      const ctaWhole = await head.request("POST", "/api/v1/teachers/class-assignments", {
        teacherProfileId: t1ProfileId,
        schoolClassId: cls.id,
        classArmId: null,
        academicSessionId: session.id,
        effectiveFrom: "2026-09-01",
      });
      assert.equal(ctaWhole.status, 201);

      // Assigning an arm-specific Class Teacher while whole-class CTA is active must fail (422) with clear reason
      const ctaArmOverlap = await head.request("POST", "/api/v1/teachers/class-assignments", {
        teacherProfileId: t2ProfileId,
        schoolClassId: cls.id,
        classArmId: armA.id,
        academicSessionId: session.id,
        effectiveFrom: "2026-09-01",
      });
      assert.equal(ctaArmOverlap.status, 422);
      assert.match(ctaArmOverlap.data.error.message, /already has an active Class Teacher/i);

      // Assigning whole-class Class Teacher to a second teacher must also explain who holds it
      const ctaWholeOverlap = await head.request("POST", "/api/v1/teachers/class-assignments", {
        teacherProfileId: t2ProfileId,
        schoolClassId: cls.id,
        classArmId: null,
        academicSessionId: session.id,
        effectiveFrom: "2026-09-01",
      });
      assert.equal(ctaWholeOverlap.status, 422);
      assert.match(ctaWholeOverlap.data.error.message, /Olumide Adeyemi/i);

      // Teachers rotate temp passwords
      const t1Client = new HttpSessionClient(baseUrl);
      await t1Client.request("POST", "/api/v1/auth/login", {
        username: t1Res.data.account.username,
        password: "TeacherPass#1",
      });
      await t1Client.request("POST", "/api/v1/auth/change-password", {
        currentPassword: "TeacherPass#1",
        newPassword: "TeacherStrong#1",
      });

      const t2Client = new HttpSessionClient(baseUrl);
      await t2Client.request("POST", "/api/v1/auth/login", {
        username: t2Res.data.account.username,
        password: "TeacherPass#2",
      });
      await t2Client.request("POST", "/api/v1/auth/change-password", {
        currentPassword: "TeacherPass#2",
        newPassword: "TeacherStrong#2",
      });

      // Teacher 2 submits a teaching assignment request for SS1 Further Math (Science Arm)
      const reqCreate = await t2Client.request("POST", "/api/v1/teachers/teaching-requests", {
        classSubjectId: cs.id,
        classArmId: armA.id,
        requestMessage: "Assigned timetable slot for SS1 Science",
      });
      assert.equal(reqCreate.status, 201);
      const reqId = reqCreate.data.request.id;

      // Branch Head without CTA cannot approve teaching request (403 missing teaching-requests.review)
      const headApprove = await head.request(
        "POST",
        `/api/v1/teachers/teaching-requests/${reqId}/review`,
        { decision: "APPROVED" },
      );
      assert.equal(headApprove.status, 403);

      // Teacher 1 (who holds Class Teacher role + active CTA) reviews incoming queue and approves
      const t1Workspace = await t1Client.request("GET", "/api/v1/teachers/my-workspace");
      assert.equal(t1Workspace.status, 200);
      assert.equal(t1Workspace.data.incomingRequests.length, 1);

      const t1Approve = await t1Client.request(
        "POST",
        `/api/v1/teachers/teaching-requests/${reqId}/review`,
        { decision: "APPROVED", reviewNote: "Approved by Class Teacher" },
      );
      assert.equal(t1Approve.status, 200);
      assert.equal(t1Approve.data.request.status, "APPROVED");
      assert.equal(t1Approve.data.assignment.assignmentSource, "APPROVED_REQUEST");
      assert.equal(t1Approve.data.assignment.teacherProfileId, t2ProfileId);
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
