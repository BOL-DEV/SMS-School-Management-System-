/**
 * Canonical platform permission keys matching database/prisma/seed/permissions.ts
 * and Working Spec v2.4 Section 51.1.
 */
export const PERMISSIONS = {
  PLATFORM_OVERVIEW_VIEW: "platform.overview.view",
  PLATFORM_ORGANIZATIONS_VIEW: "platform.organizations.view",
  PLATFORM_ORGANIZATIONS_MANAGE: "platform.organizations.manage",
  PLATFORM_BILLING_VIEW: "platform.billing.view",
  PLATFORM_BILLING_MANAGE: "platform.billing.manage",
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

export interface ScopedPermissionDefinition {
  key: PermissionKey;
  label: string;
  description: string;
  group: string;
}

export const PLATFORM_PERMISSION_DEFINITIONS: ScopedPermissionDefinition[] = [
  {
    key: PERMISSIONS.PLATFORM_OVERVIEW_VIEW,
    label: "Overview & Global Search",
    description: "View platform overview metrics and search across organizations and branches",
    group: "Platform Overview",
  },
  {
    key: PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW,
    label: "View Organizations & Branches",
    description: "View school organizations, branches, user directory, academics and activity",
    group: "Organizations",
  },
  {
    key: PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
    label: "Manage Organizations & Branches",
    description: "Create, update, activate or suspend organizations, branches, admins and academics",
    group: "Organizations",
  },
  {
    key: PERMISSIONS.PLATFORM_BILLING_VIEW,
    label: "View Billing & Revenue",
    description: "View platform revenue, standard term rate, organization billing and invoices",
    group: "Billing & Pricing",
  },
  {
    key: PERMISSIONS.PLATFORM_BILLING_MANAGE,
    label: "Manage Pricing, Credits & Payments",
    description: "Configure standard term rates, private org rates, manual credits and payments",
    group: "Billing & Pricing",
  },
  {
    key: PERMISSIONS.PLATFORM_DOMAINS_MANAGE,
    label: "Manage Organization Domains",
    description: "Configure, verify and activate organization custom domains",
    group: "Domains",
  },
  {
    key: PERMISSIONS.PLATFORM_CONFIG_MANAGE,
    label: "Manage Platform Configuration",
    description: "View and update platform-wide branding, onboarding defaults and feature flags",
    group: "Configuration",
  },
  {
    key: PERMISSIONS.PLATFORM_AUDIT_VIEW,
    label: "View Security & Audit",
    description: "View platform audit logs, security events and failed sign-in attempts",
    group: "Security",
  },
  {
    key: PERMISSIONS.PLATFORM_ADMINS_MANAGE,
    label: "Manage Platform Administrators",
    description: "Create, edit permissions, suspend and reset passwords for BOLXOLVE admins",
    group: "Administrators",
  },
];

export const ORGANIZATION_ADMIN_PERMISSION_DEFINITIONS: ScopedPermissionDefinition[] = [
  {
    key: PERMISSIONS.ORGANIZATION_VIEW,
    label: "View Organization",
    description: "View organization profile and overview",
    group: "Organization",
  },
  {
    key: PERMISSIONS.ORGANIZATION_UPDATE,
    label: "Update Organization",
    description: "Update organization profile settings",
    group: "Organization",
  },
  {
    key: PERMISSIONS.BRANCHES_VIEW,
    label: "View Branches",
    description: "View branches belonging to the organization",
    group: "Branches",
  },
  {
    key: PERMISSIONS.BRANCHES_CREATE,
    label: "Create Branches",
    description: "Provision new school branches",
    group: "Branches",
  },
  {
    key: PERMISSIONS.BRANCHES_UPDATE,
    label: "Update Branches",
    description: "Edit branch details and status",
    group: "Branches",
  },
  {
    key: PERMISSIONS.BRANCHES_ARCHIVE,
    label: "Archive / Suspend Branches",
    description: "Suspend or archive branches",
    group: "Branches",
  },
  {
    key: PERMISSIONS.BRANCH_SETTINGS_MANAGE,
    label: "Manage Branch Settings",
    description: "Configure branch result-entry, approval, cumulative and annual policies",
    group: "Branches",
  },
  {
    key: PERMISSIONS.ACCOUNTS_VIEW,
    label: "View User Accounts",
    description: "View organization and branch staff accounts",
    group: "People & Access",
  },
  {
    key: PERMISSIONS.ACCOUNTS_CREATE,
    label: "Create User Accounts",
    description: "Create organization or branch administrative accounts",
    group: "People & Access",
  },
  {
    key: PERMISSIONS.ACCOUNTS_UPDATE,
    label: "Edit Accounts & Passwords",
    description: "Edit user profile details and reset account passwords",
    group: "People & Access",
  },
  {
    key: PERMISSIONS.ACCOUNTS_SUSPEND,
    label: "Suspend / Activate Accounts",
    description: "Suspend or reactivate organization and branch accounts",
    group: "People & Access",
  },
  {
    key: PERMISSIONS.ROLES_MANAGE,
    label: "Manage User Permissions",
    description: "Edit roles and permission sets on organization or branch staff",
    group: "People & Access",
  },
  {
    key: PERMISSIONS.STUDENTS_VIEW,
    label: "View Students",
    description: "View student records across branches",
    group: "Branch Operations",
  },
  {
    key: PERMISSIONS.STUDENTS_CREATE,
    label: "Register Students",
    description: "Register student records inside organization branches",
    group: "Branch Operations",
  },
  {
    key: PERMISSIONS.STUDENTS_UPDATE,
    label: "Update Students",
    description: "Edit student profiles and transfer placements within branches",
    group: "Branch Operations",
  },
  {
    key: PERMISSIONS.STUDENTS_ENROLL,
    label: "Enroll & Place Students",
    description: "Enroll students into academic sessions and classes",
    group: "Branch Operations",
  },
  {
    key: PERMISSIONS.TEACHERS_VIEW,
    label: "View Teachers",
    description: "View teacher records across branches",
    group: "Branch Operations",
  },
  {
    key: PERMISSIONS.TEACHERS_CREATE,
    label: "Create Teachers",
    description: "Provision teacher profiles and accounts in branches",
    group: "Branch Operations",
  },
  {
    key: PERMISSIONS.TEACHERS_ASSIGN,
    label: "Assign Teachers",
    description: "Assign or end Class Teacher and Subject Teacher responsibilities",
    group: "Branch Operations",
  },
  {
    key: PERMISSIONS.ACADEMICS_MANAGE,
    label: "Manage Sessions, Terms & Classes",
    description: "Create and manage branch academic sessions, terms and classes",
    group: "Branch Operations",
  },
  {
    key: PERMISSIONS.SUBJECTS_MANAGE,
    label: "Manage Subjects & Class Offerings",
    description: "Add or remove subjects offered under branch classes",
    group: "Branch Operations",
  },
  {
    key: PERMISSIONS.PORTAL_MANAGE,
    label: "Manage Student Portal Accounts",
    description: "Provision student portal logins within organization branches",
    group: "Branch Operations",
  },
  {
    key: PERMISSIONS.RESULTS_VIEW,
    label: "View Results",
    description: "View term, cumulative and annual results across branches",
    group: "Academic Visibility",
  },
  {
    key: PERMISSIONS.REPORTS_VIEW,
    label: "View Report Cards",
    description: "View generated report cards across branches",
    group: "Academic Visibility",
  },
  {
    key: PERMISSIONS.SUBSCRIPTION_VIEW,
    label: "View Term Billing",
    description: "View consolidated term charges, student counts and balances",
    group: "Billing & Invoices",
  },
  {
    key: PERMISSIONS.SUBSCRIPTION_MANAGE,
    label: "Manage Payments",
    description: "Initiate billing payments for the organization",
    group: "Billing & Invoices",
  },
  {
    key: PERMISSIONS.BILLING_PROFILE_VIEW,
    label: "View Billing Profile",
    description: "View organization billing contact and tax details",
    group: "Billing & Invoices",
  },
  {
    key: PERMISSIONS.BILLING_PROFILE_UPDATE,
    label: "Update Billing Profile",
    description: "Update organization billing contact and address",
    group: "Billing & Invoices",
  },
  {
    key: PERMISSIONS.INVOICES_VIEW,
    label: "View & Issue Invoices",
    description: "View, download and issue organization billing invoice snapshots",
    group: "Billing & Invoices",
  },
  {
    key: PERMISSIONS.DOMAINS_VIEW,
    label: "View Domains",
    description: "View organization custom domains",
    group: "Domains",
  },
  {
    key: PERMISSIONS.DOMAINS_MANAGE,
    label: "Manage Domains",
    description: "Configure and verify organization custom domains",
    group: "Domains",
  },
  {
    key: PERMISSIONS.NOTIFICATIONS_VIEW,
    label: "View Notifications",
    description: "View in-app notifications",
    group: "Notifications",
  },
  {
    key: PERMISSIONS.NOTIFICATIONS_MANAGE,
    label: "Manage Notifications",
    description: "Mark notifications as read",
    group: "Notifications",
  },
];

export const BRANCH_ADMIN_PERMISSION_DEFINITIONS: ScopedPermissionDefinition[] = [
  {
    key: PERMISSIONS.BRANCHES_VIEW,
    label: "View Branch Profile",
    description: "View branch profile and overview",
    group: "Branch",
  },
  {
    key: PERMISSIONS.BRANCHES_UPDATE,
    label: "Update Branch Profile",
    description: "Update branch name, contact and profile details",
    group: "Branch",
  },
  {
    key: PERMISSIONS.BRANCH_SETTINGS_MANAGE,
    label: "Manage Branch Settings",
    description: "Configure result-entry mode, approval gate and cumulative policies",
    group: "Branch",
  },
  {
    key: PERMISSIONS.ACCOUNTS_VIEW,
    label: "View Branch Accounts",
    description: "View branch administrators and staff accounts",
    group: "Administrators",
  },
  {
    key: PERMISSIONS.ACCOUNTS_CREATE,
    label: "Create Branch Accounts",
    description: "Create branch administrator accounts",
    group: "Administrators",
  },
  {
    key: PERMISSIONS.ACCOUNTS_UPDATE,
    label: "Edit Accounts & Passwords",
    description: "Edit branch user details and reset passwords",
    group: "Administrators",
  },
  {
    key: PERMISSIONS.ACCOUNTS_SUSPEND,
    label: "Suspend / Activate Accounts",
    description: "Suspend or reactivate branch user accounts",
    group: "Administrators",
  },
  {
    key: PERMISSIONS.ROLES_MANAGE,
    label: "Manage User Permissions",
    description: "Edit branch administrator roles and permissions",
    group: "Administrators",
  },
  {
    key: PERMISSIONS.STUDENTS_VIEW,
    label: "View Students",
    description: "View branch student directory and enrollments",
    group: "Students",
  },
  {
    key: PERMISSIONS.STUDENTS_CREATE,
    label: "Register Students",
    description: "Register new student records",
    group: "Students",
  },
  {
    key: PERMISSIONS.STUDENTS_UPDATE,
    label: "Update Students",
    description: "Edit student profiles and enrollment status",
    group: "Students",
  },
  {
    key: PERMISSIONS.STUDENTS_ENROLL,
    label: "Enroll & Place Students",
    description: "Enroll students into academic sessions and class placements",
    group: "Students",
  },
  {
    key: PERMISSIONS.TEACHERS_VIEW,
    label: "View Teachers",
    description: "View branch teacher records and assignments",
    group: "Teachers",
  },
  {
    key: PERMISSIONS.TEACHERS_CREATE,
    label: "Create Teachers",
    description: "Create teacher profiles and staff accounts",
    group: "Teachers",
  },
  {
    key: PERMISSIONS.TEACHERS_ASSIGN,
    label: "Assign Classes & Subjects",
    description: "Assign or end class-teacher and subject-teacher duties",
    group: "Teachers",
  },
  {
    key: PERMISSIONS.ACADEMICS_MANAGE,
    label: "Manage Sessions, Terms & Classes",
    description: "Create, edit and activate sessions, terms and classes",
    group: "Academics",
  },
  {
    key: PERMISSIONS.SUBJECTS_MANAGE,
    label: "Manage Subjects",
    description: "Add or remove subjects offered under classes",
    group: "Academics",
  },
  {
    key: PERMISSIONS.GRADING_SCALE_MANAGE,
    label: "Manage Grading Scales",
    description: "Configure grading scales and grade bands",
    group: "Assessments & Results",
  },
  {
    key: PERMISSIONS.ASSESSMENT_CONFIGURE,
    label: "Configure Assessments",
    description: "Configure CA/Exam assessment structures and weights",
    group: "Assessments & Results",
  },
  {
    key: PERMISSIONS.RESULTS_VIEW,
    label: "View Results",
    description: "View term, cumulative and annual results",
    group: "Assessments & Results",
  },
  {
    key: PERMISSIONS.RESULTS_APPROVE,
    label: "Approve Results",
    description: "Approve submitted result sheets",
    group: "Assessments & Results",
  },
  {
    key: PERMISSIONS.RESULTS_PUBLISH,
    label: "Publish Results",
    description: "Publish approved results to records and portal",
    group: "Assessments & Results",
  },
  {
    key: PERMISSIONS.RESULTS_CORRECT,
    label: "Reopen & Correct Results",
    description: "Reopen and correct published results with audit reason",
    group: "Assessments & Results",
  },
  {
    key: PERMISSIONS.RESULTS_RESOLVE_EXCEPTION,
    label: "Resolve Score Exceptions",
    description: "Resolve ABSENT or MISSING result entries with audit reason",
    group: "Assessments & Results",
  },
  {
    key: PERMISSIONS.RESULTS_ANNUAL_FINALIZE,
    label: "Finalize Annual Results",
    description: "Finalize, recalculate or revoke annual cumulative results",
    group: "Assessments & Results",
  },
  {
    key: PERMISSIONS.REPORTS_VIEW,
    label: "View Report Cards",
    description: "View generated student report cards",
    group: "Reports & Portal",
  },
  {
    key: PERMISSIONS.REPORTS_MANAGE_TEMPLATES,
    label: "Manage Report Templates",
    description: "Create and edit report card templates",
    group: "Reports & Portal",
  },
  {
    key: PERMISSIONS.REPORTS_ACTIVATE_TEMPLATES,
    label: "Activate Report Templates",
    description: "Activate or retire report card template versions",
    group: "Reports & Portal",
  },
  {
    key: PERMISSIONS.REPORTS_COMMENTS_MANAGE,
    label: "Manage Report Comments",
    description: "Create and update Principal/Teacher report card comments",
    group: "Reports & Portal",
  },
  {
    key: PERMISSIONS.REPORTS_GENERATE,
    label: "Generate Report Cards",
    description: "Generate signed PDF report cards",
    group: "Reports & Portal",
  },
  {
    key: PERMISSIONS.REPORTS_PUBLISH,
    label: "Publish Report Cards",
    description: "Publish report cards to student portal",
    group: "Reports & Portal",
  },
  {
    key: PERMISSIONS.REPORTS_REVOKE,
    label: "Revoke Report Cards",
    description: "Revoke published report cards with mandatory reason",
    group: "Reports & Portal",
  },
  {
    key: PERMISSIONS.PORTAL_MANAGE,
    label: "Manage Student Portal",
    description: "Provision and manage student portal accounts",
    group: "Reports & Portal",
  },
  {
    key: PERMISSIONS.NOTIFICATIONS_VIEW,
    label: "View Notifications",
    description: "View in-app notifications",
    group: "Notifications",
  },
  {
    key: PERMISSIONS.NOTIFICATIONS_MANAGE,
    label: "Manage Notifications",
    description: "Mark notifications as read",
    group: "Notifications",
  },
];
