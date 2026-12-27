import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  type AssignClassTeacherDto,
  type AssignSubjectTeacherDto,
  type AuthAccountDto,
  type CreateTeacherDto,
  type CreateTeachingRequestDto,
  type ReviewTeachingRequestDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { hashPassword } from "../../security/password.js";
import { resolveOperationalBranchId } from "../../security/tenant-guard.js";
import {
  allocateUniqueUsername,
  assertUniqueAccountEmail,
} from "../../security/username.js";
import { parseIsoDateUtc } from "../academics/academics.service.js";
import { recordBranchAudit } from "../platform/audit.service.js";
import { resolveGradingBandsForSession } from "../results/cumulative.service.js";

export async function listTeachers(actor: AuthAccountDto, requestedBranchId?: string) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.teacherProfile.findMany({
    where: { branchId },
    include: {
      account: {
        select: {
          id: true,
          username: true,
          fullName: true,
          email: true,
          phoneNumber: true,
          status: true,
          accountRoles: { include: { role: { select: { id: true, name: true } } } },
        },
      },
      classTeacherAssignments: {
        where: { status: "ACTIVE" },
        include: {
          schoolClass: { select: { id: true, name: true } },
          classArm: { select: { id: true, name: true } },
          academicSession: { select: { id: true, name: true, status: true } },
        },
        orderBy: { academicSession: { startDate: "desc" } },
      },
      teachingAssignments: {
        where: { status: "ACTIVE" },
        include: {
          classSubject: {
            include: {
              schoolClass: { select: { id: true, name: true } },
              subject: { select: { id: true, name: true, code: true } },
              academicSession: { select: { id: true, name: true, status: true } },
            },
          },
          classArm: { select: { id: true, name: true } },
        },
        orderBy: { classSubject: { academicSession: { startDate: "desc" } } },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function createTeacherWithAccount(
  actor: AuthAccountDto,
  input: CreateTeacherDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();
  const passwordHash = await hashPassword(input.password);

  const created = await prisma.$transaction(async (tx) => {
    let roles = await tx.role.findMany({
      where: {
        branchId,
        scopeType: "BRANCH",
        name: { in: input.roleNames },
      },
      select: { id: true, name: true },
    });

    if (roles.length === 0) {
      roles = await tx.role.findMany({
        where: {
          branchId,
          scopeType: "BRANCH",
          name: { in: ["Class & Subject Teacher", "Class Teacher", "Subject Teacher"] },
        },
        select: { id: true, name: true },
      });
    }

    if (roles.length === 0) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        "Required system teacher role(s) are not initialized on this branch",
      );
    }

    const username = await allocateUniqueUsername(tx, input.fullName, input.username);
    const email = await assertUniqueAccountEmail(tx, input.email);
    const account = await tx.userAccount.create({
      data: {
        username,
        fullName: input.fullName,
        email,
        phoneNumber: input.phoneNumber ?? null,
        passwordHash,
        scopeType: "BRANCH",
        branchId,
        status: "ACTIVE",
      },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        phoneNumber: true,
        status: true,
      },
    });

    await tx.accountRole.createMany({
      data: roles.map((r) => ({
        accountId: account.id,
        roleId: r.id,
        assignedByAccountId: actor.id,
      })),
    });

    const profile = await tx.teacherProfile.create({
      data: {
        branchId,
        accountId: account.id,
        employeeNumber: input.employeeNumber ?? null,
        jobTitle: input.jobTitle ?? null,
        employmentType: input.employmentType ?? null,
        hireDate: input.hireDate ? parseIsoDateUtc(input.hireDate) : null,
      },
    });

    return { account, teacherProfile: profile, roles };
  });

  await recordBranchAudit(actor, branchId, {
    actionType: "TEACHER_CREATED",
    targetType: "TEACHER",
    targetId: created.teacherProfile.id,
    summary: `Onboarded teacher ${created.account.fullName} (${created.account.username})`,
  });

  return created;
}

export async function getTeacherWorkspace(
  actor: AuthAccountDto,
  requestedSessionId?: string,
  requestedTermId?: string,
) {
  if (actor.scopeType !== "BRANCH" || !actor.branchId) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Teacher workspace is only available to branch accounts",
    );
  }

  const prisma = getPrismaClient();
  const profileBase = await prisma.teacherProfile.findFirst({
    where: { branchId: actor.branchId, accountId: actor.id },
    select: { id: true },
  });

  if (!profileBase) {
    throw new ApiHttpError(
      404,
      ERROR_CODES.NOT_FOUND,
      "No teacher profile is linked to the active account",
    );
  }

  const [branchSessions, allCtaSummaries, allTaSummaries] = await Promise.all([
    prisma.academicSession.findMany({
      where: { branchId: actor.branchId },
      include: { terms: { orderBy: { sequenceNumber: "asc" } } },
      orderBy: { startDate: "desc" },
    }),
    prisma.classTeacherAssignment.findMany({
      where: {
        branchId: actor.branchId,
        teacherProfileId: profileBase.id,
        status: "ACTIVE",
      },
      select: {
        academicSessionId: true,
        schoolClassId: true,
        schoolClass: { select: { name: true } },
      },
    }),
    prisma.teachingAssignment.findMany({
      where: {
        branchId: actor.branchId,
        teacherProfileId: profileBase.id,
        status: "ACTIVE",
      },
      select: {
        classSubject: {
          select: {
            academicSessionId: true,
          },
        },
      },
    }),
  ]);

  const ctaClassesBySession = new Map<string, string[]>();
  for (const cta of allCtaSummaries) {
    const list = ctaClassesBySession.get(cta.academicSessionId) ?? [];
    list.push(cta.schoolClass.name);
    ctaClassesBySession.set(cta.academicSessionId, list);
  }
  const taCountBySession = new Map<string, number>();
  for (const ta of allTaSummaries) {
    const sid = ta.classSubject.academicSessionId;
    taCountBySession.set(sid, (taCountBySession.get(sid) ?? 0) + 1);
  }

  const branchActiveSession = branchSessions.find((s) => s.status === "ACTIVE") ?? null;

  const completedCtaSummaries = allCtaSummaries.filter((cta) => {
    const ses = branchSessions.find((s) => s.id === cta.academicSessionId);
    return ses?.status === "COMPLETED";
  });

  const pendingCarryOverSessions: Array<{
    sessionId: string;
    sessionName: string;
    promotionTermId: string | null;
    pendingCount: number;
    classNames: string[];
  }> = [];

  if (completedCtaSummaries.length > 0) {
    const completedIds = Array.from(new Set(completedCtaSummaries.map((c) => c.academicSessionId)));
    const completedClassIds = Array.from(new Set(completedCtaSummaries.map((c) => c.schoolClassId)));

    const unpromotedEnrollments = await prisma.studentEnrollment.findMany({
      where: {
        branchId: actor.branchId,
        academicSessionId: { in: completedIds },
        status: "ACTIVE",
        student: {
          status: "ACTIVE",
          ...(branchActiveSession
            ? {
                enrollments: {
                  none: {
                    branchId: actor.branchId,
                    academicSessionId: branchActiveSession.id,
                  },
                },
              }
            : {}),
        },
        classPlacements: {
          some: {
            effectiveTo: null,
            schoolClassId: { in: completedClassIds },
          },
        },
      },
      select: {
        academicSessionId: true,
        classPlacements: {
          where: { effectiveTo: null },
          take: 1,
          select: { schoolClassId: true, schoolClass: { select: { name: true } } },
        },
      },
    });

    const ctaPairKeys = new Set(
      completedCtaSummaries.map((c) => `${c.academicSessionId}:${c.schoolClassId}`),
    );
    const carryGrouped = new Map<string, { pendingCount: number; classNames: Set<string> }>();
    for (const enr of unpromotedEnrollments) {
      const pl = enr.classPlacements[0];
      if (!pl || !ctaPairKeys.has(`${enr.academicSessionId}:${pl.schoolClassId}`)) continue;
      const entry = carryGrouped.get(enr.academicSessionId) ?? {
        pendingCount: 0,
        classNames: new Set<string>(),
      };
      entry.pendingCount += 1;
      entry.classNames.add(pl.schoolClass.name);
      carryGrouped.set(enr.academicSessionId, entry);
    }

    for (const [sid, info] of carryGrouped.entries()) {
      const ses = branchSessions.find((s) => s.id === sid);
      if (!ses) continue;
      const promoTerm =
        ses.terms.find((t) => t.isPromotionTerm) ??
        (ses.terms.length > 0 ? ses.terms[ses.terms.length - 1] : null);
      pendingCarryOverSessions.push({
        sessionId: ses.id,
        sessionName: ses.name,
        promotionTermId: promoTerm?.isPromotionTerm ? promoTerm.id : null,
        pendingCount: info.pendingCount,
        classNames: Array.from(info.classNames),
      });
    }
  }
  const availableSessions = branchSessions
    .filter(
      (s) =>
        s.status === "ACTIVE" ||
        ctaClassesBySession.has(s.id) ||
        taCountBySession.has(s.id),
    )
    .sort((a, b) => {
      if (a.status === "ACTIVE" && b.status !== "ACTIVE") return -1;
      if (b.status === "ACTIVE" && a.status !== "ACTIVE") return 1;
      return b.startDate.getTime() - a.startDate.getTime();
    })
    .map((s) => ({
      id: s.id,
      name: s.name,
      status: s.status,
      startDate: s.startDate.toISOString().slice(0, 10),
      endDate: s.endDate.toISOString().slice(0, 10),
      classTeacherClasses: ctaClassesBySession.get(s.id) ?? [],
      subjectCount: taCountBySession.get(s.id) ?? 0,
    }));

  const targetSession = requestedSessionId
    ? branchSessions.find((s) => s.id === requestedSessionId) ?? null
    : branchActiveSession ??
      (availableSessions[0]
        ? branchSessions.find((s) => s.id === availableSessions[0].id) ?? null
        : null);

  if (requestedSessionId && !targetSession) {
    throw new ApiHttpError(
      404,
      ERROR_CODES.NOT_FOUND,
      "Requested academic session does not belong to this branch.",
    );
  }

  const targetSessionId = targetSession?.id ?? "__none__";
  const isHistoricalSession = Boolean(targetSession && targetSession.status !== "ACTIVE");

  const profile = await prisma.teacherProfile.findFirstOrThrow({
    where: { id: profileBase.id },
    include: {
      classTeacherAssignments: {
        where: { status: "ACTIVE", academicSessionId: targetSessionId },
        include: {
          schoolClass: {
            select: {
              id: true,
              name: true,
              code: true,
              isGraduatingClass: true,
              allowNextClassPromotion: true,
              defaultNextClassId: true,
            },
          },
          classArm: { select: { id: true, name: true } },
          academicSession: { select: { id: true, name: true, status: true } },
        },
      },
      teachingAssignments: {
        where: { status: "ACTIVE", classSubject: { academicSessionId: targetSessionId } },
        include: {
          classSubject: {
            include: {
              schoolClass: { select: { id: true, name: true } },
              subject: { select: { id: true, name: true, code: true } },
              academicSession: { select: { id: true, name: true, status: true } },
            },
          },
          classArm: { select: { id: true, name: true } },
        },
      },
      teachingAssignmentRequests: {
        where: targetSession
          ? { classSubject: { academicSessionId: targetSession.id } }
          : undefined,
        include: {
          classSubject: {
            include: {
              schoolClass: { select: { id: true, name: true } },
              subject: { select: { id: true, name: true, code: true } },
            },
          },
          classArm: { select: { id: true, name: true } },
        },
        orderBy: { requestedAt: "desc" },
      },
    },
  });

  // Also fetch PENDING requests targeted to classes overseen by this Class Teacher
  const overseenFilters = profile.classTeacherAssignments.map((cta) => ({
    classSubject: {
      schoolClassId: cta.schoolClassId,
      academicSessionId: cta.academicSessionId,
    },
    ...(cta.classArmId ? { classArmId: cta.classArmId } : {}),
  }));

  const incomingRequests =
    overseenFilters.length > 0 && !isHistoricalSession
      ? await prisma.teachingAssignmentRequest.findMany({
          where: {
            branchId: actor.branchId,
            status: "PENDING",
            OR: overseenFilters,
          },
          include: {
            teacherProfile: {
              include: { account: { select: { id: true, fullName: true, username: true } } },
            },
            classSubject: {
              include: {
                schoolClass: { select: { id: true, name: true } },
                subject: { select: { id: true, name: true, code: true } },
              },
            },
            classArm: { select: { id: true, name: true } },
          },
          orderBy: { requestedAt: "asc" },
        })
      : [];

  // Fetch branch settings and active grading bands; resolve selected term within targetSession
  const [branchSettings, resolvedGrading] = await Promise.all([
    prisma.branchSettings.findUnique({
      where: { branchId: actor.branchId },
      select: {
        resultEntryMode: true,
        approvalMode: true,
        resultUploadOpen: true,
        showSubjectPosition: true,
        showClassPosition: true,
      },
    }),
    resolveGradingBandsForSession(prisma, actor.branchId).catch(() => ({ bands: [] })),
  ]);

  const activeSession = targetSession;
  let selectedTermRecord = null as (typeof targetSession extends null
    ? never
    : NonNullable<typeof targetSession>["terms"][number]) | null;

  if (targetSession) {
    if (requestedTermId) {
      const match = targetSession.terms.find((t) => t.id === requestedTermId) ?? null;
      if (!match) {
        throw new ApiHttpError(
          404,
          ERROR_CODES.NOT_FOUND,
          "Selected academic term does not belong to the chosen academic session.",
        );
      }
      selectedTermRecord = match;
    } else if (targetSession.status === "ACTIVE") {
      selectedTermRecord = targetSession.terms.find((t) => t.status === "ACTIVE") ?? null;
    } else {
      selectedTermRecord =
        targetSession.terms.length > 0
          ? targetSession.terms[targetSession.terms.length - 1]
          : null;
    }
  }

  const activeTerm = selectedTermRecord
    ? {
        id: selectedTermRecord.id,
        name: selectedTermRecord.name,
        sequenceNumber: selectedTermRecord.sequenceNumber,
        academicSessionId: selectedTermRecord.academicSessionId,
        isPromotionTerm: selectedTermRecord.isPromotionTerm,
        status: selectedTermRecord.status,
      }
    : null;

  const ctaScopes = profile.classTeacherAssignments.map((c) => ({
    schoolClassId: c.schoolClassId,
    academicSessionId: c.academicSessionId,
  }));
  const taScopes = profile.teachingAssignments.map((t) => ({
    schoolClassId: t.classSubject.schoolClassId,
    academicSessionId: t.classSubject.academicSessionId,
  }));
  const allClassSessionPairs = [...ctaScopes, ...taScopes];
  const uniqueClassIds = Array.from(new Set(allClassSessionPairs.map((p) => p.schoolClassId)));
  const uniqueSessionIds = Array.from(new Set(allClassSessionPairs.map((p) => p.academicSessionId)));

  const placements =
    uniqueClassIds.length > 0 && uniqueSessionIds.length > 0
      ? await prisma.studentClassPlacement.findMany({
          where: {
            branchId: actor.branchId,
            schoolClassId: { in: uniqueClassIds },
            OR: [
              { effectiveTo: null },
              {
                studentEnrollment: {
                  status: "COMPLETED",
                  student: { status: "GRADUATED" },
                },
              },
            ],
            studentEnrollment: {
              academicSessionId: { in: uniqueSessionIds },
              status: { in: ["ACTIVE", "COMPLETED"] },
            },
          },
          include: {
            schoolClass: { select: { id: true, name: true } },
            classArm: { select: { id: true, name: true } },
            studentEnrollment: {
              select: {
                id: true,
                status: true,
                academicSessionId: true,
                enrollmentDate: true,
                academicSession: { select: { id: true, name: true } },
                promotionRecordsAsSource: {
                  orderBy: { performedAt: "desc" },
                  take: 1,
                  select: {
                    targetPlacement: {
                      select: {
                        schoolClassId: true,
                        schoolClass: { select: { name: true } },
                      },
                    },
                    targetEnrollment: {
                      select: {
                        academicSession: { select: { name: true } },
                      },
                    },
                  },
                },
                student: {
                  select: {
                    id: true,
                    admissionNumber: true,
                    firstName: true,
                    lastName: true,
                    middleName: true,
                    preferredName: true,
                    gender: true,
                    dateOfBirth: true,
                    admissionDate: true,
                    phoneNumber: true,
                    email: true,
                    status: true,
                    portalAccount: {
                      select: {
                        accountId: true,
                        deactivatedAt: true,
                        account: {
                          select: {
                            id: true,
                            username: true,
                            status: true,
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          orderBy: { studentEnrollment: { student: { lastName: "asc" } } },
        })
      : [];

  const ctaClassIds = new Set(profile.classTeacherAssignments.map((c) => c.schoolClassId));
  const taClassIds = new Set(profile.teachingAssignments.map((t) => t.classSubject.schoolClassId));
  const taClassSubjectIds = profile.teachingAssignments.map((t) => t.classSubjectId);

  const offeredClassSubjects =
    ctaScopes.length > 0
      ? await prisma.classSubject.findMany({
          where: {
            branchId: actor.branchId,
            status: "ACTIVE",
            OR: ctaScopes.map((s) => ({
              schoolClassId: s.schoolClassId,
              academicSessionId: s.academicSessionId,
            })),
          },
          include: {
            schoolClass: { select: { id: true, name: true } },
            subject: { select: { id: true, name: true, code: true } },
          },
          orderBy: { subject: { name: "asc" } },
        })
      : [];

  const allScopedClassSubjectIds = Array.from(
    new Set([...offeredClassSubjects.map((cs) => cs.id), ...taClassSubjectIds]),
  );

  const scopedSheets =
    allScopedClassSubjectIds.length > 0
      ? await prisma.resultSheet.findMany({
          where: {
            branchId: actor.branchId,
            classSubjectId: { in: allScopedClassSubjectIds },
            ...(targetSession
              ? { academicTerm: { academicSessionId: targetSession.id } }
              : {}),
          },
          include: {
            classSubject: {
              include: {
                schoolClass: { select: { id: true, name: true } },
                subject: { select: { id: true, name: true, code: true } },
              },
            },
            academicTerm: { select: { id: true, name: true, sequenceNumber: true } },
            studentSubjectResults: {
              select: {
                studentEnrollmentId: true,
                subjectTermStatus: true,
                totalScore: true,
                percentage: true,
                gradeLabel: true,
              },
            },
          },
          orderBy: { updatedAt: "desc" },
        })
      : [];

  const activeTermSheets = activeTerm
    ? scopedSheets.filter((sh) => sh.academicTermId === activeTerm.id)
    : [];

  const resultsByEnrollment = new Map<
    string,
    Array<{
      classSubjectId: string;
      subjectName: string;
      subjectCode: string;
      academicTermId: string;
      termName: string;
      termSequence: number;
      sheetStatus: string;
      rowStatus: string;
      totalScore: number | null;
      percentage: number | null;
      gradeLabel: string | null;
    }>
  >();

  for (const sh of scopedSheets) {
    const isCtaClass = ctaClassIds.has(sh.classSubject.schoolClassId);
    const isTaSubject = taClassSubjectIds.includes(sh.classSubjectId);
    if (!isCtaClass && !isTaSubject) continue;
    for (const ssr of sh.studentSubjectResults) {
      const list = resultsByEnrollment.get(ssr.studentEnrollmentId) ?? [];
      list.push({
        classSubjectId: sh.classSubjectId,
        subjectName: sh.classSubject.subject.name,
        subjectCode: sh.classSubject.subject.code,
        academicTermId: sh.academicTerm.id,
        termName: sh.academicTerm.name,
        termSequence: sh.academicTerm.sequenceNumber,
        sheetStatus: sh.status,
        rowStatus: ssr.subjectTermStatus,
        totalScore: ssr.totalScore !== null ? Number(ssr.totalScore) : null,
        percentage: ssr.percentage !== null ? Number(ssr.percentage) : null,
        gradeLabel: ssr.gradeLabel,
      });
      resultsByEnrollment.set(ssr.studentEnrollmentId, list);
    }
  }

  const scopedStudentMap = new Map<
    string,
    {
      studentId: string;
      enrollmentId: string;
      admissionNumber: string;
      firstName: string;
      lastName: string;
      middleName: string | null;
      preferredName: string | null;
      fullName: string;
      gender: string | null;
      dateOfBirth: string | null;
      admissionDate: string | null;
      enrollmentDate: string;
      phoneNumber: string | null;
      email: string | null;
      status: string;
      enrollmentStatus: string;
      promotionSummary: {
        action: "PROMOTED" | "REPEATED" | "GRADUATED";
        targetClassName: string | null;
        targetSessionName: string | null;
      } | null;
      portalAccount: { accountId: string; username: string; status: string } | null;
      schoolClassId: string;
      className: string;
      armName: string | null;
      academicSessionId: string;
      sessionName: string;
      scopeRole: "CLASS_TEACHER" | "SUBJECT_TEACHER" | "BOTH";
      authorizedResults: Array<{
        classSubjectId: string;
        subjectName: string;
        subjectCode: string;
        academicTermId: string;
        termName: string;
        termSequence: number;
        sheetStatus: string;
        rowStatus: string;
        totalScore: number | null;
        percentage: number | null;
        gradeLabel: string | null;
      }>;
    }
  >();

  for (const pl of placements) {
    const isCt = ctaScopes.some(
      (s) =>
        s.schoolClassId === pl.schoolClassId &&
        s.academicSessionId === pl.studentEnrollment.academicSessionId,
    );
    const isSt = taScopes.some(
      (s) =>
        s.schoolClassId === pl.schoolClassId &&
        s.academicSessionId === pl.studentEnrollment.academicSessionId,
    );
    if (!isCt && !isSt) continue;

    const stu = pl.studentEnrollment.student;
    const existing = scopedStudentMap.get(stu.id);
    const role: "CLASS_TEACHER" | "SUBJECT_TEACHER" | "BOTH" =
      isCt && isSt ? "BOTH" : isCt ? "CLASS_TEACHER" : "SUBJECT_TEACHER";
    const latestPromo = pl.studentEnrollment.promotionRecordsAsSource[0] ?? null;
    const promotionSummary: {
      action: "PROMOTED" | "REPEATED" | "GRADUATED";
      targetClassName: string | null;
      targetSessionName: string | null;
    } | null = latestPromo
      ? {
          action:
            latestPromo.targetPlacement.schoolClassId === pl.schoolClass.id
              ? "REPEATED"
              : "PROMOTED",
          targetClassName: latestPromo.targetPlacement.schoolClass.name,
          targetSessionName: latestPromo.targetEnrollment.academicSession.name,
        }
      : pl.studentEnrollment.status === "COMPLETED" && stu.status === "GRADUATED"
        ? {
            action: "GRADUATED",
            targetClassName: null,
            targetSessionName: null,
          }
        : null;
    if (!existing) {
      scopedStudentMap.set(stu.id, {
        studentId: stu.id,
        enrollmentId: pl.studentEnrollment.id,
        admissionNumber: stu.admissionNumber,
        firstName: stu.firstName,
        lastName: stu.lastName,
        middleName: stu.middleName,
        preferredName: stu.preferredName,
        fullName: [stu.firstName, stu.middleName, stu.lastName].filter(Boolean).join(" "),
        gender: stu.gender,
        dateOfBirth: stu.dateOfBirth ? stu.dateOfBirth.toISOString().slice(0, 10) : null,
        admissionDate: stu.admissionDate ? stu.admissionDate.toISOString().slice(0, 10) : null,
        enrollmentDate: pl.studentEnrollment.enrollmentDate.toISOString().slice(0, 10),
        phoneNumber: stu.phoneNumber,
        email: stu.email,
        status: stu.status,
        enrollmentStatus: pl.studentEnrollment.status,
        promotionSummary,
        portalAccount:
          stu.portalAccount && !stu.portalAccount.deactivatedAt
            ? {
                accountId: stu.portalAccount.accountId,
                username: stu.portalAccount.account.username,
                status: stu.portalAccount.account.status,
              }
            : null,
        schoolClassId: pl.schoolClass.id,
        className: pl.schoolClass.name,
        armName: pl.classArm?.name ?? null,
        academicSessionId: pl.studentEnrollment.academicSession.id,
        sessionName: pl.studentEnrollment.academicSession.name,
        scopeRole: role,
        authorizedResults: resultsByEnrollment.get(pl.studentEnrollment.id) ?? [],
      });
    } else if (existing.scopeRole !== role) {
      existing.scopeRole = "BOTH";
    }
  }

  const classMetrics = profile.classTeacherAssignments.map((cta) => {
    const classStudents = placements.filter(
      (p) =>
        p.schoolClassId === cta.schoolClassId &&
        p.studentEnrollment.academicSessionId === cta.academicSessionId,
    );
    const classSubjects = offeredClassSubjects.filter(
      (cs) =>
        cs.schoolClassId === cta.schoolClassId && cs.academicSessionId === cta.academicSessionId,
    );
    const classSheets = activeTermSheets.filter((sh) =>
      classSubjects.some((cs) => cs.id === sh.classSubjectId),
    );
    const publishedCount = classSheets.filter((sh) => sh.status === "PUBLISHED").length;
    const pendingBranchCount = classSheets.filter(
      (sh) => sh.status === "UNDER_BRANCH_REVIEW",
    ).length;

    return {
      assignmentId: cta.id,
      schoolClassId: cta.schoolClassId,
      academicSessionId: cta.academicSessionId,
      studentCount: classStudents.length,
      subjectCount: classSubjects.length,
      publishedSubjectCount: publishedCount,
      pendingBranchCount,
      subjects: classSubjects.map((cs) => {
        const sh = classSheets.find((s) => s.classSubjectId === cs.id);
        const scoredCount = sh
          ? sh.studentSubjectResults.filter((r) => r.subjectTermStatus === "SCORED").length
          : 0;
        return {
          classSubjectId: cs.id,
          subjectId: cs.subject.id,
          subjectName: cs.subject.name,
          subjectCode: cs.subject.code,
          sheetId: sh?.id ?? null,
          sheetStatus: sh?.status ?? "NOT_STARTED",
          currentVersion: sh?.currentVersion ?? 0,
          scoredCount,
          totalRows: sh?.studentSubjectResults.length ?? classStudents.length,
        };
      }),
    };
  });

  const subjectMetrics = profile.teachingAssignments.map((ta) => {
    const subjectStudents = placements.filter(
      (p) =>
        p.schoolClassId === ta.classSubject.schoolClassId &&
        p.studentEnrollment.academicSessionId === ta.classSubject.academicSessionId,
    );
    const sh = activeTermSheets.find((s) => s.classSubjectId === ta.classSubjectId);
    const scoredCount = sh
      ? sh.studentSubjectResults.filter((r) => r.subjectTermStatus === "SCORED").length
      : 0;
    const totalRows = sh ? sh.studentSubjectResults.length : subjectStudents.length;

    return {
      assignmentId: ta.id,
      classSubjectId: ta.classSubjectId,
      studentCount: subjectStudents.length,
      sheetId: sh?.id ?? null,
      sheetStatus: sh?.status ?? "NOT_STARTED",
      currentVersion: sh?.currentVersion ?? 0,
      academicTermName: sh?.academicTerm.name ?? activeTerm?.name ?? null,
      scoredCount,
      totalRows,
    };
  });

  const scopedSheetIds = scopedSheets.map((s) => s.id);
  const recentAuditLogs =
    scopedSheetIds.length > 0
      ? await prisma.resultAuditLog.findMany({
          where: { branchId: actor.branchId, resultSheetId: { in: scopedSheetIds } },
          include: {
            actor: { select: { fullName: true } },
            resultSheet: {
              include: {
                classSubject: {
                  include: {
                    schoolClass: { select: { name: true } },
                    subject: { select: { name: true, code: true } },
                  },
                },
                academicTerm: { select: { name: true } },
              },
            },
          },
          orderBy: { createdAt: "desc" },
          take: 15,
        })
      : [];

  const recentActivities = recentAuditLogs.map((log) => ({
    id: log.id,
    action: log.action,
    actorName: log.actor.fullName,
    className: log.resultSheet.classSubject.schoolClass.name,
    subjectName: log.resultSheet.classSubject.subject.name,
    termName: log.resultSheet.academicTerm.name,
    sheetId: log.resultSheetId,
    sheetStatus: log.resultSheet.status,
    createdAt: log.createdAt,
  }));

  const draftOrReturnedSubjectsCount = subjectMetrics.filter(
    (m) =>
      m.sheetStatus === "NOT_STARTED" ||
      m.sheetStatus === "DRAFT" ||
      m.sheetStatus === "RETURNED_FOR_CORRECTION" ||
      m.sheetStatus === "REOPENED",
  ).length;

  const pendingRequestedSubjectIds = new Set(
    profile.teachingAssignmentRequests
      .filter((r) => r.status === "PENDING" && !r.classArmId)
      .map((r) => r.classSubjectId),
  );

  const sessionClassSubjects =
    targetSession && !isHistoricalSession
      ? await prisma.classSubject.findMany({
          where: {
            branchId: actor.branchId,
            academicSessionId: targetSession.id,
            status: "ACTIVE",
          },
          include: {
            schoolClass: { select: { id: true, name: true, code: true } },
            subject: { select: { id: true, name: true, code: true } },
            teachingAssignments: {
              where: { status: "ACTIVE" },
              select: { id: true },
            },
          },
          orderBy: [{ schoolClass: { name: "asc" } }, { subject: { name: "asc" } }],
        })
      : [];

  const requestableClassSubjects = sessionClassSubjects
    .filter(
      (cs) =>
        cs.teachingAssignments.length === 0 && !pendingRequestedSubjectIds.has(cs.id),
    )
    .map((cs) => ({
      id: cs.id,
      schoolClass: cs.schoolClass,
      subject: cs.subject,
    }));

  return {
    profile,
    incomingRequests,
    requestableClassSubjects,
    branchSettings: branchSettings ?? {
      resultEntryMode: "CLASS_TEACHER",
      approvalMode: "REQUIRES_APPROVAL",
      resultUploadOpen: true,
      showSubjectPosition: false,
      showClassPosition: false,
    },
    activeSession,
    activeTerm,
    availableSessions,
    branchActiveSessionId: branchActiveSession?.id ?? null,
    isHistoricalSession,
    pendingCarryOverSessions,
    gradingBands: resolvedGrading.bands,
    classMetrics,
    subjectMetrics,
    scopedStudents: Array.from(scopedStudentMap.values()),
    recentActivities,
    summary: {
      classesManaged: profile.classTeacherAssignments.length,
      subjectAssignments: profile.teachingAssignments.length,
      accessibleStudents: scopedStudentMap.size,
      pendingTasks: activeTerm
        ? draftOrReturnedSubjectsCount + incomingRequests.length
        : incomingRequests.length,
    },
  };
}

export async function assignClassTeacher(
  actor: AuthAccountDto,
  input: AssignClassTeacherDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();
  const targetArmId = input.classArmId ?? null;

  const [teacher, schoolClass, academicSession] = await Promise.all([
    prisma.teacherProfile.findFirst({
      where: { id: input.teacherProfileId, branchId },
      include: { account: { select: { fullName: true } } },
    }),
    prisma.schoolClass.findFirst({
      where: { id: input.schoolClassId, branchId },
      select: { id: true, name: true },
    }),
    prisma.academicSession.findFirst({
      where: { id: input.academicSessionId, branchId },
      select: { id: true, name: true },
    }),
  ]);

  if (!teacher) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "Selected teacher does not belong to this branch.",
    );
  }
  if (!schoolClass) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "Selected class does not belong to this branch.",
    );
  }
  if (!academicSession) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "Selected academic session does not belong to this branch.",
    );
  }

  let targetArmName: string | null = null;
  if (targetArmId) {
    const arm = await prisma.classArm.findFirst({
      where: { id: targetArmId, branchId, schoolClassId: schoolClass.id },
      select: { id: true, name: true },
    });
    if (!arm) {
      throw new ApiHttpError(
        422,
        ERROR_CODES.CONSTRAINT_VIOLATION,
        `Selected class arm does not belong to ${schoolClass.name} in this branch.`,
      );
    }
    targetArmName = arm.name;
  }

  const overlapping = await prisma.classTeacherAssignment.findFirst({
    where: {
      branchId,
      academicSessionId: input.academicSessionId,
      schoolClassId: input.schoolClassId,
      status: "ACTIVE",
      ...(targetArmId
        ? { OR: [{ classArmId: null }, { classArmId: targetArmId }] }
        : {}),
    },
    include: {
      teacherProfile: {
        include: { account: { select: { fullName: true } } },
      },
      classArm: { select: { name: true } },
    },
  });

  if (overlapping) {
    const classLabel = targetArmName ? `${schoolClass.name} (${targetArmName})` : schoolClass.name;
    const existingScopeLabel = overlapping.classArm
      ? `${schoolClass.name} (${overlapping.classArm.name})`
      : schoolClass.name;
    const existingHolder = overlapping.teacherProfile.account.fullName;

    if (overlapping.teacherProfileId === input.teacherProfileId) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        `${teacher.account.fullName} is already assigned as Class Teacher for ${existingScopeLabel} in ${academicSession.name}.`,
      );
    }

    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      `${existingScopeLabel} already has an active Class Teacher (${existingHolder}) for ${academicSession.name}. End that assignment before assigning ${classLabel} to another teacher.`,
    );
  }

  const existingForTeacher = await prisma.classTeacherAssignment.findFirst({
    where: {
      branchId,
      teacherProfileId: input.teacherProfileId,
      academicSessionId: input.academicSessionId,
      status: "ACTIVE",
    },
    include: {
      schoolClass: { select: { name: true } },
    },
  });
  if (existingForTeacher) {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      `${teacher.account.fullName} is already assigned as Class Teacher for ${existingForTeacher.schoolClass.name} in ${academicSession.name}. A teacher can only manage one class per session.`,
    );
  }

  const created = await prisma.classTeacherAssignment.create({
    data: {
      branchId,
      teacherProfileId: input.teacherProfileId,
      schoolClassId: input.schoolClassId,
      classArmId: targetArmId,
      academicSessionId: input.academicSessionId,
      assignedByAccountId: actor.id,
      effectiveFrom: parseIsoDateUtc(input.effectiveFrom),
      status: "ACTIVE",
    },
    include: {
      schoolClass: { select: { id: true, name: true } },
      classArm: { select: { id: true, name: true } },
      academicSession: { select: { id: true, name: true } },
    },
  });

  await recordBranchAudit(actor, branchId, {
    actionType: "CLASS_TEACHER_ASSIGNED",
    targetType: "CLASS_TEACHER_ASSIGNMENT",
    targetId: created.id,
    summary: `Assigned ${teacher.account.fullName} as Class Teacher for ${created.schoolClass.name} (${created.academicSession.name})`,
  });

  return created;
}

export async function endClassTeacherAssignment(
  actor: AuthAccountDto,
  assignmentId: string,
  effectiveToStr: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();
  const existing = await prisma.classTeacherAssignment.findFirst({
    where: { id: assignmentId, branchId },
    include: { academicSession: { select: { name: true, status: true } } },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Class teacher assignment not found");
  }
  if (existing.academicSession.status === "COMPLETED") {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      `Cannot end a historical Class Teacher assignment from completed session ${existing.academicSession.name}.`,
    );
  }

  return prisma.classTeacherAssignment.update({
    where: { id: existing.id },
    data: {
      effectiveTo: parseIsoDateUtc(effectiveToStr),
      status: "ENDED",
    },
  });
}

export async function assignSubjectTeacher(
  actor: AuthAccountDto,
  input: AssignSubjectTeacherDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();
  const targetArmId = input.classArmId ?? null;

  const [teacher, classSubject] = await Promise.all([
    prisma.teacherProfile.findFirst({
      where: { id: input.teacherProfileId, branchId },
      include: { account: { select: { fullName: true } } },
    }),
    prisma.classSubject.findFirst({
      where: { id: input.classSubjectId, branchId },
      include: {
        schoolClass: { select: { id: true, name: true } },
        subject: { select: { id: true, name: true, code: true } },
        academicSession: { select: { id: true, name: true } },
      },
    }),
  ]);

  if (!teacher) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "Selected teacher does not belong to this branch.",
    );
  }
  if (!classSubject) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "Selected class subject offering does not belong to this branch.",
    );
  }

  let targetArmName: string | null = null;
  if (targetArmId) {
    const arm = await prisma.classArm.findFirst({
      where: { id: targetArmId, branchId, schoolClassId: classSubject.schoolClass.id },
      select: { id: true, name: true },
    });
    if (!arm) {
      throw new ApiHttpError(
        422,
        ERROR_CODES.CONSTRAINT_VIOLATION,
        `Selected class arm does not belong to ${classSubject.schoolClass.name} in this branch.`,
      );
    }
    targetArmName = arm.name;
  }

  const overlapping = await prisma.teachingAssignment.findFirst({
    where: {
      branchId,
      classSubjectId: input.classSubjectId,
      status: "ACTIVE",
      ...(targetArmId
        ? { OR: [{ classArmId: null }, { classArmId: targetArmId }] }
        : {}),
    },
    include: {
      teacherProfile: {
        include: { account: { select: { fullName: true } } },
      },
      classArm: { select: { name: true } },
    },
  });

  if (overlapping) {
    const subjectLabel = `${classSubject.subject.name} (${classSubject.subject.code})`;
    const classLabel = targetArmName
      ? `${classSubject.schoolClass.name} (${targetArmName})`
      : classSubject.schoolClass.name;
    const existingScopeLabel = overlapping.classArm
      ? `${classSubject.schoolClass.name} (${overlapping.classArm.name})`
      : classSubject.schoolClass.name;
    const existingHolder = overlapping.teacherProfile.account.fullName;

    if (overlapping.teacherProfileId === input.teacherProfileId) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        `${teacher.account.fullName} is already assigned to teach ${subjectLabel} in ${existingScopeLabel}.`,
      );
    }

    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      `${subjectLabel} in ${existingScopeLabel} (${classSubject.academicSession.name}) is already assigned to ${existingHolder}. End that teaching assignment before assigning ${classLabel} to another teacher.`,
    );
  }

  const created = await prisma.teachingAssignment.create({
    data: {
      branchId,
      teacherProfileId: input.teacherProfileId,
      classSubjectId: input.classSubjectId,
      classArmId: targetArmId,
      assignedByAccountId: actor.id,
      assignmentSource: "DIRECT",
      effectiveFrom: parseIsoDateUtc(input.effectiveFrom),
      status: "ACTIVE",
    },
    include: {
      classSubject: {
        include: {
          schoolClass: { select: { id: true, name: true } },
          subject: { select: { id: true, name: true, code: true } },
        },
      },
      classArm: { select: { id: true, name: true } },
    },
  });

  await recordBranchAudit(actor, branchId, {
    actionType: "SUBJECT_TEACHER_ASSIGNED",
    targetType: "TEACHING_ASSIGNMENT",
    targetId: created.id,
    summary: `Assigned ${teacher.account.fullName} to ${created.classSubject.schoolClass.name} ${created.classSubject.subject.name}`,
  });

  return created;
}

export async function endTeachingAssignment(
  actor: AuthAccountDto,
  assignmentId: string,
  effectiveToStr: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();
  const existing = await prisma.teachingAssignment.findFirst({
    where: { id: assignmentId, branchId },
    include: {
      classSubject: {
        include: { academicSession: { select: { name: true, status: true } } },
      },
    },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Teaching assignment not found");
  }
  if (existing.classSubject.academicSession.status === "COMPLETED") {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      `Cannot end a historical subject assignment from completed session ${existing.classSubject.academicSession.name}.`,
    );
  }

  return prisma.teachingAssignment.update({
    where: { id: existing.id },
    data: {
      effectiveTo: parseIsoDateUtc(effectiveToStr),
      status: "ENDED",
    },
  });
}

export async function submitTeachingRequest(
  actor: AuthAccountDto,
  input: CreateTeachingRequestDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  const profile = await prisma.teacherProfile.findFirst({
    where: { branchId, accountId: actor.id },
    select: { id: true },
  });
  if (!profile) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only teachers with a branch teacher profile can submit teaching requests",
    );
  }

  const classSubject = await prisma.classSubject.findFirst({
    where: { id: input.classSubjectId, branchId },
    include: {
      academicSession: { select: { id: true, name: true, status: true } },
      schoolClass: { select: { id: true, name: true } },
      subject: { select: { id: true, name: true } },
    },
  });
  if (!classSubject) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Class subject not found");
  }
  if (classSubject.academicSession.status === "COMPLETED") {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      `Cannot submit a teaching request for completed session ${classSubject.academicSession.name}.`,
    );
  }

  const conflictingAssignment = await prisma.teachingAssignment.findFirst({
    where: {
      branchId,
      classSubjectId: input.classSubjectId,
      status: "ACTIVE",
      ...(input.classArmId
        ? { OR: [{ classArmId: null }, { classArmId: input.classArmId }] }
        : {}),
    },
    select: { id: true },
  });
  if (conflictingAssignment) {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      `${classSubject.schoolClass.name} ${classSubject.subject.name} is already assigned to a Subject Teacher.`,
    );
  }

  const existingPending = await prisma.teachingAssignmentRequest.findFirst({
    where: {
      branchId,
      teacherProfileId: profile.id,
      classSubjectId: input.classSubjectId,
      classArmId: input.classArmId ?? null,
      status: "PENDING",
    },
    select: { id: true },
  });
  if (existingPending) {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      `You already have a pending teaching request for ${classSubject.schoolClass.name} ${classSubject.subject.name}.`,
    );
  }

  return prisma.teachingAssignmentRequest.create({
    data: {
      branchId,
      teacherProfileId: profile.id,
      classSubjectId: input.classSubjectId,
      classArmId: input.classArmId ?? null,
      requestMessage: input.requestMessage ?? null,
      status: "PENDING",
    },
  });
}

export async function reviewTeachingRequest(
  actor: AuthAccountDto,
  requestId: string,
  input: ReviewTeachingRequestDto,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const created = await prisma.$transaction(async (tx) => {
    const reqRecord = await tx.teachingAssignmentRequest.findFirst({
      where: { id: requestId, branchId },
      include: {
        classSubject: {
          include: {
            academicSession: { select: { id: true, startDate: true, endDate: true } },
          },
        },
      },
    });
    if (!reqRecord) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Teaching request not found");
    }
    if (reqRecord.status !== "PENDING") {
      throw new ApiHttpError(409, ERROR_CODES.CONFLICT, "Teaching request has already been reviewed");
    }

    let assignment = null;
    if (input.decision === "APPROVED") {
      const conflictingAssignment = await tx.teachingAssignment.findFirst({
        where: {
          branchId,
          classSubjectId: reqRecord.classSubjectId,
          status: "ACTIVE",
          ...(reqRecord.classArmId
            ? { OR: [{ classArmId: null }, { classArmId: reqRecord.classArmId }] }
            : {}),
        },
        select: { id: true },
      });
      if (conflictingAssignment) {
        throw new ApiHttpError(
          409,
          ERROR_CODES.CONFLICT,
          "This subject has already been assigned to another teacher.",
        );
      }

      const effectiveFrom = input.effectiveFrom
        ? parseIsoDateUtc(input.effectiveFrom)
        : reqRecord.classSubject.academicSession.startDate;

      assignment = await tx.teachingAssignment.create({
        data: {
          branchId,
          teacherProfileId: reqRecord.teacherProfileId,
          classSubjectId: reqRecord.classSubjectId,
          classArmId: reqRecord.classArmId,
          assignedByAccountId: actor.id,
          assignmentSource: "APPROVED_REQUEST",
          effectiveFrom,
          status: "ACTIVE",
        },
      });
    }

    const updated = await tx.teachingAssignmentRequest.update({
      where: { id: reqRecord.id },
      data: {
        status: input.decision,
        reviewedByAccountId: actor.id,
        reviewedAt: new Date(),
        reviewNote: input.reviewNote ?? null,
      },
    });

    return { request: updated, assignment };
  });

  return created;
}
