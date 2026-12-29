import "dotenv/config";
import { randomBytes, scrypt } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client.js";

const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("Set DIRECT_URL or DATABASE_URL before bootstrapping the Super Admin.");
}

const rawUsername = process.env.SUPER_ADMIN_USERNAME?.trim().toLowerCase();
const rawPassword = process.env.SUPER_ADMIN_PASSWORD ?? "";
const rawEmail = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase() || null;
const rawFullName = process.env.SUPER_ADMIN_NAME?.trim() || "Platform Super Admin";
const platformName = process.env.PLATFORM_NAME?.trim() || "Elimstac";
const platformBaseDomain = process.env.PLATFORM_BASE_DOMAIN?.trim().toLowerCase() || "";
const supportEmail = process.env.PLATFORM_SUPPORT_EMAIL?.trim().toLowerCase() || null;

if (!rawUsername || !/^[a-z0-9._-]{3,50}$/.test(rawUsername)) {
  throw new Error(
    "Set SUPER_ADMIN_USERNAME (3-50 lowercase alphanumeric/dot/underscore/hyphen characters).",
  );
}
if (rawPassword.length < 10) {
  throw new Error("Set SUPER_ADMIN_PASSWORD with at least 10 characters.");
}

function hashPasswordScrypt(plainPassword: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = randomBytes(16).toString("hex");
    scrypt(plainPassword, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derived) => {
      if (err) return reject(err);
      resolve(`$scrypt$N=16384,r=8,p=1$${salt}$${derived.toString("hex")}`);
    });
  });
}

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

try {
  // 1. Ensure Platform Super Admin system role exists and has every platform.* permission
  let superAdminRole = await prisma.role.findFirst({
    where: {
      scopeType: "PLATFORM",
      isSystemRole: true,
      name: "Platform Super Admin",
      organizationId: null,
      branchId: null,
    },
  });

  if (!superAdminRole) {
    superAdminRole = await prisma.role.create({
      data: {
        name: "Platform Super Admin",
        scopeType: "PLATFORM",
        isSystemRole: true,
        organizationId: null,
        branchId: null,
      },
    });
  }

  const platformPerms = await prisma.permission.findMany({
    where: { key: { startsWith: "platform." } },
    select: { id: true },
  });
  if (platformPerms.length === 0) {
    throw new Error("No platform permissions found. Run `npm run db:seed` first.");
  }

  for (const perm of platformPerms) {
    await prisma.rolePermission.upsert({
      where: {
        roleId_permissionId: { roleId: superAdminRole.id, permissionId: perm.id },
      },
      update: {},
      create: { roleId: superAdminRole.id, permissionId: perm.id },
    });
  }

  // 2. Ensure initial PlatformConfig row exists without touching customized fields if present
  const existingConfig = await prisma.platformConfig.findFirst();
  if (!existingConfig) {
    await prisma.platformConfig.create({
      data: {
        platformName,
        platformBaseDomain,
        supportEmail,
        defaultCurrencyCode: "NGN",
        defaultOrganizationStatus: "ACTIVE",
        allowCustomDomains: true,
        maintenanceMode: false,
        requireBranchApprovalDefault: true,
        defaultResultEntryMode: "SUBJECT_TEACHER",
        notificationEmailEnabled: false,
      },
    });
  }

  // 3. Upsert the Super Admin account strictly (no organizations or demo schools)
  const passwordHash = await hashPasswordScrypt(rawPassword);
  const existingAccount = await prisma.userAccount.findUnique({
    where: { username: rawUsername },
  });

  const adminAccount = existingAccount
    ? await prisma.userAccount.update({
        where: { id: existingAccount.id },
        data: {
          fullName: rawFullName,
          email: rawEmail,
          passwordHash,
          scopeType: "PLATFORM",
          organizationId: null,
          branchId: null,
          status: "ACTIVE",
          mustChangePassword: false,
        },
      })
    : await prisma.userAccount.create({
        data: {
          username: rawUsername,
          fullName: rawFullName,
          email: rawEmail,
          passwordHash,
          scopeType: "PLATFORM",
          organizationId: null,
          branchId: null,
          status: "ACTIVE",
          mustChangePassword: false,
        },
      });

  const existingRoleAssignment = await prisma.accountRole.findFirst({
    where: {
      accountId: adminAccount.id,
      roleId: superAdminRole.id,
    },
  });
  if (!existingRoleAssignment) {
    await prisma.accountRole.create({
      data: {
        accountId: adminAccount.id,
        roleId: superAdminRole.id,
      },
    });
  }

  process.stdout.write(
    `Bootstrapped Platform Super Admin "${adminAccount.username}" (${platformPerms.length} platform permissions) without seeding any organizations.\n`,
  );
} finally {
  await prisma.$disconnect();
}
