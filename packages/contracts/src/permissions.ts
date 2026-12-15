/**
 * Canonical platform permission keys matching database/prisma/seed/permissions.ts
 * and Working Spec v2.4 Section 51.1.
 */
export const PERMISSIONS = {
  PLATFORM_ORGANIZATIONS_VIEW: "platform.organizations.view",
  PLATFORM_ORGANIZATIONS_MANAGE: "platform.organizations.manage",
  PLATFORM_PLANS_VIEW: "platform.plans.view",
  PLATFORM_PLANS_MANAGE: "platform.plans.manage",
  PLATFORM_SUBSCRIPTIONS_VIEW: "platform.subscriptions.view",
  PLATFORM_SUBSCRIPTIONS_MANAGE: "platform.subscriptions.manage",
  PLATFORM_DOMAINS_MANAGE: "platform.domains.manage",
  PLATFORM_AUDIT_VIEW: "platform.audit.view",
  PLATFORM_CONFIG_MANAGE: "platform.config.manage",
  PLATFORM_ADMINS_MANAGE: "platform.admins.manage",

  ORGANIZATION_VIEW: "organization.view",
  ORGANIZATION_UPDATE: "organization.update",
  BRANCHES_VIEW: "branches.view",
  BRANCHES_CREATE: "branches.create",
  BRANCHES_UPDATE: "branches.update",
  BRANCHES_ARCHIVE: "branches.archive",

  ACCOUNTS_VIEW: "accounts.view",
  ACCOUNTS_CREATE: "accounts.create",
  ACCOUNTS_UPDATE: "accounts.update",
  ACCOUNTS_SUSPEND: "accounts.suspend",
  ROLES_MANAGE: "roles.manage",

  STUDENTS_VIEW: "students.view",
  STUDENTS_CREATE: "students.create",
  STUDENTS_UPDATE: "students.update",
  STUDENTS_ENROLL: "students.enroll",
  STUDENTS_PROMOTE: "students.promote",

  TEACHERS_VIEW: "teachers.view",
  TEACHERS_CREATE: "teachers.create",
  TEACHERS_ASSIGN: "teachers.assign",
  TEACHING_REQUESTS_SUBMIT: "teaching-requests.submit",
  TEACHING_REQUESTS_REVIEW: "teaching-requests.review",

  ACADEMICS_MANAGE: "academics.manage",
  SUBJECTS_MANAGE: "subjects.manage",

  BRANCH_SETTINGS_MANAGE: "branch_settings.manage",
  GRADING_SCALE_MANAGE: "grading_scale.manage",
  ASSESSMENT_CONFIGURE: "assessment.configure",
  RESULTS_VIEW: "results.view",
  RESULTS_ENTER: "results.enter",
  RESULTS_SUBMIT: "results.submit",
  RESULTS_SYNC_ROSTER: "results.sync_roster",
  RESULTS_REVIEW: "results.review",
  RESULTS_APPROVE: "results.approve",
  RESULTS_PUBLISH: "results.publish",
  RESULTS_CORRECT: "results.correct",
  RESULTS_RESOLVE_EXCEPTION: "results.resolve_exception",
  RESULTS_ANNUAL_FINALIZE: "results.annual.finalize",

  REPORTS_VIEW: "reports.view",
  REPORTS_MANAGE_TEMPLATES: "reports.manage-templates",
  REPORTS_ACTIVATE_TEMPLATES: "reports.activate-templates",
  REPORTS_COMMENTS_MANAGE: "reports.comments.manage",
  REPORTS_GENERATE: "reports.generate",
  REPORTS_PUBLISH: "reports.publish",
  REPORTS_REVOKE: "reports.revoke",

  PORTAL_MANAGE: "portal.manage",
  PORTAL_SELF_ACCESS: "portal.self_access",

  SUBSCRIPTION_VIEW: "subscription.view",
  SUBSCRIPTION_MANAGE: "subscription.manage",
  BILLING_PROFILE_VIEW: "billing_profile.view",
  BILLING_PROFILE_UPDATE: "billing_profile.update",
  INVOICES_VIEW: "invoices.view",
  DOMAINS_VIEW: "domains.view",
  DOMAINS_MANAGE: "domains.manage",

  NOTIFICATIONS_VIEW: "notifications.view",
  NOTIFICATIONS_MANAGE: "notifications.manage",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];
