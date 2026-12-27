export interface OrgBranchSummaryDto {
  id: string;
  name: string;
  code: string;
  slug: string;
  address: string | null;
  phoneNumber: string | null;
  status: string;
  createdAt: string;
  branchSettings: {
    resultEntryMode: string;
    approvalMode: string;
    cumulativeVisibilityMode: string;
    annualResultMode: string;
  } | null;
  studentCount: number;
  teacherCount: number;
  staffCount: number;
  classCount: number;
  branchHead: {
    id: string;
    fullName: string;
    username: string;
    email: string | null;
    phoneNumber: string | null;
    roleName?: string | null;
  } | null;
  currentSession: { id: string; name: string; status: string } | null;
  currentTerm: {
    id: string;
    name: string;
    sequenceNumber: number;
    status: string;
  } | null;
  resultProgress: {
    totalSheets: number;
    publishedSheets: number;
    approvedSheets: number;
    submittedSheets: number;
    draftSheets: number;
    progressPercent: number;
    statusLabel:
      | "Published"
      | "Awaiting Review"
      | "In Progress"
      | "Not Started"
      | "No Active Term";
  };
  needsAttention: boolean;
  attentionReasons: string[];
}

export interface OrgOwnerOverviewDto {
  organization: {
    id: string;
    name: string;
    slug: string;
    status: string;
    logoUrl: string | null;
    country: string;
    timezone: string;
    createdAt: string;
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
  };
  metrics: {
    totalStudents: number;
    totalBranches: number;
    activeBranches: number;
    suspendedBranches: number;
    totalStaff: number;
    branchesNeedingAttention: number;
    activeSessionsCount: number;
    publishedResultBranchesCount: number;
  };
  branches: OrgBranchSummaryDto[];
  attentionItems: Array<{
    id: string;
    title: string;
    subtitle: string;
    badge: string;
    tone: "warning" | "info" | "error";
    href: string;
    actionLabel: string;
  }>;
  recentActivity: Array<{
    id: string;
    branchId: string | null;
    branchName: string;
    branchSlug: string | null;
    action: string;
    context: string;
    actorName: string;
    actorUsername: string | null;
    occurredAt: string;
  }>;
}

export interface OrgAccountItemDto {
  id: string;
  username: string;
  fullName: string;
  email: string | null;
  phoneNumber: string | null;
  scopeType: "ORGANIZATION" | "BRANCH";
  organizationId: string | null;
  branchId: string | null;
  branch?: { id: string; name: string; code: string; slug: string } | null;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
  teacherProfile?: { id: string } | null;
  studentPortalAccount?: { id: string } | null;
  accountRoles: Array<{
    role: {
      id: string;
      name: string;
      scopeType: string;
      rolePermissions?: Array<{ permission: { key: string } }>;
    };
  }>;
}

export interface OrgBillingOverviewDto {
  organization: { id: string; name: string; slug: string; status: string };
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
  applicablePricing: {
    currencyCode: string;
    unitPriceMinor: number;
  } | null;
  availablePaymentProviders: Array<{
    providerCode: string;
    displayName: string;
    onlineCheckoutSupported: boolean;
  }>;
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
    charges?: Array<{
      id: string;
      branchId: string;
      branchName: string;
      academicTermId: string;
      academicTermName: string;
      studentEnrollmentId: string;
      enrollmentStatus: string;
      scoredSubjectsCount?: number;
      studentName: string;
      admissionNumber: string;
      netAmountMinor: number;
      currencyCode: string;
      status: string;
      billedAt: string;
    }>;
    documents: Array<{
      id: string;
      documentNumber: string;
      documentType: string;
      currencyCode: string;
      studentCountSnapshot: number;
      chargesTotalMinor: number;
      paymentsTotalMinor: number;
      creditsTotalMinor: number;
      balanceDueMinor: number;
      issuedAt: string;
      snapshotJson: Record<string, unknown>;
    }>;
    ledgerEntries: Array<{
      id: string;
      entryType: string;
      amountMinor: number;
      currencyCode: string;
      description: string;
      sourceReference: string;
      branchName?: string | null;
      academicTermName?: string | null;
      studentName?: string | null;
      admissionNumber?: string | null;
      occurredAt: string;
    }>;
    payments: Array<{
      id: string;
      paymentReference: string;
      providerCode: string;
      amountMinor: number;
      currencyCode: string;
      status: string;
      verifiedEvidenceReference: string | null;
      initiatedAt: string;
      confirmedAt: string | null;
    }>;
  }>;
}

export interface OrgBranchControlDetailDto {
  branch: {
    id: string;
    organizationId: string;
    name: string;
    code: string;
    slug: string;
    address: string | null;
    phoneNumber: string | null;
    status: string;
    createdAt: string;
    organization: { id: string; name: string; slug: string; status: string };
    branchSettings: {
      resultEntryMode: string;
      approvalMode: string;
      cumulativeVisibilityMode: string;
      annualResultMode: string;
      principalSignatoryAccountId?: string | null;
    } | null;
    _count: {
      students: number;
      teacherProfiles: number;
      userAccounts: number;
      schoolClasses: number;
      academicSessions: number;
    };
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
      academicSession?: { id: string; name: string; status: string };
      schoolClass: { id: string; name: string };
      classArm: { id: string; name: string } | null;
    }>;
    teachingAssignments: Array<{
      id: string;
      classArm: { id: string; name: string } | null;
      classSubject: {
        academicSession?: { id: string; name: string; status: string };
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
    gender: string | null;
    email: string | null;
    status: string;
    suspensionReason?: string | null;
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
      academicSession: { id: string; name: string; status?: string };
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
    teacherProfile: { id: string } | null;
    studentPortalAccount: { id: string } | null;
    accountRoles: Array<{
      role: {
        id: string;
        name: string;
        scopeType: string;
        rolePermissions?: Array<{ permission: { key: string } }>;
      };
    }>;
  }>;
  resultManagementOverview: Array<{
    academicSessionId?: string | null;
    academicTermId: string;
    termLabel: string;
    status: string;
    sheetCount: number;
  }>;
  branchActivity: Array<{
    id: string;
    source: string;
    action: string;
    summary: string;
    actorName: string;
    actorUsername: string | null;
    occurredAt: string;
  }>;
}

export interface OrgDomainDto {
  id: string;
  hostname: string;
  domainType: "PLATFORM_SUBDOMAIN" | "CUSTOM_DOMAIN";
  branchId: string | null;
  branch?: { id: string; name: string; code: string } | null;
  verificationStatus: "PENDING" | "VERIFIED" | "FAILED";
  sslStatus: "PENDING" | "ACTIVE" | "ERROR";
  status: "PENDING" | "ACTIVE" | "DISABLED";
  verificationToken: string;
  isPrimary: boolean;
  verifiedAt: string | null;
  createdAt: string;
}
