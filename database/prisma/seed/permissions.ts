import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client.js";

const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("Set DIRECT_URL or DATABASE_URL before running the permission seed.");
}

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

const permissions = [
  ["platform.overview.view", "View platform overview metrics and global search across organizations and branches", "platform"],
  ["platform.organizations.view", "View platform school organizations, branches, user directory and activity", "platform"],
  ["platform.organizations.manage", "Create, edit, activate and suspend organizations, branches, admins and academics", "platform"],
  ["platform.billing.view", "View platform revenue, standard term rates, organization billing and invoices", "platform"],
  ["platform.billing.manage", "Configure standard term rates, private org rates, manual credits and payments", "platform"],
  ["platform.domains.manage", "Configure, verify and activate organization custom domains", "platform"],
  ["platform.audit.view", "View platform audit logs, security events and failed sign-in attempts", "platform"],
  ["platform.config.manage", "Manage platform-wide configuration, defaults and feature flags", "platform"],
  ["platform.admins.manage", "Create, edit permissions, suspend and reset passwords for BOLXOLVE admins", "platform"],
  ["organization.view", "View organization details", "organization"],
  ["organization.update", "Update organization details", "organization"],
  ["branches.view", "View branches", "branches"],
  ["branches.create", "Create branches", "branches"],
  ["branches.update", "Update branch details", "branches"],
  ["branches.archive", "Archive branches", "branches"],
  ["accounts.view", "View user accounts", "accounts"],
  ["accounts.create", "Create user accounts", "accounts"],
  ["accounts.update", "Update user accounts", "accounts"],
  ["accounts.suspend", "Suspend user accounts", "accounts"],
  ["roles.manage", "Manage roles and permissions", "access-control"],
  ["students.view", "View student records", "students"],
  ["students.create", "Create student records", "students"],
  ["students.update", "Update student records", "students"],
  ["students.enroll", "Enroll students in an academic session", "students"],
  ["students.promote", "Promote students from an assigned class", "students"],
  ["teachers.view", "View teacher records", "teachers"],
  ["teachers.create", "Create teacher records", "teachers"],
  ["teachers.assign", "Create and end teacher assignments", "teachers"],
  ["teaching-requests.submit", "Submit subject-teaching requests", "teachers"],
  ["teaching-requests.review", "Review subject-teaching requests", "teachers"],
  ["academics.manage", "Manage academic sessions, terms and classes", "academics"],
  ["subjects.manage", "Manage subjects and class-subject offerings", "academics"],
  ["branch_settings.manage", "Configure branch result-entry, approval and cumulative policies", "results"],
  ["grading_scale.manage", "Create and manage grading scales and grade bands", "results"],
  ["assessment.configure", "Configure assessment structures and components", "results"],
  ["results.view", "View result sheets and published results", "results"],
  ["results.enter", "Enter scores for an authorized assignment", "results"],
  ["results.submit", "Submit a result sheet", "results"],
  ["results.sync_roster", "Synchronize result-sheet roster after mid-term placement changes", "results"],
  ["results.review", "Review a submitted result sheet", "results"],
  ["results.approve", "Approve results at branch level", "results"],
  ["results.publish", "Publish approved results", "results"],
  ["results.correct", "Reopen and correct published results", "results"],
  ["results.resolve_exception", "Resolve ABSENT or MISSING entries with audit reason", "results"],
  ["results.annual.finalize", "Finalize, recalculate or revoke annual academic results", "results"],
  ["reports.view", "View report cards", "reports"],
  ["reports.manage-templates", "Create and edit draft report-card templates", "reports"],
  ["reports.activate-templates", "Activate or retire report-card template versions", "reports"],
  ["reports.comments.manage", "Create and update report-card comments", "reports"],
  ["reports.generate", "Generate report cards", "reports"],
  ["reports.publish", "Publish report cards", "reports"],
  ["reports.revoke", "Revoke issued report cards with mandatory reason", "reports"],
  ["reports.signature.manage", "Authorize signing official branch report cards (single signatory per branch)", "reports"],
  ["portal.manage", "Manage student portal access and settings", "portal"],
  ["portal.self_access", "Access own published student portal results and report cards", "portal"],
  ["subscription.view", "View subscription and billing details", "billing"],
  ["subscription.manage", "Manage subscription and billing details", "billing"],
  ["billing_profile.view", "View organization billing profile", "billing"],
  ["billing_profile.update", "Update organization billing profile", "billing"],
  ["invoices.view", "View and download organization billing invoices", "billing"],
  ["domains.view", "View organization custom domains", "domains"],
  ["domains.manage", "Manage organization custom domains", "domains"],
  ["notifications.view", "View own in-app notifications", "notifications"],
  ["notifications.manage", "Mark own notifications as read", "notifications"],
] as const;

const obsoletePermissionKeys = [
  "platform.plans.view",
  "platform.plans.manage",
  "platform.subscriptions.view",
  "platform.subscriptions.manage",
];

try {
  for (const [key, description, module] of permissions) {
    await prisma.permission.upsert({
      where: { key },
      update: { description, module },
      create: { key, description, module },
    });
  }

  await prisma.permission.deleteMany({
    where: { key: { in: obsoletePermissionKeys } },
  });

  // Ensure existing Platform Super Admin system role stays synced with all current platform.* keys
  const superAdminRole = await prisma.role.findFirst({
    where: { scopeType: "PLATFORM", isSystemRole: true, name: "Platform Super Admin" },
  });
  if (superAdminRole) {
    const allPlatformPerms = await prisma.permission.findMany({
      where: { key: { startsWith: "platform." } },
      select: { id: true },
    });
    for (const perm of allPlatformPerms) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: superAdminRole.id, permissionId: perm.id } },
        update: {},
        create: { roleId: superAdminRole.id, permissionId: perm.id },
      });
    }
  }

  process.stdout.write(`Seeded ${permissions.length} permission definitions.\n`);
} finally {
  await prisma.$disconnect();
}
