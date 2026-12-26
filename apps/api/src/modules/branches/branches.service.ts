import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  type AssignBranchHeadDto,
  type AuthAccountDto,
  type CreateBranchDto,
  type UpdateBranchDto,
  type UpdateBranchSettingsDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { hashPassword } from "../../security/password.js";
import {
  assertBranchAccess,
  resolveCreateOrganizationId,
} from "../../security/tenant-guard.js";
import {
  allocateUniqueUsername,
  assertUniqueAccountEmail,
} from "../../security/username.js";
import {
  assignPermissionsToRole,
  BRANCH_HEAD_DEFAULT_PERMISSIONS,
  CLASS_TEACHER_DEFAULT_PERMISSIONS,
  STUDENT_PORTAL_DEFAULT_PERMISSIONS,
  SUBJECT_TEACHER_DEFAULT_PERMISSIONS,
} from "../access-control/role-defaults.js";
import { recordPlatformAudit } from "../platform/audit.service.js";

export async function listScopedBranches(
  actor: AuthAccountDto,
  filters: { organizationId?: string },
) {
  const prisma = getPrismaClient();

  if (actor.scopeType === "PLATFORM") {
    return prisma.branch.findMany({
      where: filters.organizationId ? { organizationId: filters.organizationId } : undefined,
      include: { branchSettings: true },
      orderBy: [{ organizationId: "asc" }, { createdAt: "asc" }],
    });
  }

  if (actor.scopeType === "ORGANIZATION" && actor.organizationId) {
    if (filters.organizationId && filters.organizationId !== actor.organizationId) {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Cannot list branches outside your organization",
      );
    }
    return prisma.branch.findMany({
      where: { organizationId: actor.organizationId },
      include: { branchSettings: true },
      orderBy: { createdAt: "asc" },
    });
  }

  if (actor.scopeType === "BRANCH" && actor.branchId) {
    return prisma.branch.findMany({
      where: { id: actor.branchId },
      include: { branchSettings: true },
    });
  }

  throw new ApiHttpError(403, ERROR_CODES.FORBIDDEN, "Unsupported account scope");
}

export async function getScopedBranchById(actor: AuthAccountDto, branchId: string) {
  const prisma = getPrismaClient();
  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
    include: {
      branchSettings: true,
      studentPortalSettings: true,
      organization: { select: { id: true, name: true, slug: true, status: true } },
    },
  });

  if (!branch) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Branch not found");
  }

  assertBranchAccess(actor, branch.id, branch.organizationId);
  return branch;
}

export async function createBranchAtomic(actor: AuthAccountDto, input: CreateBranchDto) {
  const organizationId = resolveCreateOrganizationId(actor, input.organizationId);
  const prisma = getPrismaClient();

  const result = await prisma.$transaction(async (tx) => {
    const org = await tx.schoolOrganization.findUnique({
      where: { id: organizationId },
      select: { id: true, status: true },
    });
    if (!org) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Parent organization not found");
    }
    if (org.status === "ARCHIVED" || org.status === "SUSPENDED") {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        `Cannot create branch under ${org.status.toLowerCase()} organization`,
      );
    }

    const branch = await tx.branch.create({
      data: {
        organizationId,
        name: input.name,
        code: input.code,
        slug: input.slug,
        address: input.address ?? null,
        phoneNumber: input.phoneNumber ?? null,
        status: "ACTIVE",
      },
    });

    const settings = await tx.branchSettings.create({
      data: {
        branchId: branch.id,
        resultEntryMode: input.resultEntryMode,
        approvalMode: input.approvalMode,
        absentScorePolicy: "REQUIRE_RESOLUTION",
        excusedScorePolicy: "REQUIRE_RESOLUTION",
        cumulativeVisibilityMode: input.cumulativeVisibilityMode,
        annualResultMode: input.annualResultMode,
        allowSingleTermCumulative: false,
        admissionNumberPrefix: input.admissionNumberPrefix ?? null,
      },
    });

    const portalSettings = await tx.studentPortalSettings.create({
      data: {
        branchId: branch.id,
        portalEnabled: true,
        showPublishedResults: true,
        showPublishedReportCards: true,
        showHistoricalRecords: true,
        updatedByAccountId: actor.id,
      },
    });

    const systemRoles = [
      ["Branch Head", BRANCH_HEAD_DEFAULT_PERMISSIONS],
      ["Class Teacher", CLASS_TEACHER_DEFAULT_PERMISSIONS],
      ["Subject Teacher", SUBJECT_TEACHER_DEFAULT_PERMISSIONS],
      ["Student Portal", STUDENT_PORTAL_DEFAULT_PERMISSIONS],
    ] as const;

    const createdRoles: Array<{ id: string; name: string }> = [];
    for (const [roleName, permKeys] of systemRoles) {
      const role = await tx.role.create({
        data: {
          name: roleName,
          scopeType: "BRANCH",
          branchId: branch.id,
          isSystemRole: true,
        },
        select: { id: true, name: true },
      });
      await assignPermissionsToRole(tx, role.id, permKeys);
      createdRoles.push(role);
    }

    let createdHead: { id: string; username: string; fullName: string } | null = null;
    const branchHeadRole = createdRoles.find((r) => r.name === "Branch Head");
    if (input.initialHead && branchHeadRole) {
      const username = await allocateUniqueUsername(
        tx,
        input.initialHead.fullName,
        input.initialHead.username,
      );
      const email = await assertUniqueAccountEmail(tx, input.initialHead.email);
      const passwordHash = await hashPassword(input.initialHead.password);
      createdHead = await tx.userAccount.create({
        data: {
          username,
          fullName: input.initialHead.fullName,
          email,
          passwordHash,
          scopeType: "BRANCH",
          branchId: branch.id,
          status: "ACTIVE",
        },
        select: { id: true, username: true, fullName: true },
      });
      await tx.accountRole.create({
        data: {
          accountId: createdHead.id,
          roleId: branchHeadRole.id,
        },
      });
      await tx.branchSettings.update({
        where: { branchId: branch.id },
        data: { principalSignatoryAccountId: createdHead.id },
      });
    }

    return {
      branch,
      branchSettings: settings,
      studentPortalSettings: portalSettings,
      systemRoles: createdRoles,
      initialHead: createdHead,
    };
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId,
    branchId: result.branch.id,
    actionType: "BRANCH_CREATED",
    severity: "INFO",
    targetType: "BRANCH",
    targetId: result.branch.id,
    summary: `Created campus branch "${result.branch.name}" (${result.branch.code})`,
  });

  return result;
}

export async function updateScopedBranch(
  actor: AuthAccountDto,
  branchId: string,
  input: UpdateBranchDto,
) {
  const existing = await getScopedBranchById(actor, branchId);
  const prisma = getPrismaClient();
  const shouldRevoke = input.status === "SUSPENDED" || input.status === "ARCHIVED";

  const updated = await prisma.$transaction(async (tx) => {
    if (shouldRevoke) {
      await tx.authSession.updateMany({
        where: {
          revokedAt: null,
          account: { branchId: existing.id },
        },
        data: { revokedAt: new Date() },
      });
    }

    return tx.branch.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.code !== undefined ? { code: input.code } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.phoneNumber !== undefined ? { phoneNumber: input.phoneNumber } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
    });
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: existing.organizationId,
    branchId: existing.id,
    actionType:
      input.status && input.status !== existing.status
        ? "BRANCH_STATUS_CHANGED"
        : "BRANCH_UPDATED",
    severity:
      input.status === "SUSPENDED" || input.status === "ARCHIVED" ? "WARNING" : "INFO",
    targetType: "BRANCH",
    targetId: existing.id,
    summary:
      input.status && input.status !== existing.status
        ? `Changed branch "${existing.name}" status from ${existing.status} to ${input.status}`
        : `Updated branch "${updated.name}" profile details`,
  });

  return updated;
}

export async function getScopedBranchSettings(actor: AuthAccountDto, branchId: string) {
  const branch = await getScopedBranchById(actor, branchId);
  if (!branch.branchSettings) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Branch settings not initialized");
  }
  const prisma = getPrismaClient();
  const branchAdmins = await prisma.userAccount.findMany({
    where: {
      branchId: branch.id,
      scopeType: "BRANCH",
      status: "ACTIVE",
      studentPortalAccount: null,
      teacherProfile: null,
    },
    select: {
      id: true,
      username: true,
      fullName: true,
      signatureUrl: true,
    },
    orderBy: { fullName: "asc" },
  });
  return {
    ...branch.branchSettings,
    eligibleSignatories: branchAdmins,
  };
}

export async function updateScopedBranchSettings(
  actor: AuthAccountDto,
  branchId: string,
  input: UpdateBranchSettingsDto,
) {
  const branch = await getScopedBranchById(actor, branchId);
  const prisma = getPrismaClient();

  if (input.principalSignatoryAccountId) {
    const candidate = await prisma.userAccount.findFirst({
      where: {
        id: input.principalSignatoryAccountId,
        branchId: branch.id,
        scopeType: "BRANCH",
        status: "ACTIVE",
        studentPortalAccount: null,
        teacherProfile: null,
      },
      select: { id: true },
    });
    if (!candidate) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        "Selected branch signatory must be an active branch administrator in this branch",
      );
    }
  }

  const updated = await prisma.branchSettings.update({
    where: { branchId: branch.id },
    data: {
      ...(input.resultEntryMode !== undefined ? { resultEntryMode: input.resultEntryMode } : {}),
      ...(input.approvalMode !== undefined ? { approvalMode: input.approvalMode } : {}),
      ...(input.absentScorePolicy !== undefined
        ? { absentScorePolicy: input.absentScorePolicy }
        : {}),
      ...(input.excusedScorePolicy !== undefined
        ? { excusedScorePolicy: input.excusedScorePolicy }
        : {}),
      ...(input.cumulativeVisibilityMode !== undefined
        ? { cumulativeVisibilityMode: input.cumulativeVisibilityMode }
        : {}),
      ...(input.annualResultMode !== undefined ? { annualResultMode: input.annualResultMode } : {}),
      ...(input.allowSingleTermCumulative !== undefined
        ? { allowSingleTermCumulative: input.allowSingleTermCumulative }
        : {}),
      ...(input.resultUploadOpen !== undefined ? { resultUploadOpen: input.resultUploadOpen } : {}),
      ...(input.showSubjectPosition !== undefined
        ? { showSubjectPosition: input.showSubjectPosition }
        : {}),
      ...(input.showClassPosition !== undefined
        ? { showClassPosition: input.showClassPosition }
        : {}),
      ...(input.admissionNumberPrefix !== undefined
        ? { admissionNumberPrefix: input.admissionNumberPrefix }
        : {}),
      ...(input.principalSignatoryAccountId !== undefined
        ? { principalSignatoryAccountId: input.principalSignatoryAccountId }
        : {}),
    },
  });

  if (input.resultEntryMode !== undefined || input.approvalMode !== undefined) {
    await prisma.resultSheet.updateMany({
      where: {
        branchId: branch.id,
        academicTerm: { status: "ACTIVE" },
      },
      data: {
        ...(input.resultEntryMode !== undefined
          ? { resultEntryModeSnapshot: input.resultEntryMode }
          : {}),
        ...(input.approvalMode !== undefined
          ? { approvalModeSnapshot: input.approvalMode }
          : {}),
      },
    });
  }

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: branch.organizationId,
    branchId: branch.id,
    actionType: "BRANCH_SETTINGS_UPDATED",
    severity: "INFO",
    targetType: "BRANCH_SETTINGS",
    targetId: branch.id,
    summary: `Updated branch result policy (${updated.resultEntryMode} · ${updated.approvalMode} · Upload Window: ${updated.resultUploadOpen ? "OPEN" : "CLOSED"}) for ${branch.name}`,
  });

  return updated;
}

function mapBranchActivityCategory(actionType: string): string {
  if (actionType.startsWith("STUDENT_")) return "Students";
  if (actionType.startsWith("TEACHER_") || actionType.includes("TEACHING")) return "Teachers";
  if (actionType.startsWith("RESULT_") || actionType.startsWith("REPORT_")) return "Results";
  if (actionType.startsWith("ACADEMIC_") || actionType.startsWith("CLASS_") || actionType.startsWith("SUBJECT_")) {
    return "Academics";
  }
  return "Branch";
}

export async function getScopedBranchOverview(
  actor: AuthAccountDto,
  branchId: string,
  filters: { academicSessionId?: string; academicTermId?: string } = {},
) {
  const branch = await getScopedBranchById(actor, branchId);
  const prisma = getPrismaClient();

  const [studentCount, teacherCount, classCount, sessions, recentLogs] = await Promise.all([
    prisma.student.count({ where: { branchId: branch.id, status: "ACTIVE" } }),
    prisma.teacherProfile.count({ where: { branchId: branch.id, employmentStatus: "ACTIVE" } }),
    prisma.schoolClass.count({ where: { branchId: branch.id, status: "ACTIVE" } }),
    prisma.academicSession.findMany({
      where: { branchId: branch.id },
      orderBy: [{ status: "asc" }, { startDate: "desc" }],
      include: {
        terms: {
          orderBy: { sequenceNumber: "asc" },
          select: { id: true, name: true, sequenceNumber: true, status: true },
        },
      },
    }),
    prisma.platformAuditLog.findMany({
      where: { branchId: branch.id },
      orderBy: { createdAt: "desc" },
      take: 15,
      select: {
        id: true,
        actionType: true,
        severity: true,
        summary: true,
        actorUsername: true,
        createdAt: true,
      },
    }),
  ]);

  const activeSession = sessions.find((s) => s.status === "ACTIVE") ?? sessions[0] ?? null;
  const selectedSession =
    (filters.academicSessionId
      ? sessions.find((s) => s.id === filters.academicSessionId)
      : null) ?? activeSession;

  const activeTermForSession =
    selectedSession?.terms.find((t) => t.status === "ACTIVE") ?? selectedSession?.terms[0] ?? null;
  const selectedTerm =
    (filters.academicTermId && selectedSession
      ? selectedSession.terms.find((t) => t.id === filters.academicTermId)
      : null) ?? activeTermForSession;

  const [sheets, classSubjects] = await Promise.all([
    prisma.resultSheet.findMany({
      where: {
        branchId: branch.id,
        ...(selectedTerm ? { academicTermId: selectedTerm.id } : {}),
      },
      select: {
        id: true,
        status: true,
        classSubject: {
          select: {
            schoolClass: { select: { name: true } },
            subject: { select: { name: true } },
          },
        },
      },
    }),
    selectedSession
      ? prisma.classSubject.findMany({
          where: {
            branchId: branch.id,
            academicSessionId: selectedSession.id,
            status: "ACTIVE",
          },
          select: {
            id: true,
            schoolClass: { select: { id: true, name: true } },
            subject: { select: { name: true } },
            teachingAssignments: {
              where: { status: "ACTIVE" },
              select: { id: true },
              take: 1,
            },
          },
        })
      : Promise.resolve([]),
  ]);

  const awaitingBranchHeadApprovalCount = sheets.filter(
    (s) => s.status === "UNDER_BRANCH_REVIEW",
  ).length;
  const approvedReadyToPublishCount = sheets.filter((s) => s.status === "APPROVED").length;
  const incompleteSheetsCount = sheets.filter(
    (s) => s.status === "DRAFT" || s.status === "RETURNED_FOR_CORRECTION" || s.status === "REOPENED",
  ).length;
  const publishedSheetsCount = sheets.filter((s) => s.status === "PUBLISHED").length;

  const unassignedClassSubjects = classSubjects.filter((cs) => cs.teachingAssignments.length === 0);
  const unassignedClassNames = Array.from(
    new Set(unassignedClassSubjects.map((cs) => cs.schoolClass.name)),
  );

  return {
    branch: {
      id: branch.id,
      name: branch.name,
      code: branch.code,
      slug: branch.slug,
      status: branch.status,
      settings: branch.branchSettings,
    },
    selectedSessionId: selectedSession?.id ?? null,
    selectedTermId: selectedTerm?.id ?? null,
    sessions: sessions.map((s) => ({
      id: s.id,
      name: s.name,
      status: s.status,
      terms: s.terms,
    })),
    counts: {
      students: studentCount,
      teachers: teacherCount,
      classes: classCount,
      awaitingReview: awaitingBranchHeadApprovalCount,
      publishedSheets: publishedSheetsCount,
      incompleteSheets: incompleteSheetsCount,
      totalSheets: sheets.length,
    },
    attention: {
      noActiveSession: !activeSession,
      awaitingBranchHeadApprovalCount,
      approvedReadyToPublishCount,
      incompleteSheetsCount,
      incompleteClassNames: Array.from(
        new Set(
          sheets
            .filter(
              (s) =>
                s.status === "DRAFT" ||
                s.status === "RETURNED_FOR_CORRECTION" ||
                s.status === "REOPENED",
            )
            .map((s) => s.classSubject.schoolClass.name),
        ),
      ),
      unassignedSubjectsCount: unassignedClassSubjects.length,
      unassignedClassNames,
    },
    recentActivity: recentLogs.map((log) => ({
      id: log.id,
      actionType: log.actionType,
      category: mapBranchActivityCategory(log.actionType),
      summary: log.summary,
      actorUsername: log.actorUsername,
      severity: log.severity,
      createdAt: log.createdAt,
    })),
  };
}

export async function assignBranchHead(
  actor: AuthAccountDto,
  branchId: string,
  input: AssignBranchHeadDto,
) {
  const branch = await getScopedBranchById(actor, branchId);
  const prisma = getPrismaClient();

  const result = await prisma.$transaction(async (tx) => {
    let assignedAccount: { id: string; username: string; fullName: string } | null = null;
    if (input.accountId) {
      const target = await tx.userAccount.findUnique({
        where: { id: input.accountId },
        select: {
          id: true,
          username: true,
          fullName: true,
          scopeType: true,
          branchId: true,
          teacherProfile: { select: { id: true } },
          studentPortalAccount: { select: { id: true } },
          accountRoles: { select: { roleId: true } },
        },
      });
      if (
        !target ||
        target.scopeType !== "BRANCH" ||
        target.branchId !== branch.id ||
        target.teacherProfile ||
        target.studentPortalAccount
      ) {
        throw new ApiHttpError(
          422,
          ERROR_CODES.CONSTRAINT_VIOLATION,
          "Selected account must be a branch administrator account belonging to this branch (teachers and students cannot be assigned as Branch Head)",
        );
      }

      if (target.accountRoles.length === 0) {
        let fallbackRole = await tx.role.findFirst({
          where: {
            branchId: branch.id,
            scopeType: "BRANCH",
            name: { notIn: ["Class Teacher", "Subject Teacher", "Student Portal"] },
          },
          orderBy: { createdAt: "asc" },
          select: { id: true },
        });
        if (!fallbackRole) {
          fallbackRole = await tx.role.create({
            data: {
              name: "Branch Head",
              scopeType: "BRANCH",
              branchId: branch.id,
              isSystemRole: true,
            },
            select: { id: true },
          });
          await assignPermissionsToRole(tx, fallbackRole.id, BRANCH_HEAD_DEFAULT_PERMISSIONS);
        }
        await tx.accountRole.create({
          data: { accountId: target.id, roleId: fallbackRole.id },
        });
      }

      assignedAccount = {
        id: target.id,
        username: target.username,
        fullName: target.fullName,
      };
    }

    await tx.branchSettings.upsert({
      where: { branchId: branch.id },
      update: { principalSignatoryAccountId: assignedAccount?.id ?? null },
      create: {
        branchId: branch.id,
        resultEntryMode: "SUBJECT_TEACHER",
        approvalMode: "REQUIRES_APPROVAL",
        absentScorePolicy: "REQUIRE_RESOLUTION",
        excusedScorePolicy: "REQUIRE_RESOLUTION",
        cumulativeVisibilityMode: "AFTER_EACH_TERM_PUBLICATION",
        annualResultMode: "REQUIRED",
        allowSingleTermCumulative: false,
        principalSignatoryAccountId: assignedAccount?.id ?? null,
      },
    });

    return assignedAccount;
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: branch.organizationId,
    branchId: branch.id,
    actionType: "BRANCH_HEAD_UPDATED",
    severity: "INFO",
    targetType: "BRANCH",
    targetId: branch.id,
    summary: result
      ? `Assigned ${result.fullName} (${result.username}) as Branch Head for ${branch.name}`
      : `Cleared Branch Head assignment for ${branch.name}`,
  });

  return { branchHead: result };
}
