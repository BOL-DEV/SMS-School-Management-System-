import type { GradingBandInput } from "@bolxolve/utils";

export interface TeacherWorkspaceDto {
  profile: {
    id: string;
    classTeacherAssignments: Array<{
      id: string;
      schoolClass: {
        id: string;
        name: string;
        code?: string;
        isGraduatingClass?: boolean;
        allowNextClassPromotion?: boolean;
        defaultNextClassId?: string | null;
      };
      classArm: { id: string; name: string } | null;
      academicSession: { id: string; name: string; status?: string };
    }>;
    teachingAssignments: Array<{
      id: string;
      classSubjectId: string;
      classSubject: {
        id: string;
        schoolClass: { id: string; name: string };
        subject: { id: string; name: string; code: string };
        academicSession?: { id: string; name: string; status?: string };
      };
      classArm: { id: string; name: string } | null;
    }>;
    teachingAssignmentRequests: Array<{
      id: string;
      status: string;
      requestMessage?: string | null;
      requestedAt?: string;
      classSubject: { schoolClass: { id: string; name: string }; subject: { id: string; name: string; code?: string } };
      classArm?: { name: string } | null;
    }>;
  };
  incomingRequests: Array<{
    id: string;
    requestMessage: string | null;
    teacherProfile: { account: { id: string; fullName: string; username: string } };
    classSubject: { schoolClass: { id: string; name: string }; subject: { id: string; name: string; code: string } };
    classArm: { id: string; name: string } | null;
  }>;
  branchSettings: {
    resultEntryMode: "CLASS_TEACHER" | "SUBJECT_TEACHER";
    approvalMode: "DIRECT_PUBLISH" | "REQUIRES_APPROVAL";
    resultUploadOpen: boolean;
    showSubjectPosition?: boolean;
    showClassPosition?: boolean;
  };
  activeSession: {
    id: string;
    name: string;
    status: string;
    terms: Array<{
      id: string;
      name: string;
      sequenceNumber: number;
      status: string;
      isPromotionTerm?: boolean;
    }>;
  } | null;
  activeTerm: {
    id: string;
    name: string;
    sequenceNumber: number;
    academicSessionId: string;
    isPromotionTerm?: boolean;
    status?: string;
  } | null;
  availableSessions?: Array<{
    id: string;
    name: string;
    status: string;
    startDate: string;
    endDate: string;
    classTeacherClasses: string[];
    subjectCount: number;
  }>;
  branchActiveSessionId?: string | null;
  isHistoricalSession?: boolean;
  pendingCarryOverSessions?: Array<{
    sessionId: string;
    sessionName: string;
    promotionTermId: string | null;
    pendingCount: number;
    classNames: string[];
  }>;
  gradingBands?: GradingBandInput[];
  classMetrics: Array<{
    assignmentId: string;
    schoolClassId: string;
    academicSessionId: string;
    studentCount: number;
    subjectCount: number;
    publishedSubjectCount: number;
    pendingBranchCount: number;
    subjects: Array<{
      classSubjectId: string;
      subjectId: string;
      subjectName: string;
      subjectCode: string;
      sheetId: string | null;
      sheetStatus: string;
      currentVersion: number;
      scoredCount: number;
      totalRows: number;
    }>;
  }>;
  subjectMetrics: Array<{
    assignmentId: string;
    classSubjectId: string;
    studentCount: number;
    sheetId: string | null;
    sheetStatus: string;
    currentVersion: number;
    academicTermName: string | null;
    scoredCount: number;
    totalRows: number;
  }>;
  scopedStudents: Array<{
    studentId: string;
    enrollmentId: string;
    admissionNumber: string;
    firstName: string;
    lastName: string;
    middleName?: string | null;
    preferredName?: string | null;
    fullName: string;
    gender: string | null;
    dateOfBirth?: string | null;
    admissionDate?: string | null;
    enrollmentDate?: string;
    phoneNumber?: string | null;
    email?: string | null;
    status: string;
    enrollmentStatus?: string;
    promotionSummary?: {
      action: "PROMOTED" | "REPEATED" | "GRADUATED";
      targetClassName: string | null;
      targetSessionName: string | null;
    } | null;
    portalAccount?: {
      accountId: string;
      username: string;
      status: string;
    } | null;
    schoolClassId: string;
    className: string;
    armName: string | null;
    academicSessionId: string;
    sessionName: string;
    scopeRole: "CLASS_TEACHER" | "SUBJECT_TEACHER" | "BOTH";
    authorizedResults: Array<{
      classSubjectId: string;
      subjectName: string;
      subjectCode: string;
      academicTermId?: string;
      termName: string;
      termSequence?: number;
      sheetStatus: string;
      rowStatus: string;
      totalScore: number | null;
      percentage: number | null;
      gradeLabel: string | null;
    }>;
  }>;
  recentActivities: Array<{
    id: string;
    action: string;
    actorName: string;
    className: string;
    subjectName: string;
    termName: string;
    sheetId: string;
    sheetStatus: string;
    createdAt: string;
  }>;
  requestableClassSubjects?: Array<{
    id: string;
    schoolClass: { id: string; name: string; code: string };
    subject: { id: string; name: string; code: string };
  }>;
  summary: {
    classesManaged: number;
    subjectAssignments: number;
    accessibleStudents: number;
    pendingTasks: number;
  };
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatActionLabel(action: string): string {
  return action
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
