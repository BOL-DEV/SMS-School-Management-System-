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
  "Slice 5 E2E: grading scales, score entry guards, self-review routing, immutable publish v1/v2 & reopen audit",
  { skip: !testDatabaseUrl },
  async () => {
    const { prisma, server, baseUrl } = await startEphemeralTestServer(testDatabaseUrl);
    let suffix = "";

    try {
      const ws = await bootstrapTenantWorkspace(prisma, baseUrl, {
        resultEntryMode: "SUBJECT_TEACHER",
        approvalMode: "REQUIRES_APPROVAL",
      });
      suffix = ws.suffix;
      const head = ws.branchHeadClient;

      // Setup session, term, class, 2 subjects, 2 students
      const session = (
        await head.request("POST", "/api/v1/academics/sessions", {
          name: "2026/2027",
          startDate: "2026-09-01",
          endDate: "2027-07-31",
        })
      ).data.session;
      await head.request("POST", `/api/v1/academics/sessions/${session.id}/activate`, {});

      const term1 = (
        await head.request("POST", `/api/v1/academics/sessions/${session.id}/terms`, {
          name: "First Term",
          sequenceNumber: 1,
          startDate: "2026-09-01",
          endDate: "2026-12-18",
        })
      ).data.term;

      const cls = (
        await head.request("POST", "/api/v1/academics/classes", { name: "JSS 2", code: "JSS2" })
      ).data.schoolClass;
      const mathSub = (
        await head.request("POST", "/api/v1/academics/subjects", { name: "Mathematics", code: "MTH" })
      ).data.subject;
      const engSub = (
        await head.request("POST", "/api/v1/academics/subjects", { name: "English", code: "ENG" })
      ).data.subject;

      const csMath = (
        await head.request("POST", "/api/v1/academics/class-subjects", {
          schoolClassId: cls.id,
          subjectId: mathSub.id,
          academicSessionId: session.id,
        })
      ).data.classSubject;
      const csEng = (
        await head.request("POST", "/api/v1/academics/class-subjects", {
          schoolClassId: cls.id,
          subjectId: engSub.id,
          academicSessionId: session.id,
        })
      ).data.classSubject;

      await head.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-S1-${suffix}`,
        firstName: "Amina",
        lastName: "Yusuf",
        initialEnrollment: {
          academicSessionId: session.id,
          schoolClassId: cls.id,
          enrollmentDate: "2026-09-01",
        },
      });
      await head.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-S2-${suffix}`,
        firstName: "Chidi",
        lastName: "Okafor",
        initialEnrollment: {
          academicSessionId: session.id,
          schoolClassId: cls.id,
          enrollmentDate: "2026-09-01",
        },
      });

      // Onboard Class Teacher (also teaches English for self-review conflict test) & Math Subject Teacher
      const ctRes = await head.request("POST", "/api/v1/teachers", {
        fullName: `Class Teacher ${suffix}`,
        password: "PassWord#111",
        roleNames: ["Class Teacher", "Subject Teacher"],
      });
      const stRes = await head.request("POST", "/api/v1/teachers", {
        fullName: `Math Teacher ${suffix}`,
        password: "PassWord#222",
        roleNames: ["Subject Teacher"],
      });

      await head.request("POST", "/api/v1/teachers/class-assignments", {
        teacherProfileId: ctRes.data.teacherProfile.id,
        schoolClassId: cls.id,
        academicSessionId: session.id,
        effectiveFrom: "2026-09-01",
      });
      await head.request("POST", "/api/v1/teachers/teaching-assignments", {
        teacherProfileId: stRes.data.teacherProfile.id,
        classSubjectId: csMath.id,
        effectiveFrom: "2026-09-01",
      });
      await head.request("POST", "/api/v1/teachers/teaching-assignments", {
        teacherProfileId: ctRes.data.teacherProfile.id,
        classSubjectId: csEng.id,
        effectiveFrom: "2026-09-01",
      });

      const ctClient = new HttpSessionClient(baseUrl);
      await ctClient.request("POST", "/api/v1/auth/login", {
        username: ctRes.data.account.username,
        password: "PassWord#111",
      });
      await ctClient.request("POST", "/api/v1/auth/change-password", {
        currentPassword: "PassWord#111",
        newPassword: "CtStrong#111",
      });

      const stClient = new HttpSessionClient(baseUrl);
      await stClient.request("POST", "/api/v1/auth/login", {
        username: stRes.data.account.username,
        password: "PassWord#222",
      });
      await stClient.request("POST", "/api/v1/auth/change-password", {
        currentPassword: "PassWord#222",
        newPassword: "StStrong#222",
      });

      // Configure Grading Scale & Assessment Structures
      const scaleRes = await head.request("POST", "/api/v1/assessments/grading-scales", {
        name: "Nigerian 5-Band",
        version: 1,
        bands: [
          { minPercentage: 70, maxPercentage: 100, gradeLabel: "A", remark: "Excellent", displayOrder: 1 },
          { minPercentage: 60, maxPercentage: 69.99, gradeLabel: "B", remark: "Very Good", displayOrder: 2 },
          { minPercentage: 50, maxPercentage: 59.99, gradeLabel: "C", remark: "Credit", displayOrder: 3 },
          { minPercentage: 40, maxPercentage: 49.99, gradeLabel: "D", remark: "Pass", displayOrder: 4 },
          { minPercentage: 0, maxPercentage: 39.99, gradeLabel: "F", remark: "Fail", displayOrder: 5 },
        ],
      });
      assert.equal(scaleRes.status, 201);
      const scaleId = scaleRes.data.gradingScale.id;
      await head.request("POST", `/api/v1/assessments/grading-scales/${scaleId}/activate`, {});

      const mathStruct = (
        await head.request("POST", "/api/v1/assessments/structures", {
          classSubjectId: csMath.id,
          academicTermId: term1.id,
          gradingScaleId: scaleId,
          components: [
            { name: "Continuous Assessment", code: "CA", maxScore: 30, displayOrder: 1 },
            { name: "Exam", code: "EXAM", maxScore: 70, displayOrder: 2 },
          ],
        })
      ).data.structure;
      await head.request("POST", `/api/v1/assessments/structures/${mathStruct.id}/activate`, {});

      const engStruct = (
        await head.request("POST", "/api/v1/assessments/structures", {
          classSubjectId: csEng.id,
          academicTermId: term1.id,
          gradingScaleId: scaleId,
          components: [{ name: "Exam", code: "EXAM", maxScore: 100, displayOrder: 1 }],
        })
      ).data.structure;
      await head.request("POST", `/api/v1/assessments/structures/${engStruct.id}/activate`, {});

      // Initialize Math ResultSheet
      const mathInit = await head.request("POST", "/api/v1/results/sheets/initialize", {
        classSubjectId: csMath.id,
        academicTermId: term1.id,
        assessmentStructureId: mathStruct.id,
      });
      assert.equal(mathInit.status, 201);
      const mathSheetId = mathInit.data.sheet.id;
      const rows = mathInit.data.sheet.studentSubjectResults;
      assert.equal(rows.length, 2);

      const compCa = mathStruct.components.find((c) => c.code === "CA");
      const compExam = mathStruct.components.find((c) => c.code === "EXAM");

      // Class Teacher CANNOT enter Math scores in SUBJECT_TEACHER mode (403)
      const unauthorizedEdit = await ctClient.request(
        "PUT",
        `/api/v1/results/sheets/${mathSheetId}/scores`,
        {
          entries: [
            {
              studentSubjectResultId: rows[0].id,
              assessmentComponentId: compCa.id,
              entryStatus: "SCORED",
              score: 25,
            },
          ],
        },
      );
      assert.equal(unauthorizedEdit.status, 403);

      // Score above maxScore fails cleanly (422)
      const overMax = await stClient.request(
        "PUT",
        `/api/v1/results/sheets/${mathSheetId}/scores`,
        {
          entries: [
            {
              studentSubjectResultId: rows[0].id,
              assessmentComponentId: compCa.id,
              entryStatus: "SCORED",
              score: 45,
            },
          ],
        },
      );
      assert.equal(overMax.status, 422);

      // Subject Teacher saves scores (student 0 = 25 + 45 = 70.00 -> A, student 1 = genuine 0 + 0 = 0.00 -> F)
      const saved = await stClient.request("PUT", `/api/v1/results/sheets/${mathSheetId}/scores`, {
        entries: [
          { studentSubjectResultId: rows[0].id, assessmentComponentId: compCa.id, entryStatus: "SCORED", score: 25 },
          { studentSubjectResultId: rows[0].id, assessmentComponentId: compExam.id, entryStatus: "SCORED", score: 45 },
          { studentSubjectResultId: rows[1].id, assessmentComponentId: compCa.id, entryStatus: "SCORED", score: 0 },
          { studentSubjectResultId: rows[1].id, assessmentComponentId: compExam.id, entryStatus: "SCORED", score: 0 },
        ],
      });
      assert.equal(saved.status, 200);
      const r0 = saved.data.updatedRows.find((r) => r.id === rows[0].id);
      const r1 = saved.data.updatedRows.find((r) => r.id === rows[1].id);
      assert.equal(r0.gradeLabel, "A");
      assert.equal(r1.subjectTermStatus, "SCORED");
      assert.equal(r1.gradeLabel, "F");

      // Submit -> goes straight to UNDER_BRANCH_REVIEW (no Class Teacher approval gate)
      const submittedFirst = await stClient.request(
        "POST",
        `/api/v1/results/sheets/${mathSheetId}/submit`,
        {},
      );
      assert.equal(submittedFirst.status, 200);
      assert.equal(submittedFirst.data.sheet.status, "UNDER_BRANCH_REVIEW");

      // While upload window is open, teacher can withdraw submission back to editable state and resubmit
      const withdrawn = await stClient.request(
        "POST",
        `/api/v1/results/sheets/${mathSheetId}/withdraw`,
        {},
      );
      assert.equal(withdrawn.status, 200);
      assert.equal(withdrawn.data.sheet.status, "DRAFT");

      // Closing upload window blocks teacher edits/resubmission until reopened
      await head.request("PUT", `/api/v1/branches/${ws.branchAId}/settings`, {
        resultUploadOpen: false,
      });
      const blockedSubmit = await stClient.request(
        "POST",
        `/api/v1/results/sheets/${mathSheetId}/submit`,
        {},
      );
      assert.equal(blockedSubmit.status, 403);
      await head.request("PUT", `/api/v1/branches/${ws.branchAId}/settings`, {
        resultUploadOpen: true,
      });

      // Re-submit cleanly -> Branch approval + publish (v1)
      const submitted = await stClient.request("POST", `/api/v1/results/sheets/${mathSheetId}/submit`, {});
      assert.equal(submitted.status, 200);
      assert.equal(submitted.data.sheet.status, "UNDER_BRANCH_REVIEW");

      const branchPub = await head.request(
        "POST",
        `/api/v1/results/sheets/${mathSheetId}/branch-decision`,
        { decision: "APPROVED", publishImmediately: true },
      );
      assert.equal(branchPub.status, 200);
      assert.equal(branchPub.data.sheet.status, "PUBLISHED");
      assert.equal(branchPub.data.version.versionNumber, 1);

      // Reopen v1 -> correct score -> republish v2 while preserving v1
      const reopened = await head.request("POST", `/api/v1/results/sheets/${mathSheetId}/reopen`, {
        reason: "Exam script remarking approved",
      });
      assert.equal(reopened.status, 200);
      assert.equal(reopened.data.sheet.status, "REOPENED");

      await stClient.request("PUT", `/api/v1/results/sheets/${mathSheetId}/scores`, {
        entries: [
          { studentSubjectResultId: rows[1].id, assessmentComponentId: compCa.id, entryStatus: "SCORED", score: 20 },
          { studentSubjectResultId: rows[1].id, assessmentComponentId: compExam.id, entryStatus: "SCORED", score: 40 },
        ],
        reason: "Script remarked",
      });
      await stClient.request("POST", `/api/v1/results/sheets/${mathSheetId}/submit`, {});
      const branchPub2 = await head.request(
        "POST",
        `/api/v1/results/sheets/${mathSheetId}/branch-decision`,
        { decision: "APPROVED", publishImmediately: true },
      );
      assert.equal(branchPub2.status, 200);
      assert.equal(branchPub2.data.version.versionNumber, 2);

      // Verify v1 and v2 versions both preserved
      const detail = await head.request("GET", `/api/v1/results/sheets/${mathSheetId}`);
      assert.equal(detail.data.sheet.versions.length, 2);

      // Switch Branch approval to DIRECT_PUBLISH, then Class Teacher submits English -> publishes immediately!
      await head.request("PUT", `/api/v1/branches/${ws.branchAId}/settings`, {
        approvalMode: "DIRECT_PUBLISH",
      });
      const engInit = await head.request("POST", "/api/v1/results/sheets/initialize", {
        classSubjectId: csEng.id,
        academicTermId: term1.id,
        assessmentStructureId: engStruct.id,
      });
      const engSheetId = engInit.data.sheet.id;
      const engRows = engInit.data.sheet.studentSubjectResults;
      const engComp = engStruct.components[0];

      await ctClient.request("PUT", `/api/v1/results/sheets/${engSheetId}/scores`, {
        entries: [
          { studentSubjectResultId: engRows[0].id, assessmentComponentId: engComp.id, entryStatus: "SCORED", score: 85 },
          { studentSubjectResultId: engRows[1].id, assessmentComponentId: engComp.id, entryStatus: "ABSENT", score: null },
        ],
      });
      const engSubmit = await ctClient.request("POST", `/api/v1/results/sheets/${engSheetId}/submit`, {});
      assert.equal(engSubmit.status, 200);
      assert.equal(engSubmit.data.sheet.status, "PUBLISHED");

      // While upload window is OPEN and term is not COMPLETED, editing a PUBLISHED sheet directly saves cleanly and republishes v2
      const directEditPublished = await ctClient.request(
        "PUT",
        `/api/v1/results/sheets/${engSheetId}/scores`,
        {
          entries: [
            { studentSubjectResultId: engRows[0].id, assessmentComponentId: engComp.id, entryStatus: "SCORED", score: 88 },
          ],
        },
      );
      assert.equal(directEditPublished.status, 200);
      const engRepublish = await ctClient.request(
        "POST",
        `/api/v1/results/sheets/${engSheetId}/submit`,
        {},
      );
      assert.equal(engRepublish.status, 200);
      assert.equal(engRepublish.data.sheet.status, "PUBLISHED");
      assert.equal(engRepublish.data.version.versionNumber, 2);

      // Dynamic custom grading scale (2 bands A/B) + term-wide apply-branch-standard (CA1 + CA2 + EXAM)
      const abScaleRes = await head.request("POST", "/api/v1/assessments/grading-scales", {
        name: "Simple AB Standard",
        activateImmediately: true,
        exclusive: true,
        bands: [
          { minPercentage: 50, maxPercentage: 100, gradeLabel: "A", remark: "Pass", displayOrder: 1 },
          { minPercentage: 0, maxPercentage: 49.99, gradeLabel: "B", remark: "Below", displayOrder: 2 },
        ],
      });
      assert.equal(abScaleRes.status, 201);
      assert.equal(abScaleRes.data.gradingScale.status, "ACTIVE");
      const oldScale = await prisma.gradingScale.findUniqueOrThrow({
        where: { id: scaleId },
        select: { status: true },
      });
      assert.equal(oldScale.status, "ARCHIVED");

      const term2Res = await head.request(
        "POST",
        `/api/v1/academics/sessions/${session.id}/terms`,
        {
          name: "Second Term",
          startDate: "2027-01-10",
          endDate: "2027-04-10",
        },
      );
      assert.equal(term2Res.status, 201);

      const badTotal = await head.request(
        "POST",
        "/api/v1/assessments/structures/apply-branch-standard",
        {
          academicTermId: term2Res.data.term.id,
          gradingScaleId: abScaleRes.data.gradingScale.id,
          components: [
            { name: "First CA", code: "CA1", maxScore: 20, displayOrder: 1 },
            { name: "Exam", code: "EXAM", maxScore: 70, displayOrder: 2 },
          ],
        },
      );
      assert.equal(badTotal.status, 400);

      const appliedTerm2 = await head.request(
        "POST",
        "/api/v1/assessments/structures/apply-branch-standard",
        {
          academicTermId: term2Res.data.term.id,
          gradingScaleId: abScaleRes.data.gradingScale.id,
          components: [
            { name: "First CA", code: "CA1", maxScore: 15, displayOrder: 1 },
            { name: "Second CA", code: "CA2", maxScore: 15, displayOrder: 2 },
            { name: "Exam", code: "EXAM", maxScore: 70, displayOrder: 3 },
          ],
        },
      );
      assert.equal(appliedTerm2.status, 200);
      assert.equal(appliedTerm2.data.createdCount, 2);
      assert.equal(appliedTerm2.data.updatedCount, 0);
      assert.equal(appliedTerm2.data.skippedLockedCount, 0);

      // Applying branch standard automatically initializes term ResultSheets with enrolled students
      const term2Sheets = await prisma.resultSheet.findMany({
        where: { branchId: ws.branchAId, academicTermId: term2Res.data.term.id },
        include: { _count: { select: { studentSubjectResults: true } } },
      });
      assert.equal(term2Sheets.length, 2);
      assert.equal(term2Sheets[0]._count.studentSubjectResults, 2);

      // Teacher can open assigned subject sheet on-demand via /api/v1/results/sheets/open
      const openSt = await stClient.request("POST", "/api/v1/results/sheets/open", {
        classSubjectId: csMath.id,
        academicTermId: term2Res.data.term.id,
      });
      assert.equal(openSt.status, 200);
      assert.equal(openSt.data.sheet.status, "DRAFT");
      assert.equal(openSt.data.sheet.studentSubjectResults.length, 2);

      // Re-applying on term1 preserves locked / in-use result sheets safely
      const appliedTerm1 = await head.request(
        "POST",
        "/api/v1/assessments/structures/apply-branch-standard",
        {
          academicTermId: term1.id,
          gradingScaleId: abScaleRes.data.gradingScale.id,
          components: [
            { name: "CA", code: "CA", maxScore: 40, displayOrder: 1 },
            { name: "Exam", code: "EXAM", maxScore: 60, displayOrder: 2 },
          ],
        },
      );
      assert.equal(appliedTerm1.status, 200);
      assert.equal(appliedTerm1.data.skippedLockedCount, 2);
      assert.equal(appliedTerm1.data.createdCount, 0);
      assert.equal(appliedTerm1.data.updatedCount, 0);

      // Registering a new student automatically syncs into existing non-completed term sheets under the hood
      const regAutoSync = await head.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-S3-${suffix}`,
        firstName: "Bola",
        lastName: "Adeyemi",
        initialEnrollment: {
          academicSessionId: session.id,
          schoolClassId: cls.id,
          enrollmentDate: "2026-09-10",
        },
      });
      assert.equal(regAutoSync.status, 201);
      const mathSheetT2AfterReg = await head.request(
        "GET",
        `/api/v1/results/sheets/${openSt.data.sheet.id}`,
      );
      assert.equal(mathSheetT2AfterReg.status, 200);
      assert.equal(mathSheetT2AfterReg.data.sheet.studentSubjectResults.length, 3);

      // Per-student overview defaults to active session terms and supports combined terms (term1 + term2)
      const overviewDefault = await head.request("GET", "/api/v1/results/student-overview");
      assert.equal(overviewDefault.status, 200);
      assert.equal(overviewDefault.data.session.id, session.id);
      assert.ok(overviewDefault.data.selectedTermIds.length >= 1);
      assert.equal(overviewDefault.data.students.length, 3);

      const overviewCombined = await head.request(
        "GET",
        `/api/v1/results/student-overview?academicSessionId=${session.id}&termIds=${term1.id},${term2Res.data.term.id}`,
      );
      assert.equal(overviewCombined.status, 200);
      assert.equal(overviewCombined.data.selectedTermIds.length, 2);
      const firstStudent = overviewCombined.data.students.find((s) => s.scoredSubjectCount > 0);
      assert.ok(firstStudent);
      assert.ok(firstStudent.subjects.length >= 2);

      // Opening a sheet in a brand-new Term 3 without re-applying Scales & Assessments auto-inherits the branch standard
      const term3Res = await head.request(
        "POST",
        `/api/v1/academics/sessions/${session.id}/terms`,
        {
          name: "Third Term",
          startDate: "2027-04-20",
          endDate: "2027-07-20",
          isPromotionTerm: true,
        },
      );
      assert.equal(term3Res.status, 201);
      const openInheritedT3 = await stClient.request("POST", "/api/v1/results/sheets/open", {
        classSubjectId: csMath.id,
        academicTermId: term3Res.data.term.id,
      });
      assert.equal(openInheritedT3.status, 200);
      assert.equal(openInheritedT3.data.sheet.assessmentStructure.components.length, 3);

      // Next Session Lifecycle: pre-assigned Class Teacher carryover deduplication, DRAFT session term lock & cross-session assessment inheritance
      const cls2Res = await head.request("POST", "/api/v1/academics/classes", {
        name: "JSS 3",
        code: "JSS3",
      });
      assert.equal(cls2Res.status, 201);
      const cls2 = cls2Res.data.schoolClass;

      const s2Res = await head.request("POST", "/api/v1/academics/sessions", {
        name: "2027/2028",
        startDate: "2027-09-01",
        endDate: "2028-07-31",
      });
      assert.equal(s2Res.status, 201);
      const s2 = s2Res.data.session;

      const s2Term1Res = await head.request("POST", `/api/v1/academics/sessions/${s2.id}/terms`, {
        name: "First Term",
        startDate: "2027-09-05",
        endDate: "2027-12-18",
      });
      assert.equal(s2Term1Res.status, 201);
      const s2Term1 = s2Term1Res.data.term;

      // Cannot activate a term inside a DRAFT session before activating the session
      const prematureTermAct = await head.request(
        "POST",
        `/api/v1/academics/terms/${s2Term1.id}/activate`,
        {},
      );
      assert.equal(prematureTermAct.status, 409);

      // Pre-assign `ct` to JSS 3 in Session 2 before Session 2 is activated
      const preAssignCtS2 = await head.request("POST", "/api/v1/teachers/class-assignments", {
        teacherProfileId: ctRes.data.teacherProfile.id,
        schoolClassId: cls2.id,
        academicSessionId: s2.id,
        effectiveFrom: "2027-09-01",
      });
      assert.equal(preAssignCtS2.status, 201);

      // Activate Session 2 -> carries over ClassSubjects & Subject Teacher without duplicating `ct` onto JSS 2
      const actS2Res = await head.request("POST", `/api/v1/academics/sessions/${s2.id}/activate`, {
        completePreviousActive: true,
      });
      assert.equal(actS2Res.status, 200);

      const teachersAfterS2 = await head.request("GET", "/api/v1/teachers");
      assert.equal(teachersAfterS2.status, 200);
      const ctProfileAfter = teachersAfterS2.data.teachers.find(
        (t) => t.id === ctRes.data.teacherProfile.id,
      );
      const ctS2Assignments = ctProfileAfter.classTeacherAssignments.filter(
        (a) => a.academicSession.id === s2.id,
      );
      assert.equal(ctS2Assignments.length, 1);
      assert.equal(ctS2Assignments[0].schoolClass.id, cls2.id);

      // Activate Session 2 Term 1, open Math sheet in Session 2 via carried-over Subject Teacher -> auto-inherits 3-component branch standard
      const actS2T1 = await head.request(
        "POST",
        `/api/v1/academics/terms/${s2Term1.id}/activate`,
        {},
      );
      assert.equal(actS2T1.status, 200);

      const s2ClassSubjects = await head.request(
        "GET",
        `/api/v1/academics/class-subjects?academicSessionId=${s2.id}&schoolClassId=${cls.id}`,
      );
      assert.equal(s2ClassSubjects.status, 200);
      const s2CsMath = s2ClassSubjects.data.classSubjects.find(
        (c) => c.subject.id === mathSub.id,
      );
      assert.ok(s2CsMath);

      const openS2Math = await stClient.request("POST", "/api/v1/results/sheets/open", {
        classSubjectId: s2CsMath.id,
        academicTermId: s2Term1.id,
      });
      assert.equal(openS2Math.status, 200);
      assert.equal(openS2Math.data.sheet.assessmentStructure.components.length, 3);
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
