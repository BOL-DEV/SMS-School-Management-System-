# Canonical database entity inventory

This implementation baseline contains **53 proposed database entities**. Names below are the Prisma model names; SQL tables use snake_case. This inventory is for schema review, not proof of runtime validation.

01. **`SchoolOrganization`** → `school_organization`
    - Main fields: `id`, `name`, `slug`, `status`, `country`, `timezone`, `logoUrl`, `createdAt`, `updatedAt`
02. **`Branch`** → `branch`
    - Main fields: `id`, `organizationId`, `name`, `code`, `slug`, `status`, `address`, `phoneNumber`, `createdAt`, `updatedAt`
03. **`UserAccount`** → `user_account`
    - Main fields: `id`, `username`, `fullName`, `passwordHash`, `email`, `emailVerifiedAt`, `phoneNumber`, `scopeType`, `organizationId`, `branchId` …
04. **`Role`** → `role`
    - Main fields: `id`, `name`, `scopeType`, `organizationId`, `branchId`, `isSystemRole`, `createdAt`, `updatedAt`
05. **`Permission`** → `permission`
    - Main fields: `id`, `key`, `description`, `module`, `createdAt`
06. **`RolePermission`** → `role_permission`
    - Main fields: `id`, `roleId`, `permissionId`, `createdAt`
07. **`AccountRole`** → `account_role`
    - Main fields: `id`, `accountId`, `roleId`, `assignedByAccountId`, `assignedAt`
08. **`AuthSession`** → `auth_session`
    - Main fields: `id`, `accountId`, `refreshTokenHash`, `deviceLabel`, `lastUsedAt`, `expiresAt`, `revokedAt`, `createdAt`
09. **`AcademicSession`** → `academic_session`
    - Main fields: `id`, `branchId`, `name`, `code`, `startDate`, `endDate`, `status`, `createdByAccountId`, `createdAt`, `updatedAt`
10. **`AcademicTerm`** → `academic_term`
    - Main fields: `id`, `branchId`, `academicSessionId`, `name`, `sequenceNumber`, `startDate`, `endDate`, `isPromotionTerm`, `status`, `createdAt` …
11. **`SchoolClass`** → `school_class`
    - Main fields: `id`, `branchId`, `name`, `code`, `displayOrder`, `status`, `createdAt`, `updatedAt`
12. **`ClassArm`** → `class_arm`
    - Main fields: `id`, `branchId`, `schoolClassId`, `name`, `code`, `displayOrder`, `status`, `createdAt`, `updatedAt`
13. **`Student`** → `student`
    - Main fields: `id`, `branchId`, `admissionNumber`, `firstName`, `lastName`, `middleName`, `preferredName`, `dateOfBirth`, `gender`, `photoUrl` …
14. **`StudentEnrollment`** → `student_enrollment`
    - Main fields: `id`, `branchId`, `studentId`, `academicSessionId`, `enrollmentDate`, `status`, `createdByAccountId`, `createdAt`, `updatedAt`
15. **`StudentClassPlacement`** → `student_class_placement`
    - Main fields: `id`, `branchId`, `studentEnrollmentId`, `schoolClassId`, `classArmId`, `effectiveFrom`, `effectiveTo`, `changeReason`, `recordedByAccountId`, `createdAt`
16. **`Subject`** → `subject`
    - Main fields: `id`, `branchId`, `name`, `code`, `description`, `status`, `createdAt`, `updatedAt`
17. **`ClassSubject`** → `class_subject`
    - Main fields: `id`, `branchId`, `schoolClassId`, `subjectId`, `academicSessionId`, `displayOrder`, `status`, `createdAt`, `updatedAt`
18. **`StudentPromotionRecord`** → `student_promotion_record`
    - Main fields: `id`, `branchId`, `studentId`, `promotionTermId`, `sourceEnrollmentId`, `sourcePlacementId`, `targetEnrollmentId`, `targetPlacementId`, `performedByAccountId`, `performedAt` …
19. **`TeacherProfile`** → `teacher_profile`
    - Main fields: `id`, `branchId`, `accountId`, `employeeNumber`, `jobTitle`, `employmentType`, `employmentStatus`, `hireDate`, `notes`, `createdAt` …
20. **`ClassTeacherAssignment`** → `class_teacher_assignment`
    - Main fields: `id`, `branchId`, `teacherProfileId`, `schoolClassId`, `classArmId`, `academicSessionId`, `assignedByAccountId`, `effectiveFrom`, `effectiveTo`, `status` …
21. **`TeachingAssignment`** → `teaching_assignment`
    - Main fields: `id`, `branchId`, `teacherProfileId`, `classSubjectId`, `classArmId`, `assignedByAccountId`, `assignmentSource`, `status`, `effectiveFrom`, `effectiveTo` …
22. **`TeachingAssignmentRequest`** → `teaching_assignment_request`
    - Main fields: `id`, `branchId`, `teacherProfileId`, `classSubjectId`, `classArmId`, `requestMessage`, `status`, `requestedAt`, `reviewedByAccountId`, `reviewedAt` …
23. **`BranchSettings`** → `branch_settings`
    - Main fields: `id`, `branchId`, `resultEntryMode`, `approvalMode`, `absentScorePolicy`, `excusedScorePolicy`, `createdAt`, `updatedAt`
24. **`GradingScale`** → `grading_scale`
    - Main fields: `id`, `branchId`, `name`, `version`, `status`, `createdAt`, `updatedAt`
25. **`GradingScaleBand`** → `grading_scale_band`
    - Main fields: `id`, `branchId`, `gradingScaleId`, `minPercentage`, `maxPercentage`, `gradeLabel`, `remark`, `displayOrder`
26. **`AssessmentStructure`** → `assessment_structure`
    - Main fields: `id`, `branchId`, `classSubjectId`, `academicTermId`, `gradingScaleId`, `name`, `status`, `createdAt`, `updatedAt`
27. **`AssessmentComponent`** → `assessment_component`
    - Main fields: `id`, `branchId`, `assessmentStructureId`, `name`, `code`, `maxScore`, `displayOrder`, `isRequired`, `createdAt`, `updatedAt`
28. **`ResultSheet`** → `result_sheet`
    - Main fields: `id`, `branchId`, `classSubjectId`, `academicTermId`, `classArmId`, `assessmentStructureId`, `resultEntryModeSnapshot`, `approvalModeSnapshot`, `status`, `createdByAccountId` …
29. **`StudentSubjectResult`** → `student_subject_result`
    - Main fields: `id`, `branchId`, `resultSheetId`, `studentEnrollmentId`, `studentClassPlacementId`, `totalScore`, `percentage`, `gradeLabel`, `gradeRemark`, `teacherRemark` …
30. **`AssessmentScore`** → `assessment_score`
    - Main fields: `id`, `branchId`, `studentSubjectResultId`, `assessmentComponentId`, `score`, `entryStatus`, `recordedByAccountId`, `createdAt`, `updatedAt`
31. **`ResultSheetSubmission`** → `result_sheet_submission`
    - Main fields: `id`, `branchId`, `resultSheetId`, `submissionNumber`, `submitterAccountId`, `classTeacherAssignmentId`, `teachingAssignmentId`, `status`, `submittedAt`, `submissionNote` …
32. **`ResultReview`** → `result_review`
    - Main fields: `id`, `branchId`, `resultSheetId`, `submissionId`, `reviewStage`, `decision`, `reviewedByAccountId`, `reviewedAt`, `reviewNote`, `reviewSequence`
33. **`ResultSheetVersion`** → `result_sheet_version`
    - Main fields: `id`, `branchId`, `resultSheetId`, `versionNumber`, `publishedSnapshot`, `publishedByAccountId`, `publishedAt`
34. **`ResultAuditLog`** → `result_audit_log`
    - Main fields: `id`, `branchId`, `resultSheetId`, `studentSubjectResultId`, `assessmentScoreId`, `actorAccountId`, `action`, `beforeData`, `afterData`, `reason` …
35. **`ReportCardTemplate`** → `report_card_template`
    - Main fields: `id`, `branchId`, `name`, `description`, `status`, `createdByAccountId`, `createdAt`, `updatedAt`
36. **`ReportCardTemplateVersion`** → `report_card_template_version`
    - Main fields: `id`, `branchId`, `templateId`, `versionNumber`, `definition`, `status`, `createdByAccountId`, `createdAt`, `activatedAt`
37. **`ReportCardComment`** → `report_card_comment`
    - Main fields: `id`, `branchId`, `studentEnrollmentId`, `academicTermId`, `commentType`, `body`, `createdByAccountId`, `createdAt`, `updatedAt`
38. **`ReportCardGenerationBatch`** → `report_card_generation_batch`
    - Main fields: `id`, `branchId`, `academicTermId`, `schoolClassId`, `classArmId`, `templateVersionId`, `startedByAccountId`, `status`, `totalCount`, `successCount` …
39. **`GeneratedReportCard`** → `generated_report_card`
    - Main fields: `id`, `branchId`, `generationBatchId`, `studentEnrollmentId`, `academicTermId`, `templateVersionId`, `versionNumber`, `status`, `contentSnapshot`, `fileStorageKey` …
40. **`StudentPortalAccount`** → `student_portal_account`
    - Main fields: `id`, `branchId`, `studentId`, `accountId`, `createdByAccountId`, `activatedAt`, `deactivatedAt`, `createdAt`
41. **`StudentPortalSettings`** → `student_portal_settings`
    - Main fields: `id`, `branchId`, `portalEnabled`, `showPublishedResults`, `showPublishedReportCards`, `showHistoricalRecords`, `updatedByAccountId`, `createdAt`, `updatedAt`
42. **`OrganizationBillingProfile`** → `organization_billing_profile`
    - Main fields: `id`, `organizationId`, `billingName`, `billingEmail`, `billingPhone`, `streetAddress`, `addressLine2`, `city`, `stateOrRegion`, `postalCode` …
43. **`SubscriptionPlan`** → `subscription_plan`
    - Main fields: `id`, `code`, `createdAt`, `updatedAt`, `archivedAt`
44. **`SubscriptionPlanVersion`** → `subscription_plan_version`
    - Main fields: `id`, `planId`, `versionNumber`, `displayName`, `description`, `status`, `effectiveFrom`, `effectiveTo`, `publishedAt`, `createdAt`
45. **`SubscriptionPlanPrice`** → `subscription_plan_price`
    - Main fields: `id`, `planVersionId`, `billingInterval`, `currencyCode`, `amountMinor`, `isAvailable`, `createdAt`, `retiredAt`
46. **`PlanEntitlement`** → `plan_entitlement`
    - Main fields: `id`, `planVersionId`, `entitlementKey`, `valueType`, `booleanValue`, `integerValue`, `textValue`, `isUnlimited`
47. **`Subscription`** → `subscription`
    - Main fields: `id`, `organizationId`, `planVersionId`, `planPriceId`, `status`, `startsAt`, `trialStartsAt`, `trialEndsAt`, `currentPeriodStartsAt`, `currentPeriodEndsAt` …
48. **`BillingInvoice`** → `billing_invoice`
    - Main fields: `id`, `organizationId`, `subscriptionId`, `invoiceNumber`, `status`, `currencyCode`, `subtotalMinor`, `taxMinor`, `discountMinor`, `totalMinor` …
49. **`SubscriptionPayment`** → `subscription_payment`
    - Main fields: `id`, `invoiceId`, `subscriptionId`, `provider`, `providerReference`, `providerTransactionId`, `amountMinor`, `currencyCode`, `status`, `initiatedAt` …
50. **`PaymentWebhookEvent`** → `payment_webhook_event`
    - Main fields: `id`, `provider`, `providerEventId`, `eventType`, `payloadHash`, `payloadJson`, `signatureVerifiedAt`, `processingStatus`, `attemptCount`, `receivedAt` …
51. **`SubscriptionEvent`** → `subscription_event`
    - Main fields: `id`, `subscriptionId`, `eventType`, `fromStatus`, `toStatus`, `actorType`, `actorAccountId`, `sourceReference`, `metadataJson`, `occurredAt`
52. **`OrganizationDomain`** → `organization_domain`
    - Main fields: `id`, `organizationId`, `branchId`, `hostname`, `domainType`, `status`, `verificationMethod`, `verificationTokenHash`, `verificationExpiresAt`, `verifiedAt` …
53. **`OrganizationUsageSnapshot`** → `organization_usage_snapshot`
    - Main fields: `id`, `organizationId`, `capturedAt`, `branchCount`, `activeStudentCount`, `activeStaffAccountCount`, `activeCustomDomainCount`, `storageBytes`, `metricsJson`
