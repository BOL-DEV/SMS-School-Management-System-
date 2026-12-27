export interface PlatformOrganizationSummary {
  id: string;
  name: string;
  slug: string;
  status: "SETUP" | "ACTIVE" | "SUSPENDED" | "ARCHIVED";
  country: string;
  timezone: string;
  logoUrl: string | null;
  _count: { branches: number; userAccounts: number };
  branches?: Array<{
    id: string;
    name: string;
    status: string;
    _count: { students: number; teacherProfiles: number; userAccounts: number };
  }>;
}

export interface PlatformOrganizationDetail {
  id: string;
  name: string;
  slug: string;
  status: "SETUP" | "ACTIVE" | "SUSPENDED" | "ARCHIVED";
  country: string;
  timezone: string;
  logoUrl: string | null;
  createdAt: string;
  branches: Array<{
    id: string;
    name: string;
    code: string;
    slug: string;
    status: string;
    address: string | null;
    phoneNumber: string | null;
    branchSettings: {
      resultEntryMode: string;
      approvalMode: string;
      cumulativeVisibilityMode: string;
      annualResultMode: string;
    } | null;
    studentPortalSettings: {
      portalEnabled: boolean;
      showPublishedResults: boolean;
      showPublishedReportCards: boolean;
      showHistoricalRecords: boolean;
    } | null;
    _count: {
      students: number;
      teacherProfiles: number;
      userAccounts: number;
      schoolClasses: number;
      academicSessions: number;
    };
  }>;
  userAccounts: Array<{
    id: string;
    username: string;
    fullName: string;
    email: string | null;
    phoneNumber: string | null;
    status: string;
    lastLoginAt: string | null;
    createdAt: string;
    accountRoles?: Array<{
      role: {
        id: string;
        name: string;
        scopeType: string;
        rolePermissions?: Array<{ permission: { key: string } }>;
      };
    }>;
  }>;
  billingProfile: {
    billingName: string;
    billingEmail: string | null;
    billingPhone: string | null;
    streetAddress: string | null;
    city: string | null;
    stateOrRegion: string | null;
    countryCode: string;
    taxIdentificationNumber: string | null;
  } | null;
}

export interface OrganizationControlAccount {
  id: string;
  username: string;
  fullName: string;
  email: string | null;
  phoneNumber: string | null;
  scopeType: "ORGANIZATION" | "BRANCH";
  organizationId: string | null;
  branchId: string | null;
  status: "PENDING_ACTIVATION" | "ACTIVE" | "SUSPENDED" | "LOCKED";
  lastLoginAt: string | null;
  createdAt: string;
  branch: { id: string; name: string; code: string; slug: string } | null;
  accountRoles: Array<{
    role: {
      id: string;
      name: string;
      scopeType: string;
      rolePermissions?: Array<{ permission: { key: string } }>;
    };
  }>;
  teacherProfile: {
    id: string;
    employeeNumber: string | null;
    employmentStatus: string;
  } | null;
  studentPortalAccount: {
    id: string;
    deactivatedAt: string | null;
    student: {
      id: string;
      firstName: string;
      lastName: string;
      admissionNumber: string;
    };
  } | null;
}

export interface OrganizationControlRole {
  id: string;
  name: string;
  scopeType: "ORGANIZATION" | "BRANCH";
  organizationId: string | null;
  branchId: string | null;
}

export interface OrganizationBranchControlDetail {
  branch: PlatformOrganizationDetail["branches"][number] & {
    organization?: { id: string; name: string; slug: string; status: string };
  };
  academicSessions: Array<{
    id: string;
    name: string;
    status: string;
    startDate: string;
    endDate: string;
    terms: Array<{
      id: string;
      name: string;
      sequenceNumber: number;
      startDate: string;
      endDate: string;
      isPromotionTerm: boolean;
      status: string;
    }>;
  }>;
  schoolClasses: Array<{
    id: string;
    name: string;
    code: string;
    displayOrder: number | null;
    arms: Array<{ id: string; name: string }>;
    classSubjects: Array<{
      id: string;
      subject: { id: string; name: string; code: string };
      academicSession: { id: string; name: string };
    }>;
  }>;
  subjects: Array<{
    id: string;
    name: string;
    code: string;
    description: string | null;
    classSubjects: Array<{
      id: string;
      schoolClass: { id: string; name: string; code: string };
      academicSession: { id: string; name: string };
    }>;
  }>;
  teachers: Array<{
    id: string;
    employeeNumber: string | null;
    employmentStatus: string;
    account: {
      id: string;
      username: string;
      fullName: string;
      email: string | null;
      phoneNumber: string | null;
      status: string;
    };
    classTeacherAssignments: Array<{
      id: string;
      schoolClass: { id: string; name: string };
      classArm: { id: string; name: string } | null;
    }>;
    teachingAssignments: Array<{
      id: string;
      classArm: { id: string; name: string } | null;
      classSubject: {
        schoolClass: { id: string; name: string };
        subject: { id: string; name: string; code: string };
      };
    }>;
  }>;
  students: Array<{
    id: string;
    admissionNumber: string;
    firstName: string;
    lastName: string;
    status: string;
    portalAccount: {
      id: string;
      account: {
        id: string;
        username: string;
        status: string;
      };
    } | null;
    enrollments: Array<{
      id: string;
      status: string;
      academicSession: { id: string; name: string };
      classPlacements: Array<{
        schoolClass: { id: string; name: string };
        classArm: { id: string; name: string } | null;
      }>;
    }>;
  }>;
  branchAccounts: Array<{
    id: string;
    username: string;
    fullName: string;
    email: string | null;
    phoneNumber: string | null;
    status: string;
    lastLoginAt: string | null;
    accountRoles: Array<{
      role: {
        id: string;
        name: string;
        scopeType: string;
        rolePermissions?: Array<{ permission: { key: string } }>;
      };
    }>;
    teacherProfile?: { id: string } | null;
    studentPortalAccount?: { id: string } | null;
  }>;
  resultManagementOverview: Array<{
    academicTermId: string;
    termLabel: string;
    status: string;
    sheetCount: number;
  }>;
  branchActivity: Array<{
    id: string;
    source: "PLATFORM_AUDIT" | "RESULT_WORKFLOW";
    action: string;
    summary: string;
    actorName: string;
    actorUsername: string | null;
    occurredAt: string;
  }>;
}

export interface PlatformOverviewDto {
  metrics: {
    totalOrganizations: number;
    activeOrganizations: number;
    setupOrganizations: number;
    suspendedOrganizations: number;
    archivedOrganizations: number;
    totalBranches: number;
    activeBranches: number;
    totalTeachers: number;
    totalStudents: number;
    activeStandardRateMinor: number | null;
    totalChargesMinor: number;
    totalCreditsMinor: number;
    totalPaymentsMinor: number;
    outstandingBalanceMinor: number;
  };
  attentionOrganizations: Array<{
    id: string;
    name: string;
    slug: string;
    status: string;
    branchCount: number;
    studentCount: number;
    outstandingBalanceMinor: number;
    reasons: string[];
  }>;
  recentOrganizations: Array<{
    id: string;
    name: string;
    slug: string;
    status: string;
    createdAt: string;
    ownerFullName: string | null;
    ownerUsername: string | null;
    branchCount: number;
    teacherCount: number;
    studentCount: number;
    outstandingBalanceMinor: number;
  }>;
  recentActivity: PlatformAuditEventDto[];
}

export interface PlatformConfigDto {
  id: string;
  platformName: string;
  supportEmail: string | null;
  platformBaseDomain: string;
  defaultCurrencyCode: string;
  defaultOrganizationStatus: "SETUP" | "ACTIVE";
  allowCustomDomains: boolean;
  maintenanceMode: boolean;
  requireBranchApprovalDefault: boolean;
  defaultResultEntryMode: "CLASS_TEACHER" | "SUBJECT_TEACHER";
  notificationEmailEnabled: boolean;
  updatedAt: string;
  updatedBy: { id: string; username: string; fullName: string } | null;
}

export interface PlatformAuditEventDto {
  id: string;
  actorAccountId: string | null;
  actorUsername: string | null;
  organizationId: string | null;
  branchId: string | null;
  actionType: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  targetType: string | null;
  targetId: string | null;
  summary: string;
  ipAddress: string | null;
  createdAt: string;
  actorAccount: { id: string; username: string; fullName: string; scopeType?: string } | null;
  organization: { id: string; name: string; slug: string } | null;
  branch: { id: string; name: string; code?: string; slug: string } | null;
}

export interface PlatformAdminDto {
  id: string;
  username: string;
  fullName: string;
  email: string | null;
  phoneNumber: string | null;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
  accountRoles: Array<{
    role: {
      id: string;
      name: string;
      isSystemRole: boolean;
      rolePermissions: Array<{ permission: { key: string } }>;
    };
  }>;
}

export interface PlatformRoleDto {
  id: string;
  name: string;
  isSystemRole: boolean;
  rolePermissions: Array<{ permission: { key: string; description: string } }>;
  _count: { accountRoles: number };
}

export interface OrganizationDomainDto {
  id: string;
  organizationId: string;
  branchId: string | null;
  hostname: string;
  domainType: string;
  status: "PENDING_VERIFICATION" | "VERIFIED" | "ACTIVE" | "FAILED" | "DISABLED";
  verificationMethod: string;
  verifiedAt: string | null;
  sslStatus: "NOT_REQUESTED" | "PENDING" | "ACTIVE" | "FAILED";
  isPrimary: boolean;
  createdAt: string;
  branch: { id: string; name: string; code: string; slug: string } | null;
}

export interface OrganizationBranchActivityDto {
  id: string;
  branchId: string | null;
  branchName: string;
  branchSlug: string | null;
  action: string;
  context: string;
  actorName: string;
  actorUsername: string | null;
  occurredAt: string;
}

export interface PlatformRevenueDetailsDto {
  payments: Array<{
    id: string;
    organization: { id: string; name: string; slug: string };
    billingPeriod: { id: string; periodCode: string; displayName: string };
    paymentReference: string;
    providerCode: string;
    amountMinor: number;
    currencyCode: string;
    status: string;
    verifiedEvidenceReference: string | null;
    initiatedAt: string;
  }>;
  documents: Array<{
    id: string;
    organization: { id: string; name: string; slug: string };
    billingPeriod: { id: string; periodCode: string; displayName: string };
    documentType: string;
    documentNumber: string;
    currencyCode: string;
    studentCountSnapshot: number;
    chargesTotalMinor: number;
    paymentsTotalMinor: number;
    balanceDueMinor: number;
    issuedAt: string;
  }>;
  periods: Array<{
    id: string;
    organization: { id: string; name: string; slug: string };
    periodCode: string;
    displayName: string;
    status: string;
    registeredStudentsCount: number;
    chargesTotalMinor: number;
    creditsTotalMinor: number;
    paymentsTotalMinor: number;
    outstandingBalanceMinor: number;
  }>;
}

export interface PlatformPricingOverviewDto {
  standardRates: Array<{
    id: string;
    currencyCode: string;
    unitAmountMinor: number;
    effectiveFrom: string;
    effectiveTo: string | null;
    status: string;
    notes: string | null;
    createdBy: { fullName: string; username: string };
  }>;
  agreements: Array<{
    id: string;
    organizationId: string;
    pricingMode: "CUSTOM_UNIT_RATE" | "FIXED_DISCOUNT" | "PERCENTAGE_DISCOUNT";
    currencyCode: string;
    customUnitMinor: number | null;
    discountFixedMinor: number | null;
    discountBps: number | null;
    effectiveFrom: string;
    effectiveTo: string | null;
    status: string;
    internalNotes: string | null;
    endReason?: string | null;
    organization: { id: string; name: string; slug: string };
    createdBy: { fullName: string; username: string };
  }>;
  organizations: Array<{ id: string; name: string; slug: string; status: string }>;
}

export interface PlatformOrgBillingSummary {
  organizationId: string;
  name: string;
  slug: string;
  status: string;
  branchCount: number;
  periodCount: number;
  hasPrivateAgreement: boolean;
  totalChargesMinor: number;
  totalCreditsMinor: number;
  totalPaymentsMinor: number;
  outstandingBalanceMinor: number;
  availableCreditMinor: number;
}

export interface DetailedOrgBillingDto {
  organization: { id: string; name: string; slug: string };
  applicablePricing: {
    currencyCode: string;
    unitPriceMinor: number;
    standardUnitMinor?: number;
    discountMinor?: number;
    pricingMode?: string;
    agreementId?: string | null;
    internalNotes?: string | null;
  } | null;
  lifecycleState?: {
    organizationName: string;
    state: "OK" | "GRACE_PERIOD" | "RESTRICTED";
    resultViewingBlocked: boolean;
    writeOperationsBlocked: boolean;
    gracePeriodsCount: number;
    overdueOrRestrictedPeriodsCount: number;
    gracePeriodNames: string[];
    restrictedPeriodNames: string[];
    totalOutstandingMinor: number;
  };
  creditRequests?: Array<{
    id: string;
    organizationBillingPeriodId: string;
    periodDisplayName: string;
    termEnrollmentChargeId: string;
    requestedAmountMinor: number;
    currencyCode: string;
    reason: string;
    scoredSubjectsCount: number;
    publishedSubjectsCount: number;
    status: "PENDING" | "APPROVED" | "DECLINED";
    decisionNote: string | null;
    studentName: string;
    admissionNumber: string;
    branchName: string;
    academicTermName: string;
    requestedBy: { id: string; fullName: string; username: string };
    decidedBy: { id: string; fullName: string; username: string } | null;
    createdAt: string;
    decidedAt: string | null;
  }>;
  periods: Array<{
    id: string;
    periodCode: string;
    displayName: string;
    currencyCode: string;
    status: string;
    dueAt?: string | null;
    gracePeriodEndsAt?: string | null;
    accessRestrictedAt?: string | null;
    registeredStudentsCount: number;
    chargesTotalMinor: number;
    creditsTotalMinor: number;
    paymentsTotalMinor: number;
    outstandingBalanceMinor: number;
    availableCreditMinor: number;
    branchBreakdown: Array<{
      branchId: string;
      branchName: string;
      branchCode: string;
      academicTermId: string;
      academicTermName: string;
      billedStudentCount: number;
      activeEnrollmentCount: number;
      withdrawnEnrollmentCount: number;
      chargesTotalMinor: number;
    }>;
    charges: Array<{
      id: string;
      branchId: string;
      branchName: string;
      academicTermId: string;
      academicTermName: string;
      studentName: string;
      admissionNumber: string;
      enrollmentStatus: string;
      scoredSubjectsCount?: number;
      netAmountMinor: number;
      status: string;
    }>;
    credits: Array<{
      id: string;
      amountMinor: number;
      currencyCode: string;
      reason: string;
      branch: { id: string; name: string } | null;
      issuedAt: string;
      issuedBy?: { fullName: string; username?: string };
    }>;
    payments: Array<{
      id: string;
      paymentReference: string;
      providerCode: string;
      amountMinor: number;
      currencyCode: string;
      status: string;
      verifiedEvidenceReference: string | null;
      failureReason: string | null;
      initiatedAt: string;
    }>;
    ledgerEntries: Array<{
      id: string;
      entryType: string;
      amountMinor: number;
      currencyCode: string;
      description: string;
      sourceReference: string;
      branchName: string | null;
      academicTermName?: string | null;
      studentName?: string | null;
      admissionNumber?: string | null;
      occurredAt: string;
    }>;
    documents: Array<{
      id: string;
      documentType: string;
      documentNumber: string;
      currencyCode: string;
      studentCountSnapshot: number;
      chargesTotalMinor: number;
      paymentsTotalMinor: number;
      balanceDueMinor: number;
      issuedAt: string;
    }>;
  }>;
}
