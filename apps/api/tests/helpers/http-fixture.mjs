import { randomUUID } from "node:crypto";
import { PERMISSIONS } from "@bolxolve/contracts";
import { getPrismaClient } from "@bolxolve/database";
import { createApp } from "../../dist/app.js";
import { hashPassword } from "../../dist/security/password.js";

export class HttpSessionClient {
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

export async function ensureAllPermissionsSeeded(prisma) {
  for (const key of Object.values(PERMISSIONS)) {
    const mod = key.split(".")[0] ?? "platform";
    await prisma.permission.upsert({
      where: { key },
      update: {},
      create: { key, module: mod, description: key },
    });
  }
}

export async function startEphemeralTestServer(databaseUrl) {
  process.env.DATABASE_URL = databaseUrl;
  const prisma = getPrismaClient(databaseUrl);
  await ensureAllPermissionsSeeded(prisma);

  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return { prisma, server, baseUrl };
}

export async function bootstrapTenantWorkspace(prisma, baseUrl, branchOptions = {}) {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
  const platformUsername = `plat.${suffix}`;
  const platformPass = "PlatPass#2026";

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

  const platformUser = await prisma.userAccount.create({
    data: {
      username: platformUsername,
      fullName: `Platform ${suffix}`,
      passwordHash: await hashPassword(platformPass),
      scopeType: "PLATFORM",
      status: "ACTIVE",
      mustChangePassword: false,
    },
  });
  await prisma.accountRole.create({
    data: { accountId: platformUser.id, roleId: platformRole.id },
  });

  const platClient = new HttpSessionClient(baseUrl);
  await platClient.request("POST", "/api/v1/auth/login", {
    username: platformUsername,
    password: platformPass,
  });

  const ownerTemp = "OwnerTemp#2026";
  const orgRes = await platClient.request("POST", "/api/v1/organizations", {
    name: `Academy ${suffix}`,
    slug: `academy-${suffix}`,
    ownerAccount: {
      fullName: `Owner ${suffix}`,
      temporaryPassword: ownerTemp,
    },
  });
  const orgId = orgRes.data.organization.id;
  const ownerUsername = orgRes.data.ownerAccount.username;

  const orgClient = new HttpSessionClient(baseUrl);
  await orgClient.request("POST", "/api/v1/auth/login", {
    username: ownerUsername,
    password: ownerTemp,
  });
  await orgClient.request("POST", "/api/v1/auth/change-password", {
    currentPassword: ownerTemp,
    newPassword: "OwnerStrong#2026",
  });

  const branchARes = await orgClient.request("POST", "/api/v1/branches", {
    name: `Branch A ${suffix}`,
    code: `A${suffix.slice(0, 6).toUpperCase()}`,
    slug: `branch-a-${suffix}`,
    resultEntryMode: branchOptions.resultEntryMode ?? "SUBJECT_TEACHER",
    approvalMode: branchOptions.approvalMode ?? "REQUIRES_APPROVAL",
  });

  const branchBRes = await orgClient.request("POST", "/api/v1/branches", {
    name: `Branch B ${suffix}`,
    code: `B${suffix.slice(0, 6).toUpperCase()}`,
    slug: `branch-b-${suffix}`,
  });

  const branchAId = branchARes.data.branch.id;
  const branchBId = branchBRes.data.branch.id;
  const branchARoles = new Map(branchARes.data.systemRoles.map((r) => [r.name, r.id]));

  const headTemp = "HeadTemp#2026";
  const headCreate = await orgClient.request("POST", "/api/v1/accounts", {
    fullName: `Head ${suffix}`,
    scopeType: "BRANCH",
    branchId: branchAId,
    roleIds: [branchARoles.get("Branch Head")],
    temporaryPassword: headTemp,
  });

  const branchHeadClient = new HttpSessionClient(baseUrl);
  await branchHeadClient.request("POST", "/api/v1/auth/login", {
    username: headCreate.data.account.username,
    password: headTemp,
  });
  await branchHeadClient.request("POST", "/api/v1/auth/change-password", {
    currentPassword: headTemp,
    newPassword: "HeadStrong#2026",
  });

  return {
    suffix,
    platClient,
    orgId,
    orgClient,
    branchAId,
    branchBId,
    branchARoles,
    branchHeadAccountId: headCreate.data.account.id,
    branchHeadClient,
  };
}
