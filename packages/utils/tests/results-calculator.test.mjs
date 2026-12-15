import test from "node:test";
import assert from "node:assert/strict";
import { computeSessionCumulative, evaluateGradingScale, roundHalfUp2dp } from "../dist/index.js";

const SAMPLE_BANDS = [
  { minPercentage: 70, maxPercentage: 100, gradeLabel: "A", remark: "Excellent" },
  { minPercentage: 60, maxPercentage: 69.99, gradeLabel: "B", remark: "Very Good" },
  { minPercentage: 50, maxPercentage: 59.99, gradeLabel: "C", remark: "Good" },
  { minPercentage: 40, maxPercentage: 49.99, gradeLabel: "D", remark: "Pass" },
  { minPercentage: 0, maxPercentage: 39.99, gradeLabel: "F", remark: "Needs Improvement" },
];

test("evaluates grades using unrounded percentage without falling into 69.99-70.00 gaps", () => {
  // 69.996 rounds to 70.00 for display, but unrounded value is < 70 so grade must remain B
  assert.equal(roundHalfUp2dp(69.996), 70);
  const grade = evaluateGradingScale(69.996, SAMPLE_BANDS);
  assert.equal(grade?.gradeLabel, "B");
});

test("genuine zero counts as 0 while EXEMPTED and NOT_APPLICABLE are excluded", () => {
  const res = computeSessionCumulative(
    [
      {
        classSubjectId: "mth",
        subjectName: "Mathematics",
        subjectCode: "MTH",
        terms: [
          { termId: "t1", termSequence: 1, status: "SCORED", isPublished: true, totalScore: 0, maxScore: 100 },
          { termId: "t2", termSequence: 2, status: "SCORED", isPublished: true, totalScore: 80, maxScore: 100 },
          { termId: "t3", termSequence: 3, status: "EXEMPTED", isPublished: true, totalScore: null, maxScore: 100 },
        ],
      },
      {
        classSubjectId: "frn",
        subjectName: "French",
        subjectCode: "FRN",
        terms: [
          { termId: "t1", termSequence: 1, status: "NOT_APPLICABLE", isPublished: true, totalScore: null, maxScore: 100 },
        ],
      },
    ],
    SAMPLE_BANDS,
  );

  assert.equal(res.status, "READY");
  assert.equal(res.eligibleSubjectCount, 1);
  assert.equal(res.subjects[0].averageDisplay, 40);
  assert.equal(res.subjects[0].gradeLabel, "D");
  assert.equal(res.subjects[1].status, "EXCLUDED");
  assert.equal(res.overallAverageDisplay, 40);
});

test("unresolved ABSENT or MISSING blocks READY finalization and marks PROVISIONAL", () => {
  const res = computeSessionCumulative(
    [
      {
        classSubjectId: "eng",
        subjectName: "English",
        subjectCode: "ENG",
        terms: [
          { termId: "t1", termSequence: 1, status: "SCORED", isPublished: true, totalScore: 60, maxScore: 100 },
          { termId: "t2", termSequence: 2, status: "ABSENT", isPublished: true, totalScore: null, maxScore: 100 },
        ],
      },
    ],
    SAMPLE_BANDS,
  );

  assert.equal(res.status, "PROVISIONAL");
  assert.equal(res.hasUnresolvedEntries, true);
  assert.equal(res.subjects[0].status, "PROVISIONAL");
  assert.equal(res.subjects[0].averageDisplay, 60);
});

test("overall cumulative averages subject cumulatives equally regardless of different term counts", () => {
  const res = computeSessionCumulative(
    [
      {
        classSubjectId: "s1",
        subjectName: "Subject 1",
        subjectCode: "S1",
        terms: [
          { termId: "t1", termSequence: 1, status: "SCORED", isPublished: true, totalScore: 90, maxScore: 100 },
          { termId: "t2", termSequence: 2, status: "SCORED", isPublished: true, totalScore: 70, maxScore: 100 },
        ],
      },
      {
        classSubjectId: "s2",
        subjectName: "Subject 2",
        subjectCode: "S2",
        terms: [
          { termId: "t1", termSequence: 1, status: "NOT_APPLICABLE", isPublished: true, totalScore: null, maxScore: 100 },
          { termId: "t2", termSequence: 2, status: "SCORED", isPublished: true, totalScore: 60, maxScore: 100 },
        ],
      },
    ],
    SAMPLE_BANDS,
  );

  // S1 cum = (90+70)/2 = 80; S2 cum = 60; Overall = (80+60)/2 = 70
  assert.equal(res.status, "READY");
  assert.equal(res.overallAverageDisplay, 70);
  assert.equal(res.gradeLabel, "A");
});
