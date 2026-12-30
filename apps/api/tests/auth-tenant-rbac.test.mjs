import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PERMISSIONS } from "@bolxolve/contracts";
import { disconnectPrisma, getPrismaClient } from "@bolxolve/database";
import { createApp } from "../dist/create-app.js";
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
  "Slice 2 E2E: auth lifecycle, active account provisioning, CSRF, atomic branch init, tenant isolation & session revocation",
  { skip: !testDatabaseUrl },
  async () => {
    process.env.DATABASE_URL = testDatabaseUrl;
    const prisma = getPrismaClient(testDatabaseUrl);
    await ensureAllPermissionsSeeded(prisma);

    const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
    const platformUsername = `plat.admin.${suffix}`;
    const platformPass = "PlatformPass#2026!";

    let platformRole = await prisma.role.findFirst({
      where: { scopeType: "PLATFORM", name: "Platform Super Admin" },
    });
    if (!platformRole) {
      platformRole = await prisma.role.create({
        data: {
          name: "Platform Super Admin",
          scopeType: "PLATFORM",
          isSystemRole: true,
        },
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

    const platformUser = await prisma.userAccount.create({
      data: {
        username: platformUsername,
        fullName: "Platform Super Admin",
        passwordHash: await hashPassword(platformPass),
        scopeType: "PLATFORM",
        status: "ACTIVE",
      },
    });
    await prisma.accountRole.create({
      data: { accountId: platformUser.id, roleId: platformRole.id },
    });

    const app = createApp();
    const server = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const platClient = new HttpSessionClient(baseUrl);
      const badLogin = await platClient.request("POST", "/api/v1/auth/login", {
        username: platformUsername,
        password: "WrongPassword123",
      });
      assert.equal(badLogin.status, 401);

      const platLogin = await platClient.request("POST", "/api/v1/auth/login", {
        username: platformUsername,
        password: platformPass,
      });
      assert.equal(platLogin.status, 200);
      assert.equal(platLogin.data.account.scopeType, "PLATFORM");
      assert.ok(platClient.cookies.has("bolxolve_sid"));

      // 1. Platform Admin creates Org A (immediately ACTIVE without forced password change) & Org B
      const orgASlug = `greenfield-${suffix}`;
      const orgBSlug = `crestview-${suffix}`;
      const ownerATempPass = "OwnerTemp#1234";

      const platCfgRes = await platClient.request("PUT", "/api/v1/platform/config", {
        platformBaseDomain: "bolxolve.com",
      });
      assert.equal(platCfgRes.status, 200);

      const orgACreate = await platClient.request("POST", "/api/v1/organizations", {
        name: `Greenfield Schools ${suffix}`,
        slug: orgASlug,
        ownerAccount: {
          fullName: `Adaeze Okafor ${suffix}`,
          email: `adaeze.${suffix}@example.com`,
          password: ownerATempPass,
        },
      });
      assert.equal(orgACreate.status, 201);
      const orgAId = orgACreate.data.organization.id;
      const orgAOwnerRoleId = orgACreate.data.ownerRoleId;
      const ownerAUsername = orgACreate.data.ownerAccount.username;
      assert.ok(ownerAUsername.startsWith("adaeze"));

      const orgBCreate = await platClient.request("POST", "/api/v1/organizations", {
        name: `Crestview Academy ${suffix}`,
        slug: orgBSlug,
      });
      assert.equal(orgBCreate.status, 201);
      const orgBId = orgBCreate.data.organization.id;

      // Public subdomain tenant-context lookup
      const hostLookup = await new HttpSessionClient(baseUrl).request(
        "GET",
        "/api/v1/tenant-context",
        undefined,
        { headers: { "x-forwarded-host": `${orgASlug}.bolxolve.com` } },
      );
      assert.equal(hostLookup.status, 200);
      assert.equal(hostLookup.data.mode, "ORGANIZATION");
      assert.equal(hostLookup.data.organizationId, orgAId);

      // 2. Org A Owner logs in immediately as ACTIVE, verifies CSRF protection & optional password rotation
      const orgAClient = new HttpSessionClient(baseUrl);
      const ownerLogin = await orgAClient.request("POST", "/api/v1/auth/login", {
        username: ownerAUsername,
        password: ownerATempPass,
      });
      assert.equal(ownerLogin.status, 200);
      assert.equal(ownerLogin.data.account.status, "ACTIVE");

      const branchesBeforeChange = await orgAClient.request("GET", "/api/v1/branches");
      assert.equal(branchesBeforeChange.status, 200);

      const oldSidCookie = orgAClient.cookies.get("bolxolve_sid");

      // Missing CSRF token must fail
      const noCsrf = await orgAClient.request(
        "POST",
        "/api/v1/auth/change-password",
        { currentPassword: ownerATempPass, newPassword: "OwnerNewStrong#999" },
        { includeCsrf: false },
      );
      assert.equal(noCsrf.status, 403);

      const pwChanged = await orgAClient.request("POST", "/api/v1/auth/change-password", {
        currentPassword: ownerATempPass,
        newPassword: "OwnerNewStrong#999",
      });
      assert.equal(pwChanged.status, 200);
      assert.equal(pwChanged.data.account.status, "ACTIVE");

      // Old session token must be invalidated
      const staleSessionCheck = await fetch(`${baseUrl}/api/v1/auth/me`, {
        headers: { cookie: `bolxolve_sid=${encodeURIComponent(oldSidCookie)}` },
      });
      assert.equal(staleSessionCheck.status, 401);

      // 3. Atomic Branch Creation under Org A + Org B cross-tenant isolation
      const branchACreate = await orgAClient.request("POST", "/api/v1/branches", {
        name: "Lekki Campus",
        code: "LEKKI",
        slug: `lekki-${suffix}`,
        resultEntryMode: "SUBJECT_TEACHER",
        approvalMode: "REQUIRES_APPROVAL",
      });
      assert.equal(branchACreate.status, 201);
      const branchAId = branchACreate.data.branch.id;
      assert.equal(branchACreate.data.branchSettings.cumulativeVisibilityMode, "AFTER_EACH_TERM_PUBLICATION");
      assert.equal(branchACreate.data.branchSettings.annualResultMode, "REQUIRED");
      assert.equal(branchACreate.data.studentPortalSettings.portalEnabled, true);
      assert.equal(branchACreate.data.systemRoles.length, 4);

      const branchBCreate = await platClient.request("POST", "/api/v1/branches", {
        organizationId: orgBId,
        name: "Abuja Campus",
        code: "ABJ",
        slug: `abuja-${suffix}`,
      });
      assert.equal(branchBCreate.status, 201);
      const branchBId = branchBCreate.data.branch.id;

      // Cross-tenant attempts by Org A Owner against Org B must be rejected
      assert.equal((await orgAClient.request("GET", `/api/v1/organizations/${orgBId}`)).status, 403);
      assert.equal((await orgAClient.request("GET", `/api/v1/branches/${branchBId}`)).status, 403);
      assert.equal(
        (
          await orgAClient.request("POST", "/api/v1/branches", {
            organizationId: orgBId,
            name: "Sneaky Branch",
            code: "SNK",
            slug: `sneaky-${suffix}`,
          })
        ).status,
        403,
      );

      // 4. Account creation, role-scope rejection, and immediate suspension session revocation
      const branchHeadRole = branchACreate.data.systemRoles.find((r) => r.name === "Branch Head");
      assert.ok(branchHeadRole);

      // Trying to assign Org Owner role to a Branch account must be rejected (422)
      const mismatchedRoleRes = await orgAClient.request("POST", "/api/v1/accounts", {
        fullName: `Chinedu Eze ${suffix}`,
        scopeType: "BRANCH",
        branchId: branchAId,
        password: "BranchHeadTemp#123",
        roleIds: [orgAOwnerRoleId],
      });
      assert.equal(mismatchedRoleRes.status, 422);

      const branchHeadCreate = await orgAClient.request("POST", "/api/v1/accounts", {
        fullName: `Chinedu Eze ${suffix}`,
        scopeType: "BRANCH",
        branchId: branchAId,
        password: "BranchHeadTemp#123",
        roleIds: [branchHeadRole.id],
      });
      assert.equal(branchHeadCreate.status, 201);
      const branchHeadAccId = branchHeadCreate.data.account.id;
      const branchHeadUsername = branchHeadCreate.data.account.username;

      const branchClient = new HttpSessionClient(baseUrl);
      assert.equal(
        (
          await branchClient.request("POST", "/api/v1/auth/login", {
            username: branchHeadUsername,
            password: "BranchHeadTemp#123",
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await branchClient.request("POST", "/api/v1/auth/change-password", {
            currentPassword: "BranchHeadTemp#123",
            newPassword: "BranchHeadFinal#999",
          })
        ).status,
        200,
      );

      // Branch Head updates own settings but cannot access Org or other Branch
      const updateSettings = await branchClient.request(
        "PUT",
        `/api/v1/branches/${branchAId}/settings`,
        { cumulativeVisibilityMode: "MANUAL_RELEASE" },
      );
      assert.equal(updateSettings.status, 200);
      assert.equal(updateSettings.data.settings.cumulativeVisibilityMode, "MANUAL_RELEASE");
      assert.equal((await branchClient.request("GET", "/api/v1/organizations")).status, 403);
      assert.equal((await branchClient.request("GET", `/api/v1/branches/${branchBId}`)).status, 403);

      // No wildcard multi-level branch subdomain on platform domain; branch domains use custom domains
      const wildcardSubLookup = await new HttpSessionClient(baseUrl).request(
        "GET",
        "/api/v1/tenant-context",
        undefined,
        { headers: { "x-forwarded-host": `lekki-${suffix}.${orgASlug}.bolxolve.com` } },
      );
      assert.equal(wildcardSubLookup.status, 200);
      assert.equal(wildcardSubLookup.data.mode, "PLATFORM");
      assert.equal(wildcardSubLookup.data.organizationId, null);

      // Org Owner can view domains read-only (200) but cannot mutate them (403)
      const orgOwnerDomRead = await orgAClient.request(
        "GET",
        `/api/v1/organizations/${orgAId}/domains`,
      );
      assert.equal(orgOwnerDomRead.status, 200);
      assert.equal(orgOwnerDomRead.data.defaultSubdomain, `${orgASlug}.bolxolve.com`);
      assert.equal(orgOwnerDomRead.data.branchSubdomains, undefined);

      const orgOwnerDomCreate = await orgAClient.request(
        "POST",
        `/api/v1/organizations/${orgAId}/domains`,
        { hostname: `owner-denied-${suffix}.school.edu.ng` },
      );
      assert.equal(orgOwnerDomCreate.status, 403);

      // Super Admin connects a branch-dedicated custom subdomain on the school's own domain
      const branchCustomHost = `lekki-${suffix}.greenfield.edu.ng`;
      const regBranchDom = await platClient.request(
        "POST",
        `/api/v1/organizations/${orgAId}/domains`,
        { hostname: branchCustomHost, branchId: branchAId },
      );
      assert.equal(regBranchDom.status, 201);
      const verBranchDom = await platClient.request(
        "POST",
        `/api/v1/organizations/${orgAId}/domains/${regBranchDom.data.domain.id}/verify`,
        { verificationToken: regBranchDom.data.dnsInstructions.txtValue },
      );
      assert.equal(verBranchDom.status, 200);

      const branchSubLookup = await new HttpSessionClient(baseUrl).request(
        "GET",
        "/api/v1/tenant-context",
        undefined,
        { headers: { "x-forwarded-host": branchCustomHost } },
      );
      assert.equal(branchSubLookup.status, 200);
      assert.equal(branchSubLookup.data.mode, "BRANCH");
      assert.equal(branchSubLookup.data.organizationId, orgAId);
      assert.equal(branchSubLookup.data.branchId, branchAId);

      // Host-based login enforcement: Platform Super Admin rejected on Org A host (403)
      const crossTenantPlatLogin = await new HttpSessionClient(baseUrl).request(
        "POST",
        "/api/v1/auth/login",
        { username: platformUsername, password: platformPass },
        { headers: { "x-forwarded-host": `${orgASlug}.bolxolve.com` } },
      );
      assert.equal(crossTenantPlatLogin.status, 403);

      // Branch Head succeeds on assigned branch custom subdomain, rejected on Org B host
      const branchOnOwnSub = await new HttpSessionClient(baseUrl).request(
        "POST",
        "/api/v1/auth/login",
        { username: branchHeadUsername, password: "BranchHeadFinal#999" },
        { headers: { "x-forwarded-host": branchCustomHost } },
      );
      assert.equal(branchOnOwnSub.status, 200);

      const branchOnWrongOrgHost = await new HttpSessionClient(baseUrl).request(
        "POST",
        "/api/v1/auth/login",
        { username: branchHeadUsername, password: "BranchHeadFinal#999" },
        { headers: { "x-forwarded-host": `${orgBSlug}.bolxolve.com` } },
      );
      assert.equal(branchOnWrongOrgHost.status, 403);

      // Active session middleware must also enforce host-to-tenant and host-to-branch binding (403)
      const platSessionOnOrgA = await platClient.request("GET", "/api/v1/auth/me", undefined, {
        headers: { "x-forwarded-host": `${orgASlug}.bolxolve.com` },
      });
      assert.equal(platSessionOnOrgA.status, 403);

      const branchSessionOnOrgB = await branchClient.request("GET", "/api/v1/auth/me", undefined, {
        headers: { "x-forwarded-host": `${orgBSlug}.bolxolve.com` },
      });
      assert.equal(branchSessionOnOrgB.status, 403);

      const orgASecondBranchCreate = await orgAClient.request("POST", "/api/v1/branches", {
        name: "Ikoyi Campus",
        code: "IKOYI",
        slug: `ikoyi-${suffix}`,
      });
      assert.equal(orgASecondBranchCreate.status, 201);
      const ikoyiBranchId = orgASecondBranchCreate.data.branch.id;
      const ikoyiCustomHost = `ikoyi-${suffix}.greenfield.edu.ng`;
      const regIkoyiDom = await platClient.request(
        "POST",
        `/api/v1/organizations/${orgAId}/domains`,
        { hostname: ikoyiCustomHost, branchId: ikoyiBranchId },
      );
      assert.equal(regIkoyiDom.status, 201);
      await platClient.request(
        "POST",
        `/api/v1/organizations/${orgAId}/domains/${regIkoyiDom.data.domain.id}/verify`,
        { verificationToken: regIkoyiDom.data.dnsInstructions.txtValue },
      );

      // Branch A user cannot sign in OR use active session on Ikoyi branch's domain
      const branchAOnBranchBLogin = await new HttpSessionClient(baseUrl).request(
        "POST",
        "/api/v1/auth/login",
        { username: branchHeadUsername, password: "BranchHeadFinal#999" },
        { headers: { "x-forwarded-host": ikoyiCustomHost } },
      );
      assert.equal(branchAOnBranchBLogin.status, 403);

      const branchAOnBranchBSession = await branchClient.request(
        "GET",
        "/api/v1/auth/me",
        undefined,
        { headers: { "x-forwarded-host": ikoyiCustomHost } },
      );
      assert.equal(branchAOnBranchBSession.status, 403);

      // Suspend Branch Head -> active session immediately revoked
      const suspendRes = await orgAClient.request(
        "PATCH",
        `/api/v1/accounts/${branchHeadAccId}/status`,
        { status: "SUSPENDED" },
      );
      assert.equal(suspendRes.status, 200);

      assert.equal((await branchClient.request("GET", "/api/v1/auth/me")).status, 401);
      assert.equal(
        (
          await new HttpSessionClient(baseUrl).request("POST", "/api/v1/auth/login", {
            username: branchHeadUsername,
            password: "BranchHeadFinal#999",
          })
        ).status,
        403,
      );
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await prisma.authSession.deleteMany({
        where: { account: { username: { contains: suffix } } },
      });
      await disconnectPrisma();
    }
  },
);
