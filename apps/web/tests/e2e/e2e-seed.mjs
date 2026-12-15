import { randomUUID } from "node:crypto";
import { PERMISSIONS } from "@bolxolve/contracts";
import { disconnectPrisma, getPrismaClient } from "../../../../database/dist/index.js";
import { hashPassword } from "../../../../apps/api/dist/security/password.js";

export class E2eApiClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = new Map();
  }

  _updateCookies(res) {
    const setCookies = res.headers.getSetCookie?.() ?? [];
    for (const raw of setCookies) {
      const [pair] = raw.split(";");
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const val = pair.slice(eq + 1).trim();
      if (!val) this.cookies.delete(name);
      else this.cookies.set(name, decodeURIComponent(val));
    }
  }

  async request(method, reqPath, body) {
    const cookieHeader = [...this.cookies.entries()]
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join("; ");
    const headers = {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(cookieHeader ? { cookie: cookieHeader } : {}),
      ...(this.cookies.has("bolxolve_csrf")
        ? { "x-csrf-token": this.cookies.get("bolxolve_csrf") }
        : {}),
    };
    const res = await fetch(`${this.baseUrl}${reqPath}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    this._updateCookies(res);
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(`API ${method} ${reqPath} failed (${res.status}): ${JSON.stringify(data)}`);
    }
    return data;
  }
}

export async function ensurePlatformAdmin(databaseUrl) {
  const prisma = getPrismaClient(databaseUrl);
  for (const key of Object.values(PERMISSIONS)) {
    const mod = key.split(".")[0] ?? "platform";
    await prisma.permission.upsert({
      where: { key },
      update: {},
      create: { key, module: mod, description: key },
    });
  }

  let platformRole = await prisma.role.findFirst({
    where: { scopeType: "PLATFORM", name: "Platform Super Admin" },
  });
  if (!platformRole) {
    platformRole = await prisma.role.create({
      data: { name: "Platform Super Admin", scopeType: "PLATFORM", isSystemRole: true },
    });
  }

  const platformPerms = await prisma.permission.findMany({
    where: { key: { startsWith: "platform." } },
  });
  for (const perm of platformPerms) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: platformRole.id, permissionId: perm.id } },
      update: {},
      create: { roleId: platformRole.id, permissionId: perm.id },
    });
  }

  const suffix = randomUUID().replaceAll("-", "").slice(0, 8);
  const username = `e2e.plat.${suffix}`;
  const password = "PlatE2E#2026";
  const account = await prisma.userAccount.create({
    data: {
      username,
      fullName: `E2E Super Admin ${suffix}`,
      passwordHash: await hashPassword(password),
      scopeType: "PLATFORM",
      status: "ACTIVE",
      mustChangePassword: false,
    },
  });
  await prisma.accountRole.create({
    data: { accountId: account.id, roleId: platformRole.id },
  });

  return { suffix, username, password };
}

export async function seedAcademicResultsAndPortal({
  apiUrl,
  orgOwnerUsername,
  orgOwnerPassword,
  suffix,
}) {
  const orgClient = new E2eApiClient(apiUrl);
  await orgClient.request("POST", "/api/v1/auth/login", {
    username: orgOwnerUsername,
    password: orgOwnerPassword,
  });

  const branchesRes = await orgClient.request("GET", "/api/v1/branches");
  const branch = branchesRes.branches[0];
  if (!branch) {
    throw new Error("Expected branch to exist after UI branch provisioning");
  }

  const rolesRes = await orgClient.request(
    "GET",
    `/api/v1/access-control/roles?scopeType=BRANCH&branchId=${branch.id}`,
  );
  const branchHeadRole = rolesRes.roles.find((r) => r.name === "Branch Head");
  if (!branchHeadRole) {
    throw new Error("Branch Head role missing on provisioned branch");
  }

  const headTemp = "HeadTemp#2026";
  const headPassword = "HeadFinal#2026";
  const headCreated = await orgClient.request("POST", "/api/v1/accounts", {
    fullName: `E2E Head ${suffix}`,
    scopeType: "BRANCH",
    branchId: branch.id,
    roleIds: [branchHeadRole.id],
    temporaryPassword: headTemp,
  });

  const headClient = new E2eApiClient(apiUrl);
  await headClient.request("POST", "/api/v1/auth/login", {
    username: headCreated.account.username,
    password: headTemp,
  });
  await headClient.request("POST", "/api/v1/auth/change-password", {
    currentPassword: headTemp,
    newPassword: headPassword,
  });

  const sessionRes = await headClient.request("POST", "/api/v1/academics/sessions", {
    name: `2026/2027 E2E ${suffix}`,
    startDate: "2026-09-01",
    endDate: "2027-07-31",
  });
  const sessionId = sessionRes.session.id;
  await headClient.request("POST", `/api/v1/academics/sessions/${sessionId}/activate`, {});

  const termRes = await headClient.request("POST", `/api/v1/academics/sessions/${sessionId}/terms`, {
    name: "First Term",
    sequenceNumber: 1,
    startDate: "2026-09-01",
    endDate: "2026-12-18",
    isPromotionTerm: true,
  });
  const termId = termRes.term.id;
  await headClient.request("POST", `/api/v1/academics/terms/${termId}/activate`, {});

  const classRes = await headClient.request("POST", "/api/v1/academics/classes", {
    name: "JSS 1",
    code: "JSS1",
  });
  const classId = classRes.schoolClass.id;

  const subjectRes = await headClient.request("POST", "/api/v1/academics/subjects", {
    name: "Mathematics",
    code: "MTH",
  });
  const csRes = await headClient.request("POST", "/api/v1/academics/class-subjects", {
    schoolClassId: classId,
    subjectId: subjectRes.subject.id,
    academicSessionId: sessionId,
  });

  // Enroll student (triggers live TermEnrollmentCharge for ACTIVE term!)
  const studentRes = await headClient.request("POST", "/api/v1/students", {
    admissionNumber: `E2E-${suffix.toUpperCase()}`,
    firstName: "Zainab",
    lastName: "Bello",
    initialEnrollment: {
      academicSessionId: sessionId,
      schoolClassId: classId,
      enrollmentDate: "2026-09-01",
    },
  });

  // Teacher setup
  const teacherTemp = "TeacherTemp#2026";
  const teacherPassword = "TeacherFinal#2026";
  const teacherRes = await headClient.request("POST", "/api/v1/teachers", {
    fullName: `Chidi Nwosu ${suffix}`,
    temporaryPassword: teacherTemp,
    roleNames: ["Class Teacher", "Subject Teacher"],
  });
  await headClient.request("POST", "/api/v1/teachers/class-assignments", {
    teacherProfileId: teacherRes.teacherProfile.id,
    schoolClassId: classId,
    academicSessionId: sessionId,
    effectiveFrom: "2026-09-01",
  });
  await headClient.request("POST", "/api/v1/teachers/teaching-assignments", {
    teacherProfileId: teacherRes.teacherProfile.id,
    classSubjectId: csRes.classSubject.id,
    effectiveFrom: "2026-09-01",
  });

  const teacherClient = new E2eApiClient(apiUrl);
  await teacherClient.request("POST", "/api/v1/auth/login", {
    username: teacherRes.account.username,
    password: teacherTemp,
  });
  await teacherClient.request("POST", "/api/v1/auth/change-password", {
    currentPassword: teacherTemp,
    newPassword: teacherPassword,
  });

  // Grading scale + assessment structure + sheet
  const scaleRes = await headClient.request("POST", "/api/v1/assessments/grading-scales", {
    name: "Standard Scale",
    version: 1,
    bands: [
      { minPercentage: 70, maxPercentage: 100, gradeLabel: "A", remark: "Excellent", displayOrder: 1 },
      { minPercentage: 0, maxPercentage: 69.99, gradeLabel: "B", remark: "Pass", displayOrder: 2 },
    ],
  });
  await headClient.request("POST", `/api/v1/assessments/grading-scales/${scaleRes.gradingScale.id}/activate`, {});

  const structRes = await headClient.request("POST", "/api/v1/assessments/structures", {
    classSubjectId: csRes.classSubject.id,
    academicTermId: termId,
    gradingScaleId: scaleRes.gradingScale.id,
    components: [
      { name: "CA", code: "CA1", maxScore: 40, displayOrder: 1 },
      { name: "Exam", code: "EXAM", maxScore: 60, displayOrder: 2 },
    ],
  });
  const initRes = await headClient.request("POST", "/api/v1/results/sheets/initialize", {
    classSubjectId: csRes.classSubject.id,
    academicTermId: termId,
    assessmentStructureId: structRes.structure.id,
  });
  const sheetId = initRes.sheet.id;
  const ssrId = initRes.sheet.studentSubjectResults[0].id;

  // Enter v1 scores (35 + 50 = 85%), submit (DIRECT_PUBLISH -> PUBLISHED)
  await teacherClient.request("PUT", `/api/v1/results/sheets/${sheetId}/scores`, {
    entries: [
      {
        studentSubjectResultId: ssrId,
        assessmentComponentId: structRes.structure.components[0].id,
        entryStatus: "SCORED",
        score: 35,
      },
      {
        studentSubjectResultId: ssrId,
        assessmentComponentId: structRes.structure.components[1].id,
        entryStatus: "SCORED",
        score: 50,
      },
    ],
  });
  const sub1 = await teacherClient.request("POST", `/api/v1/results/sheets/${sheetId}/submit`, {});
  if (sub1.sheet?.status !== "PUBLISHED") {
    await headClient.request("POST", `/api/v1/results/sheets/${sheetId}/branch-decision`, {
      decision: "APPROVED",
      publishImmediately: true,
    });
  }

  // Reopen & publish v2 correction (36 + 50 = 86%)
  await headClient.request("POST", `/api/v1/results/sheets/${sheetId}/reopen`, {
    reason: "E2E audit correction verification",
  });
  await teacherClient.request("PUT", `/api/v1/results/sheets/${sheetId}/scores`, {
    entries: [
      {
        studentSubjectResultId: ssrId,
        assessmentComponentId: structRes.structure.components[0].id,
        entryStatus: "SCORED",
        score: 36,
      },
    ],
  });
  const sub2 = await teacherClient.request("POST", `/api/v1/results/sheets/${sheetId}/submit`, {});
  if (sub2.sheet?.status !== "PUBLISHED") {
    await headClient.request("POST", `/api/v1/results/sheets/${sheetId}/branch-decision`, {
      decision: "APPROVED",
      publishImmediately: true,
    });
  }

  // Provision Student Portal & generate/publish Term Report Card
  const studentTemp = "StudentTemp#2026";
  const studentPassword = "StudentFinal#2026";
  const portalRes = await headClient.request("POST", "/api/v1/portal/accounts/provision", {
    studentId: studentRes.student.id,
    temporaryPassword: studentTemp,
  });
  const studentClient = new E2eApiClient(apiUrl);
  await studentClient.request("POST", "/api/v1/auth/login", {
    username: portalRes.account.username,
    password: studentTemp,
  });
  await studentClient.request("POST", "/api/v1/auth/change-password", {
    currentPassword: studentTemp,
    newPassword: studentPassword,
  });
  await headClient.request("PUT", "/api/v1/portal/settings", { portalEnabled: true });

  const tmplRes = await headClient.request("POST", "/api/v1/reports/templates", {
    name: "E2E Term Template",
  });
  await headClient.request(
    "POST",
    `/api/v1/reports/templates/${tmplRes.template.id}/versions/${tmplRes.version.id}/activate`,
    {},
  );
  await headClient.request("POST", "/api/v1/reports/batches", {
    reportScope: "TERM",
    academicTermId: termId,
    schoolClassId: classId,
    templateVersionId: tmplRes.version.id,
    autoPublish: true,
  });

  return {
    branchHead: { username: headCreated.account.username, password: headPassword },
    teacher: { username: teacherRes.account.username, password: teacherPassword },
    student: { username: portalRes.account.username, password: studentPassword },
    studentName: "Zainab Bello",
  };
}

export async function closeSeedDb() {
  await disconnectPrisma();
}
