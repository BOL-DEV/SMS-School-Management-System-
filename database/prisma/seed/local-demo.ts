import "dotenv/config";
import { randomBytes, scrypt } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PERMISSIONS } from "@bolxolve/contracts";
import { PrismaClient } from "../../src/generated/prisma/client.js";

if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_SEED !== "true") {
  throw new Error("Refusing to run local demo seed in production without ALLOW_DEMO_SEED=true");
}

const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("Set DIRECT_URL or DATABASE_URL before running the demo seed.");
}

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

function hashPasswordScrypt(plainPassword: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = randomBytes(16).toString("hex");
    scrypt(plainPassword, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derived) => {
      if (err) return reject(err);
      resolve(`$scrypt$N=16384,r=8,p=1$${salt}$${derived.toString("hex")}`);
    });
  });
}

async function ensureRole(
  name: string,
  scopeType: "PLATFORM" | "ORGANIZATION" | "BRANCH",
  permKeys: string[],
  organizationId: string | null = null,
  branchId: string | null = null,
) {
  let role = await prisma.role.findFirst({
    where: { name, scopeType, organizationId, branchId },
  });
  if (!role) {
    role = await prisma.role.create({
      data: { name, scopeType, organizationId, branchId, isSystemRole: true },
    });
  }
  const perms = await prisma.permission.findMany({ where: { key: { in: permKeys } } });
  const permIds = perms.map((p) => p.id);
  if (name === "Branch Head" || name === "Platform Super Admin") {
    await prisma.rolePermission.deleteMany({
      where: {
        roleId: role.id,
        permissionId: { notIn: permIds },
      },
    });
  }
  for (const perm of perms) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
      update: {},
      create: { roleId: role.id, permissionId: perm.id },
    });
  }
  return role;
}

async function ensureUser(
  username: string,
  fullName: string,
  password: string,
  scopeType: "PLATFORM" | "ORGANIZATION" | "BRANCH",
  roleId: string,
  orgId: string | null = null,
  branchId: string | null = null,
) {
  let account = await prisma.userAccount.findUnique({ where: { username } });
  if (!account) {
    account = await prisma.userAccount.create({
      data: {
        username,
        fullName,
        passwordHash: await hashPasswordScrypt(password),
        scopeType,
        organizationId: orgId,
        branchId,
        status: "ACTIVE",
      },
    });
  }
  await prisma.accountRole.upsert({
    where: { accountId_roleId: { accountId: account.id, roleId } },
    update: {},
    create: { accountId: account.id, roleId },
  });
  return account;
}

try {
  for (const key of Object.values(PERMISSIONS)) {
    await prisma.permission.upsert({
      where: { key },
      update: {},
      create: { key, description: key, module: key.split(".")[0] ?? "platform" },
    });
  }

  const platformPerms = Object.values(PERMISSIONS).filter((k) => k.startsWith("platform."));
  const orgPerms = [
    PERMISSIONS.ORGANIZATION_VIEW,
    PERMISSIONS.ORGANIZATION_UPDATE,
    PERMISSIONS.BRANCHES_VIEW,
    PERMISSIONS.BRANCHES_CREATE,
    PERMISSIONS.BRANCHES_UPDATE,
    PERMISSIONS.BRANCHES_ARCHIVE,
    PERMISSIONS.BRANCH_SETTINGS_MANAGE,
    PERMISSIONS.ACCOUNTS_VIEW,
    PERMISSIONS.ACCOUNTS_CREATE,
    PERMISSIONS.ACCOUNTS_UPDATE,
    PERMISSIONS.ACCOUNTS_SUSPEND,
    PERMISSIONS.ROLES_MANAGE,
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.STUDENTS_CREATE,
    PERMISSIONS.STUDENTS_UPDATE,
    PERMISSIONS.STUDENTS_ENROLL,
    PERMISSIONS.TEACHERS_VIEW,
    PERMISSIONS.TEACHERS_CREATE,
    PERMISSIONS.TEACHERS_ASSIGN,
    PERMISSIONS.ACADEMICS_MANAGE,
    PERMISSIONS.SUBJECTS_MANAGE,
    PERMISSIONS.PORTAL_MANAGE,
    PERMISSIONS.RESULTS_VIEW,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.SUBSCRIPTION_VIEW,
    PERMISSIONS.SUBSCRIPTION_MANAGE,
    PERMISSIONS.BILLING_PROFILE_VIEW,
    PERMISSIONS.BILLING_PROFILE_UPDATE,
    PERMISSIONS.INVOICES_VIEW,
    PERMISSIONS.DOMAINS_VIEW,
    PERMISSIONS.DOMAINS_MANAGE,
    PERMISSIONS.NOTIFICATIONS_VIEW,
    PERMISSIONS.NOTIFICATIONS_MANAGE,
  ];
  const branchHeadPerms = Object.values(PERMISSIONS).filter(
    (k) =>
      !k.startsWith("platform.") &&
      !k.startsWith("organization.") &&
      !k.startsWith("branches.") &&
      !k.startsWith("subscription.") &&
      !k.startsWith("billing_profile.") &&
      !k.startsWith("invoices.") &&
      k !== PERMISSIONS.PORTAL_SELF_ACCESS &&
      k !== PERMISSIONS.RESULTS_ENTER &&
      k !== PERMISSIONS.RESULTS_SUBMIT &&
      k !== PERMISSIONS.RESULTS_SYNC_ROSTER &&
      k !== PERMISSIONS.RESULTS_REVIEW &&
      k !== PERMISSIONS.TEACHING_REQUESTS_SUBMIT &&
      k !== PERMISSIONS.TEACHING_REQUESTS_REVIEW &&
      k !== PERMISSIONS.STUDENTS_PROMOTE,
  );
  const teacherPerms = [
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.STUDENTS_PROMOTE,
    PERMISSIONS.TEACHERS_VIEW,
    PERMISSIONS.TEACHING_REQUESTS_SUBMIT,
    PERMISSIONS.TEACHING_REQUESTS_REVIEW,
    PERMISSIONS.RESULTS_VIEW,
    PERMISSIONS.RESULTS_ENTER,
    PERMISSIONS.RESULTS_SUBMIT,
    PERMISSIONS.RESULTS_SYNC_ROSTER,
    PERMISSIONS.RESULTS_REVIEW,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.REPORTS_COMMENTS_MANAGE,
    PERMISSIONS.NOTIFICATIONS_VIEW,
    PERMISSIONS.NOTIFICATIONS_MANAGE,
  ];
  const studentPerms = [
    PERMISSIONS.PORTAL_SELF_ACCESS,
    PERMISSIONS.NOTIFICATIONS_VIEW,
    PERMISSIONS.NOTIFICATIONS_MANAGE,
  ];

  const platRole = await ensureRole("Platform Super Admin", "PLATFORM", platformPerms);
  const platAdmin = await ensureUser(
    "platform.admin",
    "BOLXOLVE Super Admin",
    "BolxolveAdmin#2026",
    "PLATFORM",
    platRole.id,
  );

  // Standard Platform Rate (NGN 500 = 50000 kobo)
  let standardRate = await prisma.platformPricingRate.findFirst({
    where: { currencyCode: "NGN", status: "ACTIVE" },
  });
  if (!standardRate) {
    standardRate = await prisma.platformPricingRate.create({
      data: {
        currencyCode: "NGN",
        unitAmountMinor: BigInt(50000),
        status: "ACTIVE",
        notes: "Local Demo Seed Rate",
        createdByAccountId: platAdmin.id,
      },
    });
  }

  let org = await prisma.schoolOrganization.findUnique({
    where: { slug: "greenfield-academy" },
  });
  if (!org) {
    org = await prisma.schoolOrganization.create({
      data: {
        name: "Greenfield Academy Group",
        slug: "greenfield-academy",
        country: "NG",
        timezone: "Africa/Lagos",
        status: "ACTIVE",
      },
    });
  }

  const orgOwnerRole = await ensureRole("Organization Owner", "ORGANIZATION", orgPerms, org.id, null);
  await ensureUser(
    "owner.greenfield",
    "Dr. Folake Adeyemi",
    "OwnerDemo#2026",
    "ORGANIZATION",
    orgOwnerRole.id,
    org.id,
    null,
  );

  let branch = await prisma.branch.findFirst({
    where: { organizationId: org.id, slug: "lekki-campus" },
  });
  if (!branch) {
    branch = await prisma.branch.create({
      data: {
        organizationId: org.id,
        name: "Lekki Campus",
        code: "LEKKI",
        slug: "lekki-campus",
        status: "ACTIVE",
      },
    });
    await prisma.branchSettings.create({
      data: {
        branchId: branch.id,
        resultEntryMode: "SUBJECT_TEACHER",
        approvalMode: "REQUIRES_APPROVAL",
        cumulativeVisibilityMode: "AFTER_EACH_TERM_PUBLICATION",
        annualResultMode: "REQUIRED",
      },
    });
  }

  const headRole = await ensureRole("Branch Head", "BRANCH", branchHeadPerms, null, branch.id);
  const teacherRole = await ensureRole("Class & Subject Teacher", "BRANCH", teacherPerms, null, branch.id);
  const studentRole = await ensureRole("Student Portal User", "BRANCH", studentPerms, null, branch.id);

  const headAcc = await ensureUser(
    "head.lekki",
    "Principal Tunde Bakare",
    "HeadDemo#2026",
    "BRANCH",
    headRole.id,
    null,
    branch.id,
  );
  const teacherAcc = await ensureUser(
    "teacher.ada",
    "Adaeze Okafor",
    "TeacherDemo#2026",
    "BRANCH",
    teacherRole.id,
    null,
    branch.id,
  );

  const existingPortalSettings = await prisma.studentPortalSettings.findUnique({
    where: { branchId: branch.id },
  });
  if (!existingPortalSettings) {
    await prisma.studentPortalSettings.create({
      data: {
        branchId: branch.id,
        portalEnabled: true,
        showPublishedResults: true,
        showPublishedReportCards: true,
        showHistoricalRecords: true,
        updatedByAccountId: headAcc.id,
      },
    });
  }

  let session = await prisma.academicSession.findFirst({
    where: { branchId: branch.id, name: "2026/2027" },
  });
  if (!session) {
    session = await prisma.academicSession.create({
      data: {
        branchId: branch.id,
        name: "2026/2027",
        startDate: new Date("2026-09-01"),
        endDate: new Date("2027-07-31"),
        status: "ACTIVE",
        createdByAccountId: headAcc.id,
      },
    });
  }

  let term = await prisma.academicTerm.findFirst({
    where: { academicSessionId: session.id, sequenceNumber: 1 },
  });
  if (!term) {
    term = await prisma.academicTerm.create({
      data: {
        branchId: branch.id,
        academicSessionId: session.id,
        name: "First Term",
        sequenceNumber: 1,
        startDate: new Date("2026-09-01"),
        endDate: new Date("2026-12-18"),
        status: "ACTIVE",
        isPromotionTerm: true,
      },
    });
  }

  let schoolClass = await prisma.schoolClass.findFirst({
    where: { branchId: branch.id, code: "JSS1" },
  });
  if (!schoolClass) {
    schoolClass = await prisma.schoolClass.create({
      data: { branchId: branch.id, name: "JSS 1", code: "JSS1", displayOrder: 1, status: "ACTIVE" },
    });
  }

  let subject = await prisma.subject.findFirst({
    where: { branchId: branch.id, code: "MTH" },
  });
  if (!subject) {
    subject = await prisma.subject.create({
      data: { branchId: branch.id, name: "Mathematics", code: "MTH", status: "ACTIVE" },
    });
  }

  let classSubject = await prisma.classSubject.findFirst({
    where: {
      branchId: branch.id,
      schoolClassId: schoolClass.id,
      subjectId: subject.id,
      academicSessionId: session.id,
    },
  });
  if (!classSubject) {
    classSubject = await prisma.classSubject.create({
      data: {
        branchId: branch.id,
        schoolClassId: schoolClass.id,
        subjectId: subject.id,
        academicSessionId: session.id,
      },
    });
  }

  let teacherProfile = await prisma.teacherProfile.findUnique({
    where: { accountId: teacherAcc.id },
  });
  if (!teacherProfile) {
    teacherProfile = await prisma.teacherProfile.create({
      data: {
        branchId: branch.id,
        accountId: teacherAcc.id,
        employeeNumber: "EMP-LEKKI-001",
        employmentStatus: "ACTIVE",
      },
    });
    await prisma.classTeacherAssignment.create({
      data: {
        branchId: branch.id,
        teacherProfileId: teacherProfile.id,
        schoolClassId: schoolClass.id,
        academicSessionId: session.id,
        assignedByAccountId: headAcc.id,
        effectiveFrom: new Date("2026-09-01"),
        status: "ACTIVE",
      },
    });
    await prisma.teachingAssignment.create({
      data: {
        branchId: branch.id,
        teacherProfileId: teacherProfile.id,
        classSubjectId: classSubject.id,
        assignedByAccountId: headAcc.id,
        assignmentSource: "DIRECT",
        effectiveFrom: new Date("2026-09-01"),
        status: "ACTIVE",
      },
    });
  }

  let student = await prisma.student.findFirst({
    where: { branchId: branch.id, admissionNumber: "GFA-2026-001" },
  });
  if (!student) {
    student = await prisma.student.create({
      data: {
        branchId: branch.id,
        admissionNumber: "GFA-2026-001",
        firstName: "Zainab",
        lastName: "Bello",
        gender: "FEMALE",
        status: "ACTIVE",
      },
    });
    const enrollment = await prisma.studentEnrollment.create({
      data: {
        branchId: branch.id,
        studentId: student.id,
        academicSessionId: session.id,
        enrollmentDate: new Date("2026-09-01"),
        status: "ACTIVE",
        createdByAccountId: headAcc.id,
      },
    });
    await prisma.studentClassPlacement.create({
      data: {
        branchId: branch.id,
        studentEnrollmentId: enrollment.id,
        schoolClassId: schoolClass.id,
        effectiveFrom: new Date("2026-09-01"),
        changeReason: "INITIAL",
        recordedByAccountId: headAcc.id,
      },
    });

    const period = await prisma.organizationBillingPeriod.upsert({
      where: {
        organizationId_periodCode: {
          organizationId: org.id,
          periodCode: "2026-2027-TERM-1",
        },
      },
      update: {},
      create: {
        organizationId: org.id,
        periodCode: "2026-2027-TERM-1",
        displayName: "2026/2027 · Term 1",
        termSequence: 1,
        currencyCode: "NGN",
        status: "OPEN",
      },
    });

    const charge = await prisma.termEnrollmentCharge.create({
      data: {
        organizationId: org.id,
        branchId: branch.id,
        organizationBillingPeriodId: period.id,
        academicTermId: term.id,
        studentEnrollmentId: enrollment.id,
        standardPricingRateId: standardRate.id,
        currencyCode: "NGN",
        standardUnitMinor: standardRate.unitAmountMinor,
        discountMinor: BigInt(0),
        netAmountMinor: standardRate.unitAmountMinor,
        status: "ACTIVE",
        pricingSnapshotJson: {
          source: "DEMO_SEED",
          standardUnitMinor: Number(standardRate.unitAmountMinor),
        },
      },
    });

    await prisma.billingLedgerEntry.create({
      data: {
        organizationId: org.id,
        branchId: branch.id,
        organizationBillingPeriodId: period.id,
        academicTermId: term.id,
        termEnrollmentChargeId: charge.id,
        entryType: "ENROLLMENT_CHARGE",
        amountMinor: standardRate.unitAmountMinor,
        currencyCode: "NGN",
        description: `Term enrollment charge for ${student.firstName} ${student.lastName} (${student.admissionNumber})`,
        sourceReference: `ENROLL:${enrollment.id}:TERM:${term.id}`,
        idempotencyKey: `charge:${enrollment.id}:${term.id}`,
        actorAccountId: headAcc.id,
      },
    });
  }

  const stuAccount = await ensureUser(
    "student.zainab",
    "Zainab Bello",
    "StudentDemo#2026",
    "BRANCH",
    studentRole.id,
    null,
    branch.id,
  );
  const existingPortal = await prisma.studentPortalAccount.findUnique({
    where: { studentId: student.id },
  });
  if (!existingPortal) {
    await prisma.studentPortalAccount.create({
      data: {
        branchId: branch.id,
        studentId: student.id,
        accountId: stuAccount.id,
        createdByAccountId: headAcc.id,
        activatedAt: new Date(),
      },
    });
  }

  process.stdout.write(
    [
      "Local demo seed complete:",
      "  Platform Super Admin : platform.admin / BolxolveAdmin#2026",
      "  Organization Owner   : owner.greenfield / OwnerDemo#2026",
      "  Branch Head          : head.lekki / HeadDemo#2026",
      "  Teacher              : teacher.ada / TeacherDemo#2026",
      "  Student Portal       : student.zainab / StudentDemo#2026",
    ].join("\n") + "\n",
  );
} finally {
  await prisma.$disconnect();
}
