import test from "node:test";
import assert from "node:assert/strict";
import { disconnectPrisma } from "@bolxolve/database";
import { resolveNextClassId, resolveNextClassInfo } from "@bolxolve/utils";
import {
  bootstrapTenantWorkspace,
  HttpSessionClient,
  startEphemeralTestServer,
} from "./helpers/http-fixture.mjs";

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

test("Unit: 3-tier next-class hierarchy resolver handles explicit, stream-suffix, and drag-order naming", () => {
  const jss1Diamond = { id: "c1", name: "JSS1 Diamond", displayOrder: 1 };
  const jss1Gold = { id: "c2", name: "JSS1 Gold", displayOrder: 2 };
  const jss2Diamond = { id: "c3", name: "JSS2 Diamond", displayOrder: 3 };
  const jss2Gold = { id: "c4", name: "JSS2 Gold", displayOrder: 4 };
  const foundation = { id: "c5", name: "Foundation", displayOrder: 5 };
  const reception = { id: "c6", name: "Reception", displayOrder: 6 };
  const customTerminal = {
    id: "c7",
    name: "Graduating Apex",
    displayOrder: 7,
    isGraduatingClass: true,
    allowNextClassPromotion: false,
  };
  const jss3Configured = {
    id: "c8",
    name: "JSS3",
    displayOrder: 8,
    isGraduatingClass: true,
    allowNextClassPromotion: true,
    defaultNextClassId: "c1",
  };
  const all = [
    jss1Diamond,
    jss1Gold,
    jss2Diamond,
    jss2Gold,
    foundation,
    reception,
    customTerminal,
    jss3Configured,
  ];

  // Stream suffix matching
  assert.equal(resolveNextClassId(jss1Diamond, all), "c3");
  assert.equal(resolveNextClassId(jss1Gold, all), "c4");

  // Explicit defaultNextClassId override beats everything
  const configuredRes = resolveNextClassInfo(jss3Configured, all);
  assert.equal(configuredRes.nextClassId, "c1");
  assert.equal(configuredRes.source, "CONFIGURED");

  // Custom naming falls back cleanly to branch displayOrder hierarchy
  const hierarchyRes = resolveNextClassInfo(foundation, all);
  assert.equal(hierarchyRes.nextClassId, "c6");
  assert.equal(hierarchyRes.source, "HIERARCHY");

  // Terminal graduating class resolves to empty string
  const termRes = resolveNextClassInfo(customTerminal, all);
  assert.equal(termRes.nextClassId, "");
  assert.equal(termRes.source, "TERMINAL");
});

test(
  "Slice 6 E2E: progressive cumulative, ABSENT resolution gate, AnnualResult finalization & recalculation, Class Teacher promotion",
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

      // Setup 2026/2027 (Terms 1 + 2 promotion) & destination 2027/2028 session
      const s1 = (
        await head.request("POST", "/api/v1/academics/sessions", {
          name: "2026/2027",
          startDate: "2026-09-01",
          endDate: "2027-07-31",
        })
      ).data.session;
      await head.request("POST", `/api/v1/academics/sessions/${s1.id}/activate`, {});
      const s2 = (
        await head.request("POST", "/api/v1/academics/sessions", {
          name: "2027/2028",
          startDate: "2027-09-01",
          endDate: "2028-07-31",
        })
      ).data.session;

      const t1 = (
        await head.request("POST", `/api/v1/academics/sessions/${s1.id}/terms`, {
          name: "First Term",
          sequenceNumber: 1,
          startDate: "2026-09-01",
          endDate: "2026-12-18",
        })
      ).data.term;
      const t2 = (
        await head.request("POST", `/api/v1/academics/sessions/${s1.id}/terms`, {
          name: "Promotion Term",
          sequenceNumber: 2,
          startDate: "2027-01-10",
          endDate: "2027-07-25",
          isPromotionTerm: true,
        })
      ).data.term;

      const pri5 = (
        await head.request("POST", "/api/v1/academics/classes", { name: "Primary 5", code: "PR5" })
      ).data.schoolClass;
      const pri6 = (
        await head.request("POST", "/api/v1/academics/classes", { name: "Primary 6", code: "PR6" })
      ).data.schoolClass;
      const mathSub = (
        await head.request("POST", "/api/v1/academics/subjects", { name: "Mathematics", code: "MTH" })
      ).data.subject;
      const sciSub = (
        await head.request("POST", "/api/v1/academics/subjects", { name: "Science", code: "SCI" })
      ).data.subject;

      const csMath = (
        await head.request("POST", "/api/v1/academics/class-subjects", {
          schoolClassId: pri5.id,
          subjectId: mathSub.id,
          academicSessionId: s1.id,
        })
      ).data.classSubject;
      const csSci = (
        await head.request("POST", "/api/v1/academics/class-subjects", {
          schoolClassId: pri5.id,
          subjectId: sciSub.id,
          academicSessionId: s1.id,
        })
      ).data.classSubject;

      const stu = await head.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-CU-${suffix}`,
        firstName: "Tunde",
        lastName: "Balogun",
        initialEnrollment: {
          academicSessionId: s1.id,
          schoolClassId: pri5.id,
          enrollmentDate: "2026-09-01",
        },
      });
      const studentId = stu.data.student.id;
      const enrollment1Id = stu.data.enrollment.id;

      // Onboard Class Teacher & login
      const ctRes = await head.request("POST", "/api/v1/teachers", {
        fullName: `Primary Five Teacher ${suffix}`,
        password: "PriFive#2026",
        roleNames: ["Class Teacher"],
      });
      await head.request("POST", "/api/v1/teachers/class-assignments", {
        teacherProfileId: ctRes.data.teacherProfile.id,
        schoolClassId: pri5.id,
        academicSessionId: s1.id,
        effectiveFrom: "2026-09-01",
      });
      const ctClient = new HttpSessionClient(baseUrl);
      await ctClient.request("POST", "/api/v1/auth/login", {
        username: ctRes.data.account.username,
        password: "PriFive#2026",
      });
      await ctClient.request("POST", "/api/v1/auth/change-password", {
        currentPassword: "PriFive#2026",
        newPassword: "PriFiveFinal#2026",
      });

      const scale = (
        await head.request("POST", "/api/v1/assessments/grading-scales", {
          name: "Primary Scale",
          version: 1,
          bands: [
            { minPercentage: 70, maxPercentage: 100, gradeLabel: "A", remark: "Excellent", displayOrder: 1 },
            { minPercentage: 0, maxPercentage: 69.99, gradeLabel: "C", remark: "Credit", displayOrder: 2 },
          ],
        })
      ).data.gradingScale;
      await head.request("POST", `/api/v1/assessments/grading-scales/${scale.id}/activate`, {});

      // Math T1 (80), Math T2 (90) -> Math Avg = 85.00; Sci T1 (70), Sci T2 (ABSENT initially)
      for (const [csId, tObj, scoreOrAbsent] of [
        [csMath.id, t1, { status: "SCORED", score: 80 }],
        [csMath.id, t2, { status: "SCORED", score: 90 }],
        [csSci.id, t1, { status: "SCORED", score: 70 }],
        [csSci.id, t2, { status: "ABSENT", score: null }],
      ]) {
        const st = (
          await head.request("POST", "/api/v1/assessments/structures", {
            classSubjectId: csId,
            academicTermId: tObj.id,
            gradingScaleId: scale.id,
            components: [{ name: "Total", code: "TOT", maxScore: 100, displayOrder: 1 }],
          })
        ).data.structure;
        const init = await head.request("POST", "/api/v1/results/sheets/initialize", {
          classSubjectId: csId,
          academicTermId: tObj.id,
          assessmentStructureId: st.id,
        });
        const shId = init.data.sheet.id;
        const ssrId = init.data.sheet.studentSubjectResults[0].id;
        await ctClient.request("PUT", `/api/v1/results/sheets/${shId}/scores`, {
          entries: [
            {
              studentSubjectResultId: ssrId,
              assessmentComponentId: st.components[0].id,
              entryStatus: scoreOrAbsent.status,
              score: scoreOrAbsent.score,
            },
          ],
        });
        const sub = await ctClient.request("POST", `/api/v1/results/sheets/${shId}/submit`, {});
        assert.equal(sub.status, 200);
        assert.equal(sub.data.sheet.status, "PUBLISHED");
      }

      // 1. Progressive cumulative computes 77.50 cleanly without treating absent T2 as 0
      const cumProv = await head.request("GET", `/api/v1/results/enrollments/${enrollment1Id}/cumulative`);
      assert.equal(cumProv.status, 200);
      assert.equal(cumProv.data.calculation.overallAverageDisplay, 77.5);

      // 2. Branch Head can also reclassify ABSENT -> EXEMPTED (with audit reason) -> auto-republishes sheet v2!
      const sheets = (await head.request("GET", "/api/v1/results/sheets")).data.sheets;
      const sciT2Sheet = sheets.find(
        (x) => x.classSubject.subject.code === "SCI" && x.academicTerm.name === "Promotion Term",
      );
      const sciT2Detail = (await head.request("GET", `/api/v1/results/sheets/${sciT2Sheet.id}`)).data.sheet;
      const absentSsrId = sciT2Detail.studentSubjectResults[0].id;

      const resolved = await head.request(
        "POST",
        `/api/v1/results/subject-results/${absentSsrId}/resolve-exception`,
        {
          resolutionStatus: "EXEMPTED",
          reason: "Verified medical exemption certificate on file",
        },
      );
      assert.equal(resolved.status, 200);
      assert.equal(resolved.data.studentSubjectResult.subjectTermStatus, "EXEMPTED");

      // Cumulative is now READY: Math = (80+90)/2 = 85.00; Science = 70.00 (1 eligible term); Overall = (85+70)/2 = 77.50 (A)
      const cumReady = await head.request("GET", `/api/v1/results/enrollments/${enrollment1Id}/cumulative`);
      assert.equal(cumReady.data.calculation.status, "READY");
      assert.equal(cumReady.data.calculation.overallAverageDisplay, 77.5);
      assert.equal(cumReady.data.calculation.gradeLabel, "A");

      // 3. Finalize AnnualResult v1 -> recalculate after a score change -> v1 SUPERSEDED, v2 FINALIZED!
      const annual1 = await head.request("POST", "/api/v1/results/annual/finalize", {
        academicSessionId: s1.id,
        studentEnrollmentIds: [enrollment1Id],
      });
      assert.equal(annual1.status, 201);
      assert.equal(annual1.data.annualResults[0].versionNumber, 1);
      assert.equal(Number(annual1.data.annualResults[0].overallAverageDisplay), 77.5);
      assert.equal(annual1.data.annualResults[0].subjects.length, 2);

      // Reopen & adjust Sci T1 from 70 to 90 -> Math=85, Sci=90 -> Overall=87.50; verify old annual flips to NEEDS_RECALCULATION
      const sciT1Sheet = sheets.find(
        (x) => x.classSubject.subject.code === "SCI" && x.academicTerm.name === "First Term",
      );
      const sciT1Detail = (await head.request("GET", `/api/v1/results/sheets/${sciT1Sheet.id}`)).data.sheet;
      await head.request("POST", `/api/v1/results/sheets/${sciT1Sheet.id}/reopen`, {
        reason: "Practical lab mark added",
      });
      await ctClient.request("PUT", `/api/v1/results/sheets/${sciT1Sheet.id}/scores`, {
        entries: [
          {
            studentSubjectResultId: sciT1Detail.studentSubjectResults[0].id,
            assessmentComponentId: sciT1Detail.assessmentStructure.components[0].id,
            entryStatus: "SCORED",
            score: 90,
          },
        ],
      });
      await ctClient.request("POST", `/api/v1/results/sheets/${sciT1Sheet.id}/submit`, {});

      const midAnnuals = (await head.request("GET", `/api/v1/results/enrollments/${enrollment1Id}/annual`)).data.annualResults;
      assert.equal(midAnnuals[0].status, "NEEDS_RECALCULATION");

      const annual2 = await head.request("POST", "/api/v1/results/annual/finalize", {
        academicSessionId: s1.id,
        studentEnrollmentIds: [enrollment1Id],
        reason: "Recalculated after lab mark update",
      });
      assert.equal(annual2.status, 201);
      assert.equal(annual2.data.annualResults[0].versionNumber, 2);
      assert.equal(Number(annual2.data.annualResults[0].overallAverageDisplay), 87.5);

      const finalAnnuals = (await head.request("GET", `/api/v1/results/enrollments/${enrollment1Id}/annual`)).data.annualResults;
      assert.equal(finalAnnuals.length, 2);
      assert.equal(finalAnnuals[0].status, "FINALIZED");
      assert.equal(finalAnnuals[1].status, "SUPERSEDED");

      // 4. Promotion (Class Teacher-only per SO-01): Branch Head lacks CTA & students.promote -> rejected (403); Class Teacher succeeds!
      assert.equal(
        (
          await head.request("POST", "/api/v1/students/promotions", {
            promotionTermId: t2.id,
            targetAcademicSessionId: s2.id,
            items: [{ studentId, sourceEnrollmentId: enrollment1Id, targetClassId: pri6.id }],
          })
        ).status,
        403,
      );

      const promoted = await ctClient.request("POST", "/api/v1/students/promotions", {
        promotionTermId: t2.id,
        targetAcademicSessionId: s2.id,
        items: [
          {
            studentId,
            sourceEnrollmentId: enrollment1Id,
            targetClassId: pri6.id,
            note: "Promoted to Primary 6",
          },
        ],
      });
      assert.equal(promoted.status, 201);
      assert.equal(promoted.data.promotions[0].targetPlacement.changeReason, "PROMOTION");
      assert.equal(promoted.data.promotions[0].targetPlacement.schoolClassId, pri6.id);

      // 5. Start-of-session Bulk Shuffling (move promoted enrollment into another class) + Graduation workflow
      const pri6b = (
        await head.request("POST", "/api/v1/academics/classes", { name: "Primary 6B", code: "PR6B" })
      ).data.schoolClass;
      const promotedEnrollmentId = promoted.data.promotions[0].targetEnrollment.id;
      const bulkMoved = await head.request("POST", "/api/v1/students/bulk-transfer", {
        enrollmentIds: [promotedEnrollmentId],
        targetClassId: pri6b.id,
        effectiveDate: "2027-09-01",
        changeReason: "MANUAL_PLACEMENT",
      });
      assert.equal(bulkMoved.status, 200);
      assert.equal(bulkMoved.data.count, 1);

      // Second student in Primary 5: graduating a non-graduating class is rejected (422);
      // once configured as Graduating + Can Promote, graduating succeeds (201)
      const gradStuRes = await head.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-GR-${suffix}`,
        firstName: "Ngozi",
        lastName: "Grad",
        initialEnrollment: {
          academicSessionId: s1.id,
          schoolClassId: pri5.id,
          enrollmentDate: "2026-09-05",
        },
      });
      assert.equal(gradStuRes.status, 201);
      const nonGradRes = await ctClient.request("POST", "/api/v1/students/promotions", {
        promotionTermId: t2.id,
        items: [
          {
            studentId: gradStuRes.data.student.id,
            sourceEnrollmentId: gradStuRes.data.enrollment.id,
            action: "GRADUATE",
            note: "Not yet a graduating class",
          },
        ],
      });
      assert.equal(nonGradRes.status, 422);

      const markGradRes = await head.request("PATCH", `/api/v1/academics/classes/${pri5.id}`, {
        isGraduatingClass: true,
        allowNextClassPromotion: true,
        defaultNextClassId: pri6.id,
      });
      assert.equal(markGradRes.status, 200);
      assert.equal(markGradRes.data.schoolClass.isGraduatingClass, true);
      assert.equal(markGradRes.data.schoolClass.allowNextClassPromotion, true);

      const gradRes = await ctClient.request("POST", "/api/v1/students/promotions", {
        promotionTermId: t2.id,
        items: [
          {
            studentId: gradStuRes.data.student.id,
            sourceEnrollmentId: gradStuRes.data.enrollment.id,
            action: "GRADUATE",
            note: "Completed studies",
          },
        ],
      });
      assert.equal(gradRes.status, 201);
      assert.equal(gradRes.data.graduated[0].student.status, "GRADUATED");

      // 6. Pre-transition readiness check & Completed-session Catch-Up Promotion workflow
      // Create matching "Diamond" arms on Primary 5 and Primary 6 to verify same-name arm preservation
      const pri5Arm = (
        await head.request("POST", `/api/v1/academics/classes/${pri5.id}/arms`, {
          name: "Diamond",
        })
      ).data.arm;
      const pri6Arm = (
        await head.request("POST", `/api/v1/academics/classes/${pri6.id}/arms`, {
          name: "Diamond",
        })
      ).data.arm;

      const lateStuA = await head.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-CU1-${suffix}`,
        firstName: "Amina",
        lastName: "Carryover",
        initialEnrollment: {
          academicSessionId: s1.id,
          schoolClassId: pri5.id,
          classArmId: pri5Arm.id,
          enrollmentDate: "2026-09-05",
        },
      });
      assert.equal(lateStuA.status, 201);
      const lateStuB = await head.request("POST", "/api/v1/students", {
        admissionNumber: `ADM-CU2-${suffix}`,
        firstName: "Bola",
        lastName: "Latepromo",
        initialEnrollment: {
          academicSessionId: s1.id,
          schoolClassId: pri5.id,
          enrollmentDate: "2026-09-05",
        },
      });
      assert.equal(lateStuB.status, 201);

      // Session readiness check before completing s1 reports 2 unpromoted students in pri5
      const readinessRes = await head.request(
        "GET",
        `/api/v1/academics/sessions/${s1.id}/readiness`,
      );
      assert.equal(readinessRes.status, 200);
      assert.equal(readinessRes.data.totalPendingStudents, 2);
      assert.equal(readinessRes.data.classes[0].schoolClassId, pri5.id);
      assert.equal(readinessRes.data.classes[0].pendingCount, 2);

      // Complete s1 and activate s2 anyway (simulating early session transition)
      const activateS2Res = await head.request(
        "POST",
        `/api/v1/academics/sessions/${s2.id}/activate`,
        { completePreviousActive: true },
      );
      assert.equal(activateS2Res.status, 200);

      // Create an active term & open DRAFT result sheet in s2 pri6 to verify late promotion auto-syncs roster
      const s2Term1 = (
        await head.request("POST", `/api/v1/academics/sessions/${s2.id}/terms`, {
          name: "First Term",
          startDate: "2027-09-01",
          endDate: "2027-12-15",
          isPromotionTerm: false,
        })
      ).data.term;
      await head.request("POST", `/api/v1/academics/terms/${s2Term1.id}/activate`, {
        completePreviousActive: true,
      });
      const engSub = (
        await head.request("POST", "/api/v1/academics/subjects", {
          name: "English Catchup",
          code: "ENGC",
        })
      ).data.subject;
      const csPri6Eng = (
        await head.request("POST", "/api/v1/academics/class-subjects", {
          schoolClassId: pri6.id,
          subjectId: engSub.id,
          academicSessionId: s2.id,
        })
      ).data.classSubject;
      const s2Struct = (
        await head.request("POST", "/api/v1/assessments/structures", {
          classSubjectId: csPri6Eng.id,
          academicTermId: s2Term1.id,
          gradingScaleId: scale.id,
          components: [{ name: "Exam", code: "EXM", maxScore: 100, displayOrder: 1 }],
        })
      ).data.structure;
      const s2DraftSheetRes = await head.request("POST", "/api/v1/results/sheets/initialize", {
        classSubjectId: csPri6Eng.id,
        academicTermId: s2Term1.id,
        assessmentStructureId: s2Struct.id,
      });
      assert.equal(s2DraftSheetRes.status, 201);
      const s2SheetId = s2DraftSheetRes.data.sheet.id;

      // Branch catch-up queue shows both pending students from completed s1 + suggests pri6
      const catchupList = await head.request("GET", "/api/v1/students/catchup-promotions");
      assert.equal(catchupList.status, 200);
      assert.equal(catchupList.data.totalPendingStudents, 2);
      assert.equal(catchupList.data.sessions[0].classes[0].suggestedTargetClassId, pri6.id);

      // Class Teacher workspace detects pendingCarryOverSessions for completed s1
      const ctWsAfterSwitch = await ctClient.request("GET", "/api/v1/teachers/my-workspace");
      assert.equal(ctWsAfterSwitch.status, 200);
      assert.equal(ctWsAfterSwitch.data.pendingCarryOverSessions.length, 1);
      assert.equal(ctWsAfterSwitch.data.pendingCarryOverSessions[0].pendingCount, 2);

      // Branch Admin catch-up promotes lateStuA into s2 pri6 -> preserves Diamond arm + auto-syncs into s2DraftSheet
      const branchCatchupPromote = await head.request("POST", "/api/v1/students/promotions", {
        promotionTermId: t2.id,
        targetAcademicSessionId: s2.id,
        items: [
          {
            studentId: lateStuA.data.student.id,
            sourceEnrollmentId: lateStuA.data.enrollment.id,
            action: "PROMOTE",
            targetClassId: pri6.id,
            note: "Branch Admin carry-over catch-up",
          },
        ],
      });
      assert.equal(branchCatchupPromote.status, 201);
      assert.equal(branchCatchupPromote.data.promotions[0].targetPlacement.classArmId, pri6Arm.id);

      const sheetAfterA = (
        await head.request("GET", `/api/v1/results/sheets/${s2SheetId}`)
      ).data.sheet;
      const syncedRowA = sheetAfterA.studentSubjectResults.find(
        (r) => r.studentEnrollmentId === branchCatchupPromote.data.promotions[0].targetEnrollment.id,
      );
      assert.ok(syncedRowA, "Promoted carry-over student auto-synced onto existing draft ResultSheet");

      // Class Teacher catch-up promotes lateStuB from completed s1 into active s2
      const ctCatchupPromote = await ctClient.request("POST", "/api/v1/students/promotions", {
        promotionTermId: t2.id,
        targetAcademicSessionId: s2.id,
        items: [
          {
            studentId: lateStuB.data.student.id,
            sourceEnrollmentId: lateStuB.data.enrollment.id,
            action: "PROMOTE",
            targetClassId: pri6.id,
            note: "Class Teacher late catch-up",
          },
        ],
      });
      assert.equal(ctCatchupPromote.status, 201);

      const catchupAfter = await head.request("GET", "/api/v1/students/catchup-promotions");
      assert.equal(catchupAfter.status, 200);
      assert.equal(catchupAfter.data.totalPendingStudents, 0);

      // Creating a follow-on session automatically carries over active class subjects from prior session
      const s3Res = await head.request("POST", "/api/v1/academics/sessions", {
        name: "2028/2029",
        startDate: "2028-09-01",
        endDate: "2029-07-31",
      });
      assert.equal(s3Res.status, 201);
      const s3Offerings = (
        await head.request(
          "GET",
          `/api/v1/academics/class-subjects?academicSessionId=${s3Res.data.session.id}`,
        )
      ).data.classSubjects;
      assert.equal(s3Offerings.length >= 2, true);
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
