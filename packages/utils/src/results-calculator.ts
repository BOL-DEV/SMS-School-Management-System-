import type { AssessmentEntryStatusDto } from "@bolxolve/contracts";

export const CALCULATION_POLICY_VERSION = "v2.4-equal-weight-pct-1";

export interface GradingBandInput {
  minPercentage: number;
  maxPercentage: number;
  gradeLabel: string;
  remark?: string | null;
}

export interface TermSubjectInput {
  termId: string;
  termSequence: number;
  status: AssessmentEntryStatusDto;
  isPublished: boolean;
  /** Numeric total score earned (required when status === "SCORED"). */
  totalScore: number | null;
  /** Maximum possible score for the term assessment structure (> 0). */
  maxScore: number;
}

export interface SubjectInput {
  classSubjectId: string;
  subjectName: string;
  subjectCode: string;
  terms: TermSubjectInput[];
}

export interface SubjectCumulativeResult {
  classSubjectId: string;
  subjectName: string;
  subjectCode: string;
  eligibleTermCount: number;
  hasUnresolvedEntries: boolean;
  /** Exact unrounded subject cumulative average, or null if no eligible SCORED terms. */
  averageUnrounded: number | null;
  /** HALF_UP 2dp display value, or null if averageUnrounded is null. */
  averageDisplay: number | null;
  gradeLabel: string | null;
  gradeRemark: string | null;
  status: "PROVISIONAL" | "READY" | "EXCLUDED";
}

export interface SessionCumulativeResult {
  calculationPolicyVersion: string;
  status: "PROVISIONAL" | "READY" | "EMPTY";
  eligibleSubjectCount: number;
  hasUnresolvedEntries: boolean;
  overallAverageUnrounded: number | null;
  overallAverageDisplay: number | null;
  gradeLabel: string | null;
  gradeRemark: string | null;
  subjects: SubjectCumulativeResult[];
}

/** Round half-up to 2 decimal places strictly for display/reporting. */
export function roundHalfUp2dp(value: number): number {
  const factor = 100;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Evaluate GradingScaleBand using the UNROUNDED percentage via contiguous descending
 * minPercentage matching so decimal values never fall between gaps (e.g. 69.996%).
 */
export function evaluateGradingScale(
  unroundedPercentage: number,
  bands: GradingBandInput[],
): { gradeLabel: string; remark: string | null } | null {
  if (bands.length === 0 || Number.isNaN(unroundedPercentage)) {
    return null;
  }
  const sorted = [...bands].sort((a, b) => b.minPercentage - a.minPercentage);
  for (const band of sorted) {
    if (unroundedPercentage >= band.minPercentage) {
      return { gradeLabel: band.gradeLabel, remark: band.remark ?? null };
    }
  }
  const lowest = sorted[sorted.length - 1];
  return lowest ? { gradeLabel: lowest.gradeLabel, remark: lowest.remark ?? null } : null;
}

/**
 * Compute standardized subject-by-subject and overall cumulative performance
 * per Working Spec v2.4 Section 50.1.
 */
export function computeSessionCumulative(
  subjects: SubjectInput[],
  gradingBands: GradingBandInput[],
): SessionCumulativeResult {
  const subjectResults: SubjectCumulativeResult[] = [];
  let sessionHasUnresolved = false;

  for (const subject of subjects) {
    const eligiblePercentages: number[] = [];
    let subjectHasUnresolved = false;

    for (const term of subject.terms) {
      if (!term.isPublished) {
        subjectHasUnresolved = true;
        continue;
      }
      if (term.status === "ABSENT" || term.status === "MISSING") {
        subjectHasUnresolved = true;
        continue;
      }
      if (term.status === "EXEMPTED" || term.status === "NOT_APPLICABLE") {
        continue;
      }
      if (term.status === "SCORED") {
        if (term.totalScore === null || term.maxScore <= 0) {
          throw new Error(
            `Invalid SCORED term input for subject ${subject.subjectCode} term ${term.termSequence}`,
          );
        }
        eligiblePercentages.push((term.totalScore / term.maxScore) * 100);
      }
    }

    if (subjectHasUnresolved) {
      sessionHasUnresolved = true;
    }

    if (eligiblePercentages.length === 0) {
      subjectResults.push({
        classSubjectId: subject.classSubjectId,
        subjectName: subject.subjectName,
        subjectCode: subject.subjectCode,
        eligibleTermCount: 0,
        hasUnresolvedEntries: subjectHasUnresolved,
        averageUnrounded: null,
        averageDisplay: null,
        gradeLabel: null,
        gradeRemark: null,
        status: subjectHasUnresolved ? "PROVISIONAL" : "EXCLUDED",
      });
      continue;
    }

    const sum = eligiblePercentages.reduce((acc, pct) => acc + pct, 0);
    const averageUnrounded = sum / eligiblePercentages.length;
    const averageDisplay = roundHalfUp2dp(averageUnrounded);
    const grade = evaluateGradingScale(averageUnrounded, gradingBands);

    subjectResults.push({
      classSubjectId: subject.classSubjectId,
      subjectName: subject.subjectName,
      subjectCode: subject.subjectCode,
      eligibleTermCount: eligiblePercentages.length,
      hasUnresolvedEntries: subjectHasUnresolved,
      averageUnrounded,
      averageDisplay,
      gradeLabel: grade?.gradeLabel ?? null,
      gradeRemark: grade?.remark ?? null,
      status: subjectHasUnresolved ? "PROVISIONAL" : "READY",
    });
  }

  const eligibleSubjects = subjectResults.filter((s) => s.averageUnrounded !== null);
  if (eligibleSubjects.length === 0) {
    return {
      calculationPolicyVersion: CALCULATION_POLICY_VERSION,
      status: sessionHasUnresolved ? "PROVISIONAL" : "EMPTY",
      eligibleSubjectCount: 0,
      hasUnresolvedEntries: sessionHasUnresolved,
      overallAverageUnrounded: null,
      overallAverageDisplay: null,
      gradeLabel: null,
      gradeRemark: null,
      subjects: subjectResults,
    };
  }

  const overallSum = eligibleSubjects.reduce((acc, s) => acc + (s.averageUnrounded ?? 0), 0);
  const overallAverageUnrounded = overallSum / eligibleSubjects.length;
  const overallAverageDisplay = roundHalfUp2dp(overallAverageUnrounded);
  const overallGrade = evaluateGradingScale(overallAverageUnrounded, gradingBands);

  return {
    calculationPolicyVersion: CALCULATION_POLICY_VERSION,
    status: sessionHasUnresolved ? "PROVISIONAL" : "READY",
    eligibleSubjectCount: eligibleSubjects.length,
    hasUnresolvedEntries: sessionHasUnresolved,
    overallAverageUnrounded,
    overallAverageDisplay,
    gradeLabel: overallGrade?.gradeLabel ?? null,
    gradeRemark: overallGrade?.remark ?? null,
    subjects: subjectResults,
  };
}
