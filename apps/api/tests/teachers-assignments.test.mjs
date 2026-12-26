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

      // Verify requestableClassSubjects scoping for Class Teacher vs Subject Teacher-only
      const cls2 = (
        await head.request("POST", "/api/v1/academics/classes", {
          name: "SS 2",
          code: "SS2",
        })
      ).data.schoolClass;
      const bio = (
        await head.request("POST", "/api/v1/academics/subjects", {
          name: "Biology",
          code: "BIO",
        })
      ).data.subject;
      const chem = (
        await head.request("POST", "/api/v1/academics/subjects", {
          name: "Chemistry",
          code: "CHEM",
        })
      ).data.subject;
      const csBioS1 = (
        await head.request("POST", "/api/v1/academics/class-subjects", {
          schoolClassId: cls.id,
          subjectId: bio.id,
          academicSessionId: session.id,
        })
      ).data.classSubject;
      const csChemS2 = (
        await head.request("POST", "/api/v1/academics/class-subjects", {
          schoolClassId: cls2.id,
          subjectId: chem.id,
          academicSessionId: session.id,
        })
      ).data.classSubject;

      const t1AfterApprove = await t1Client.request("GET", "/api/v1/teachers/my-workspace");
      assert.equal(t1AfterApprove.status, 200);
      const t1RequestableIds = t1AfterApprove.data.requestableClassSubjects.map((r) => r.id);
      assert.ok(t1RequestableIds.includes(csBioS1.id), "CTA sees unassigned subject in own class");
      assert.ok(
        t1RequestableIds.includes(csChemS2.id),
        "CTA can also see unassigned subjects in other classes",
      );
      assert.ok(!t1RequestableIds.includes(cs.id), "CTA does not see already assigned subject");

      const t2AfterApprove = await t2Client.request("GET", "/api/v1/teachers/my-workspace");
      assert.equal(t2AfterApprove.status, 200);
      const t2RequestableIds = t2AfterApprove.data.requestableClassSubjects.map((r) => r.id);
      assert.ok(t2RequestableIds.includes(csBioS1.id), "Subject Teacher sees unassigned SS 1 subject");
      assert.ok(t2RequestableIds.includes(csChemS2.id), "Subject Teacher sees unassigned SS 2 subject");
      assert.ok(!t2RequestableIds.includes(cs.id), "Subject Teacher does not see already assigned subject");

      // CTA can request an unassigned subject in another class (since a Class Teacher can also teach subjects elsewhere)
      const t1OtherClassReq = await t1Client.request("POST", "/api/v1/teachers/teaching-requests", {
        classSubjectId: csChemS2.id,
        requestMessage: "Can cover SS 2 Chemistry as Subject Teacher",
      });
      assert.equal(t1OtherClassReq.status, 201);

      // Cannot request an already-assigned subject (409)
      const t2DuplicateReq = await t2Client.request("POST", "/api/v1/teachers/teaching-requests", {
        classSubjectId: cs.id,
      });
      assert.equal(t2DuplicateReq.status, 409);

      // Multi-session flexibility: create and activate a second session where Teacher 1 transitions
      // from Class Teacher (SS 1 in 2026/2027) to ONLY Subject Teacher (Further Mathematics in 2027/2028)
      const session2 = (
        await head.request("POST", "/api/v1/academics/sessions", {
          name: "2027/2028",
          startDate: "2027-09-01",
          endDate: "2028-07-31",
        })
      ).data.session;
      const activate2 = await head.request(
        "POST",
        `/api/v1/academics/sessions/${session2.id}/activate`,
        { completePreviousActive: true },
      );
      assert.equal(activate2.status, 200);

      // Ending a historical (COMPLETED) session assignment must be rejected cleanly (422)
      const endHistorical = await head.request(
        "POST",
        `/api/v1/teachers/class-assignments/${ctaWhole.data.assignment.id}/end`,
        { effectiveTo: "2027-07-31" },
      );
      assert.equal(endHistorical.status, 422);

      // Teacher 1's workspace for the new active session lists both 2027/2028 and historical 2026/2027
      const ws2Initial = await t1Client.request("GET", "/api/v1/teachers/my-workspace");
      assert.equal(ws2Initial.status, 200);
      assert.equal(ws2Initial.data.activeSession.id, session2.id);
      assert.equal(ws2Initial.data.isHistoricalSession, false);
      assert.equal(ws2Initial.data.availableSessions.length, 2);

      // End Teacher 1's carried-over 2027/2028 Class Teacher assignment so they become ONLY a Subject Teacher
      const carriedCtaId = ws2Initial.data.profile.classTeacherAssignments[0]?.id;
      assert.ok(carriedCtaId, "Expected carried-over CTA in 2027/2028");
      const endCurrentCta = await head.request(
        "POST",
        `/api/v1/teachers/class-assignments/${carriedCtaId}/end`,
        { effectiveTo: "2027-09-01" },
      );
      assert.equal(endCurrentCta.status, 200);

      const lit = (
        await head.request("POST", "/api/v1/academics/subjects", {
          name: "Literature",
          code: "LIT",
        })
      ).data.subject;
      const cs2Lit = (
        await head.request("POST", "/api/v1/academics/class-subjects", {
          schoolClassId: cls.id,
          subjectId: lit.id,
          academicSessionId: session2.id,
        })
      ).data.classSubject;
      const t1SubjectInS2 = await head.request("POST", "/api/v1/teachers/teaching-assignments", {
        teacherProfileId: t1ProfileId,
        classSubjectId: cs2Lit.id,
        effectiveFrom: "2027-09-01",
      });
      assert.equal(t1SubjectInS2.status, 201);

      // Default workspace (2027/2028 Active): Teacher 1 is ONLY Subject Teacher now (0 classes, 1 subject)
      const wsS2SubjectOnly = await t1Client.request("GET", "/api/v1/teachers/my-workspace");
      assert.equal(wsS2SubjectOnly.status, 200);
      assert.equal(wsS2SubjectOnly.data.isHistoricalSession, false);
      assert.equal(wsS2SubjectOnly.data.summary.classesManaged, 0);
      assert.equal(wsS2SubjectOnly.data.summary.subjectAssignments, 1);

      // Switching to previous session (2026/2027 Completed): Teacher 1 still sees their SS 1 Class Teacher workspace!
      const wsS1Historical = await t1Client.request(
        "GET",
        `/api/v1/teachers/my-workspace?academicSessionId=${session.id}`,
      );
      assert.equal(wsS1Historical.status, 200);
      assert.equal(wsS1Historical.data.isHistoricalSession, true);
      assert.equal(wsS1Historical.data.activeSession.id, session.id);
      assert.equal(wsS1Historical.data.summary.classesManaged, 1);
      assert.equal(
        wsS1Historical.data.profile.classTeacherAssignments[0].schoolClass.name,
        "SS 1",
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
