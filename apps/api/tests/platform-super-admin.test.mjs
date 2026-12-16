import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PERMISSIONS } from "@bolxolve/contracts";
import { disconnectPrisma, getPrismaClient } from "@bolxolve/database";
import { createApp } from "../dist/app.js";
import { hashPassword } from "../dist/security/password.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

class HttpSessionClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = new Map();
  }

  _updateCookies(response) {
    const setCookies = response.headers.getSetCookie?.() ?? [];
    for (const raw of setCookies) {
      const [pair] = raw.split(";");
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const val = pair.slice(eq + 1).trim();
      if (!val) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, decodeURIComponent(val));
      }
    }
  }

  _cookieHeader() {
    return [...this.cookies.entries()]
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join("; ");
  }

  async request(method, path, body, { includeCsrf = true, headers = {} } = {}) {
    const reqHeaders = {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(this.cookies.size > 0 ? { cookie: this._cookieHeader() } : {}),
      ...(includeCsrf && this.cookies.has("bolxolve_csrf")
        ? { "x-csrf-token": this.cookies.get("bolxolve_csrf") }
        : {}),
      ...headers,
    };

    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: reqHeaders,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    this._updateCookies(res);
    const data = await res.json().catch(() => null);
    return { status: res.status, data, headers: res.headers };
  }
}

async function ensureAllPermissionsSeeded(prisma) {
  for (const key of Object.values(PERMISSIONS)) {
    const mod = key.split(".")[0] ?? "platform";
    await prisma.permission.upsert({
      where: { key },
      update: {},
      create: { key, module: mod, description: key },
    });
  }
}

test(
  "Super Admin API: overview, global search, config persistence, audit logs, platform admins/roles, domains & aggregate branch detail",
  { skip: !testDatabaseUrl },
  async () => {
    process.env.DATABASE_URL = testDatabaseUrl;
    const prisma = getPrismaClient(testDatabaseUrl);
    await ensureAllPermissionsSeeded(prisma);

    const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
    const platUsername = `sa.root.${suffix}`;
    const platPass = "SuperAdmin#2026!";

    let platRole = await prisma.role.findFirst({
      where: { scopeType: "PLATFORM", name: "Platform Super Admin" },
    });
    if (!platRole) {
      platRole = await prisma.role.create({
        data: { name: "Platform Super Admin", scopeType: "PLATFORM", isSystemRole: true },
      });
    }
    const platPerms = await prisma.permission.findMany({
      where: { key: { startsWith: "platform." } },
    });
    for (const perm of platPerms) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: platRole.id, permissionId: perm.id } },
        update: {},
        create: { roleId: platRole.id, permissionId: perm.id },
      });
    }

    const platUser = await prisma.userAccount.create({
      data: {
        username: platUsername,
        fullName: "Root Platform Admin",
        passwordHash: await hashPassword(platPass),
        scopeType: "PLATFORM",
        status: "ACTIVE",
        mustChangePassword: false,
      },
    });
    await prisma.accountRole.create({
      data: { accountId: platUser.id, roleId: platRole.id },
    });

    const app = createApp();
    const server = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
      const client = new HttpSessionClient(baseUrl);

      // Failed login emits AUTH_LOGIN_FAILED audit log
      const badLogin = await client.request("POST", "/api/v1/auth/login", {
        username: platUsername,
        password: "InvalidPassword123",
      });
      assert.equal(badLogin.status, 401);

      // Successful login
      const loginRes = await client.request("POST", "/api/v1/auth/login", {
        username: platUsername,
        password: platPass,
      });
      assert.equal(loginRes.status, 200);

      // 1. Overview
      const overviewRes = await client.request("GET", "/api/v1/platform/overview");
      assert.equal(overviewRes.status, 200);
      assert.ok(typeof overviewRes.data.metrics.totalOrganizations === "number");
      assert.ok(Array.isArray(overviewRes.data.recentOrganizations));
      assert.ok(Array.isArray(overviewRes.data.attentionOrganizations));
      assert.ok(Array.isArray(overviewRes.data.recentActivity));

      // 2. Platform Config persistence
      const getCfgRes = await client.request("GET", "/api/v1/platform/config");
      assert.equal(getCfgRes.status, 200);
      const origPortalDomain = getCfgRes.data.config.platformBaseDomain;

      const putCfgRes = await client.request("PUT", "/api/v1/platform/config", {
        supportEmail: `ops-${suffix}@bolxolve.com`,
        allowCustomDomains: true,
      });
      assert.equal(putCfgRes.status, 200);
      assert.equal(putCfgRes.data.config.supportEmail, `ops-${suffix}@bolxolve.com`);
      assert.equal(putCfgRes.data.config.platformBaseDomain, origPortalDomain);

      // 3. Create Organization & Branch to test search, domains, branch-activity & aggregate result counts
      const orgSlug = `sa-org-${suffix}`;
      const ownerPass = "OwnerTemp#2026!";
      const createOrgRes = await client.request("POST", "/api/v1/organizations", {
        name: `SA Academy ${suffix}`,
        slug: orgSlug,
        billingContactEmail: `billing-${suffix}@saacademy.ng`,
        ownerAccount: {
          fullName: `Proprietor ${suffix}`,
          temporaryPassword: ownerPass,
        },
      });
      assert.equal(createOrgRes.status, 201);
      const orgId = createOrgRes.data.organization.id;
      const ownerUsername = createOrgRes.data.ownerAccount.username;

      // Sign in as Org Owner in a separate client -> verify blocked from /api/v1/platform/* (tenant isolation)
      const ownerClient = new HttpSessionClient(baseUrl);
      const ownerLogin = await ownerClient.request("POST", "/api/v1/auth/login", {
        username: ownerUsername,
        password: ownerPass,
      });
      assert.equal(ownerLogin.status, 200);
      await ownerClient.request("POST", "/api/v1/auth/change-password", {
        currentPassword: ownerPass,
        newPassword: "OwnerStrong#2026!",
      });
      const blockedPlatformSearch = await ownerClient.request(
        "GET",
        `/api/v1/platform/search?q=${encodeURIComponent(orgSlug)}`,
      );
      assert.equal(blockedPlatformSearch.status, 403);

      // Create branch via Super Admin -> verify Branch Detail privacy (aggregate counts only)
      const branchRes = await client.request("POST", "/api/v1/branches", {
        organizationId: orgId,
        name: `North Campus ${suffix}`,
        code: `NC-${suffix.slice(0, 4).toUpperCase()}`,
        slug: `north-${suffix}`,
        resultEntryMode: "SUBJECT_TEACHER",
      });
      assert.equal(branchRes.status, 201);
      const branchId = branchRes.data.branch.id;
      const branchSlug = branchRes.data.branch.slug;

      const branchDetailRes = await client.request(
        "GET",
        `/api/v1/organizations/${orgSlug}/branches/${branchSlug}/detail`,
      );
      assert.equal(branchDetailRes.status, 200);
      assert.ok(Array.isArray(branchDetailRes.data.schoolClasses));
      assert.ok(Array.isArray(branchDetailRes.data.academicSessions));
      assert.ok(Array.isArray(branchDetailRes.data.resultManagementOverview));
      assert.ok(Array.isArray(branchDetailRes.data.branchActivity));

      // 3b. Platform Super Admin can create Branch Administrator, Teacher, Class/Arm, Session & Student directly
      const branchRolesRes = await client.request(
        "GET",
        `/api/v1/access-control/roles?branchId=${encodeURIComponent(branchId)}`,
      );
      assert.equal(branchRolesRes.status, 200);
      const branchHeadRole = branchRolesRes.data.roles.find((r) => r.name === "Branch Head");
      assert.ok(branchHeadRole);

      const createBranchAdminRes = await client.request("POST", "/api/v1/accounts", {
        fullName: `SA Branch Head ${suffix}`,
        scopeType: "BRANCH",
        branchId,
        roleIds: [branchHeadRole.id],
        temporaryPassword: "BranchHead#2026!",
      });
      assert.equal(createBranchAdminRes.status, 201);

      const createTeacherRes = await client.request("POST", "/api/v1/teachers", {
        branchId,
        fullName: `SA Teacher ${suffix}`,
        temporaryPassword: "TeacherTemp#2026!",
        roleNames: ["Class Teacher", "Subject Teacher"],
      });
      assert.equal(createTeacherRes.status, 201);

      const createClassRes = await client.request("POST", "/api/v1/academics/classes", {
        branchId,
        name: "JSS 1",
        code: "JSS1",
      });
      assert.equal(createClassRes.status, 201);

      const createArmRes = await client.request(
        "POST",
        `/api/v1/academics/classes/${createClassRes.data.schoolClass.id}/arms?branchId=${encodeURIComponent(branchId)}`,
        { name: "Alpha" },
      );
      assert.equal(createArmRes.status, 201);

      const createSessionRes = await client.request("POST", "/api/v1/academics/sessions", {
        branchId,
        name: `2026/2027 ${suffix}`,
        startDate: "2026-09-01",
        endDate: "2027-07-31",
      });
      assert.equal(createSessionRes.status, 201);

      const createStudentRes = await client.request("POST", "/api/v1/students", {
        branchId,
        admissionNumber: `ADM-${suffix.slice(0, 6).toUpperCase()}`,
        firstName: "Chidi",
        lastName: "Okafor",
        initialEnrollment: {
          academicSessionId: createSessionRes.data.session.id,
          schoolClassId: createClassRes.data.schoolClass.id,
          classArmId: createArmRes.data.arm.id,
          enrollmentDate: "2026-09-02",
        },
      });
      assert.equal(createStudentRes.status, 201);

      const provisionPortalRes = await client.request(
        "POST",
        "/api/v1/portal/accounts/provision",
        {
          branchId,
          studentId: createStudentRes.data.student.id,
          temporaryPassword: "StudentTemp#2026!",
        },
      );
      assert.equal(provisionPortalRes.status, 201);

      const createSubjectRes = await client.request("POST", "/api/v1/academics/subjects", {
        branchId,
        name: "Physics",
        code: "PHY",
      });
      assert.equal(createSubjectRes.status, 201);

      const linkClassSubjectRes = await client.request(
        "POST",
        "/api/v1/academics/class-subjects",
        {
          branchId,
          schoolClassId: createClassRes.data.schoolClass.id,
          subjectId: createSubjectRes.data.subject.id,
          academicSessionId: createSessionRes.data.session.id,
        },
      );
      assert.equal(linkClassSubjectRes.status, 201);

      const assignClassRes = await client.request(
        "POST",
        "/api/v1/teachers/class-assignments",
        {
          branchId,
          teacherProfileId: createTeacherRes.data.teacherProfile.id,
          schoolClassId: createClassRes.data.schoolClass.id,
          academicSessionId: createSessionRes.data.session.id,
          effectiveFrom: "2026-09-02",
        },
      );
      assert.equal(assignClassRes.status, 201);

      const assignSubRes = await client.request(
        "POST",
        "/api/v1/teachers/teaching-assignments",
        {
          branchId,
          teacherProfileId: createTeacherRes.data.teacherProfile.id,
          classSubjectId: linkClassSubjectRes.data.classSubject.id,
          effectiveFrom: "2026-09-02",
        },
      );
      assert.equal(assignSubRes.status, 201);

      const refreshedBranchDetail = await client.request(
        "GET",
        `/api/v1/organizations/${orgSlug}/branches/${branchSlug}/detail`,
      );
      assert.equal(refreshedBranchDetail.status, 200);
      assert.ok(
        refreshedBranchDetail.data.subjects.some((s) => s.code === "PHY"),
      );

      // 4. Custom Domains API (token verification without faking SSL ACTIVE)
      const domHostname = `portal-${suffix}.school.edu.ng`;
      const addDomRes = await client.request(
        "POST",
        `/api/v1/organizations/${orgSlug}/domains`,
        { hostname: domHostname, isPrimary: true },
      );
      assert.equal(addDomRes.status, 201);
      assert.equal(addDomRes.data.domain.status, "PENDING_VERIFICATION");
      assert.equal(addDomRes.data.domain.sslStatus, "NOT_REQUESTED");
      assert.ok(addDomRes.data.dnsInstructions?.txtValue);

      const verifyDomRes = await client.request(
        "POST",
        `/api/v1/organizations/${orgSlug}/domains/${addDomRes.data.domain.id}/verify`,
        {
          verificationToken: addDomRes.data.dnsInstructions.txtValue,
          forceAdminApprove: true,
        },
      );
      assert.equal(verifyDomRes.status, 200);
      assert.equal(verifyDomRes.data.verifiedVia, "TOKEN_MATCH");
      assert.equal(verifyDomRes.data.domain.status, "ACTIVE");
      // SSL must NOT silently pretend ACTIVE without provisioning confirmation
      assert.notEqual(verifyDomRes.data.domain.sslStatus, "ACTIVE");

      // 5. Organization Branch Activity & Platform Revenue Details
      const activityRes = await client.request(
        "GET",
        `/api/v1/organizations/${orgSlug}/branch-activity`,
      );
      assert.equal(activityRes.status, 200);
      assert.ok(
        activityRes.data.activities.some(
          (a) => a.branchId === branchId && a.action === "BRANCH_CREATED",
        ),
      );

      const revDetailsRes = await client.request("GET", "/api/v1/saas/platform/revenue-details");
      assert.equal(revDetailsRes.status, 200);
      assert.ok(Array.isArray(revDetailsRes.data.periods));
      assert.ok(Array.isArray(revDetailsRes.data.payments));
      assert.ok(Array.isArray(revDetailsRes.data.documents));

      // 6. Global Search returns org & branch context
      const searchRes = await client.request(
        "GET",
        `/api/v1/platform/search?q=${encodeURIComponent(`North Campus ${suffix}`)}`,
      );
      assert.equal(searchRes.status, 200);
      assert.ok(
        searchRes.data.results.some(
          (r) =>
            r.entityType === "BRANCH" &&
            r.organizationSlug === orgSlug &&
            r.branchSlug === branchSlug,
        ),
      );

      // 7. Least-privilege Platform Role & Platform Admin creation + self-suspension protection
      const createRoleRes = await client.request("POST", "/api/v1/platform/roles", {
        name: `Platform Billing Ops ${suffix}`,
        permissionKeys: [
          PERMISSIONS.PLATFORM_SUBSCRIPTIONS_MANAGE,
          PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW,
        ],
      });
      assert.equal(createRoleRes.status, 201);

      const createAdminRes = await client.request("POST", "/api/v1/platform/admins", {
        fullName: `Billing Ops ${suffix}`,
        username: `ops.admin.${suffix}`,
        temporaryPassword: "OpsAdmin#2026!",
        roleId: createRoleRes.data.role.id,
      });
      assert.equal(createAdminRes.status, 201);
      assert.equal(createAdminRes.data.admin.status, "PENDING_ACTIVATION");
      assert.equal(createAdminRes.data.admin.mustChangePassword, true);

      const selfSuspendRes = await client.request(
        "PATCH",
        `/api/v1/platform/admins/${platUser.id}/status`,
        { status: "SUSPENDED" },
      );
      assert.equal(selfSuspendRes.status, 409);

      // 8. Audit logs record failed login, config update, org creation, domain actions without leaking secrets
      const auditRes = await client.request(
        "GET",
        `/api/v1/platform/audit?organizationId=${encodeURIComponent(orgId)}&pageSize=50`,
      );
      assert.equal(auditRes.status, 200);
      assert.ok(auditRes.data.events.some((e) => e.actionType === "ORG_CREATED"));
      const serialized = JSON.stringify(auditRes.data);
      assert.equal(serialized.includes(platPass), false);
      assert.equal(serialized.includes(ownerPass), false);

      const failedAuthAudit = await client.request(
        "GET",
        "/api/v1/platform/audit?actionType=AUTH_LOGIN_FAILED&pageSize=20",
      );
      assert.equal(failedAuthAudit.status, 200);
      assert.ok(failedAuthAudit.data.events.length >= 1);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await disconnectPrisma();
    }
  },
);
