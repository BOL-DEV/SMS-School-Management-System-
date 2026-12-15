from pathlib import Path
import re, json
ROOT=Path(__file__).parent

# Field tuple: name, prisma type, optional, db native type, default expression, updatedAt
models={}
def add(name, fields, unique=None, indexes=None, table=None):
    models[name]={'fields':fields,'unique':unique or [],'indexes':indexes or [],'table':table or snake(name)}
def snake(s): return re.sub(r'(?<!^)(?=[A-Z])','_',s).lower()
def F(n,t='String',opt=False,db=None,default=None,updated=False): return (n,t,opt,db,default,updated)
U='Uuid'; TS='Timestamptz(6)'; DATE='Date'; TEXT='Text'

# 1. Tenant and identity
add('SchoolOrganization',[
 F('id','String',False,U,'uuid()'),F('name','String',False,'VarChar(180)'),F('slug','String',False,'VarChar(80)'),F('status','OrganizationStatus',False,None,'SETUP'),F('country','String',False,'VarChar(80)','Nigeria'),F('timezone','String',False,'VarChar(80)','Africa/Lagos'),F('logoUrl','String',True,TEXT),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)],
 unique=[['slug']], indexes=[['status']])
add('Branch',[
 F('id','String',False,U,'uuid()'),F('organizationId','String',False,U),F('name','String',False,'VarChar(160)'),F('code','String',False,'VarChar(40)'),F('slug','String',False,'VarChar(80)'),F('status','BranchStatus',False,None,'ACTIVE'),F('address','String',True,TEXT),F('phoneNumber','String',True,'VarChar(40)'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)],
 unique=[['organizationId','code'],['organizationId','slug'],['organizationId','id']], indexes=[['organizationId','status']])
add('UserAccount',[
 F('id','String',False,U,'uuid()'),F('username','String',False,'VarChar(80)'),F('fullName','String',False,'VarChar(180)'),F('passwordHash','String',False,'VarChar(255)'),F('email','String',True,'VarChar(254)'),F('emailVerifiedAt','DateTime',True,TS),F('phoneNumber','String',True,'VarChar(40)'),F('scopeType','AccountScope'),F('organizationId','String',True,U),F('branchId','String',True,U),F('status','AccountStatus',False,None,'PENDING_ACTIVATION'),F('mustChangePassword','Boolean',False,None,'true'),F('lastLoginAt','DateTime',True,TS),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)],
 unique=[['username'],['branchId','id']], indexes=[['organizationId','status'],['branchId','status'],['email']])
add('Role',[
 F('id','String',False,U,'uuid()'),F('name','String',False,'VarChar(100)'),F('scopeType','AccountScope'),F('organizationId','String',True,U),F('branchId','String',True,U),F('isSystemRole','Boolean',False,None,'false'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)],
 indexes=[['organizationId'],['branchId']])
add('Permission',[
 F('id','String',False,U,'uuid()'),F('key','String',False,'VarChar(120)'),F('description','String',True,TEXT),F('module','String',False,'VarChar(60)'),F('createdAt','DateTime',False,TS,'now()')], unique=[['key']])
add('RolePermission',[
 F('id','String',False,U,'uuid()'),F('roleId','String',False,U),F('permissionId','String',False,U),F('createdAt','DateTime',False,TS,'now()')], unique=[['roleId','permissionId']], indexes=[['permissionId']])
add('AccountRole',[
 F('id','String',False,U,'uuid()'),F('accountId','String',False,U),F('roleId','String',False,U),F('assignedByAccountId','String',True,U),F('assignedAt','DateTime',False,TS,'now()')], unique=[['accountId','roleId']], indexes=[['roleId']])
add('AuthSession',[
 F('id','String',False,U,'uuid()'),F('accountId','String',False,U),F('refreshTokenHash','String',False,'VarChar(255)'),F('deviceLabel','String',True,'VarChar(160)'),F('lastUsedAt','DateTime',True,TS),F('expiresAt','DateTime',False,TS),F('revokedAt','DateTime',True,TS),F('createdAt','DateTime',False,TS,'now()')], unique=[['refreshTokenHash']], indexes=[['accountId','expiresAt'],['accountId','revokedAt']])

# 2. Academic
add('AcademicSession',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('name','String',False,'VarChar(100)'),F('code','String',True,'VarChar(50)'),F('startDate','DateTime',False,DATE),F('endDate','DateTime',False,DATE),F('status','AcademicSessionStatus',False,None,'DRAFT'),F('createdByAccountId','String',False,U),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['branchId','name'],['branchId','id']], indexes=[['branchId','status']])
add('AcademicTerm',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('academicSessionId','String',False,U),F('name','String',False,'VarChar(80)'),F('sequenceNumber','Int'),F('startDate','DateTime',False,DATE),F('endDate','DateTime',False,DATE),F('isPromotionTerm','Boolean',False,None,'false'),F('status','AcademicTermStatus',False,None,'DRAFT'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['academicSessionId','sequenceNumber'],['branchId','id']], indexes=[['branchId','academicSessionId'],['branchId','isPromotionTerm']])
add('SchoolClass',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('name','String',False,'VarChar(80)'),F('code','String',False,'VarChar(40)'),F('displayOrder','Int',True),F('status','RecordStatus',False,None,'ACTIVE'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['branchId','code'],['branchId','id']], indexes=[['branchId','status']])
add('ClassArm',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('schoolClassId','String',False,U),F('name','String',False,'VarChar(60)'),F('code','String',True,'VarChar(40)'),F('displayOrder','Int',True),F('status','RecordStatus',False,None,'ACTIVE'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['schoolClassId','name'],['branchId','schoolClassId','id']], indexes=[['branchId','schoolClassId']])
add('Student',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('admissionNumber','String',False,'VarChar(50)'),F('firstName','String',False,'VarChar(100)'),F('lastName','String',False,'VarChar(100)'),F('middleName','String',True,'VarChar(100)'),F('preferredName','String',True,'VarChar(100)'),F('dateOfBirth','DateTime',True,DATE),F('gender','String',True,'VarChar(30)'),F('photoUrl','String',True,TEXT),F('admissionDate','DateTime',True,DATE),F('phoneNumber','String',True,'VarChar(40)'),F('email','String',True,'VarChar(254)'),F('status','StudentStatus',False,None,'ACTIVE'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['branchId','admissionNumber'],['branchId','id']], indexes=[['branchId','status'],['branchId','lastName','firstName']])
add('StudentEnrollment',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('studentId','String',False,U),F('academicSessionId','String',False,U),F('enrollmentDate','DateTime',False,DATE),F('status','EnrollmentStatus',False,None,'ACTIVE'),F('createdByAccountId','String',False,U),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['branchId','studentId','academicSessionId'],['branchId','id']], indexes=[['branchId','academicSessionId','status'],['studentId']])
add('StudentClassPlacement',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('studentEnrollmentId','String',False,U),F('schoolClassId','String',False,U),F('classArmId','String',True,U),F('effectiveFrom','DateTime',False,DATE),F('effectiveTo','DateTime',True,DATE),F('changeReason','PlacementChangeReason'),F('recordedByAccountId','String',False,U),F('createdAt','DateTime',False,TS,'now()')], indexes=[['branchId','studentEnrollmentId','effectiveTo'],['branchId','schoolClassId','classArmId']])
add('Subject',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('name','String',False,'VarChar(100)'),F('code','String',False,'VarChar(40)'),F('description','String',True,TEXT),F('status','RecordStatus',False,None,'ACTIVE'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['branchId','code'],['branchId','id']], indexes=[['branchId','status']])
add('ClassSubject',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('schoolClassId','String',False,U),F('subjectId','String',False,U),F('academicSessionId','String',False,U),F('displayOrder','Int',True),F('status','RecordStatus',False,None,'ACTIVE'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['branchId','schoolClassId','subjectId','academicSessionId'],['branchId','id']], indexes=[['branchId','academicSessionId','schoolClassId']])
add('StudentPromotionRecord',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('studentId','String',False,U),F('promotionTermId','String',False,U),F('sourceEnrollmentId','String',False,U),F('sourcePlacementId','String',False,U),F('targetEnrollmentId','String',False,U),F('targetPlacementId','String',False,U),F('performedByAccountId','String',False,U),F('performedAt','DateTime',False,TS,'now()'),F('note','String',True,TEXT),F('createdAt','DateTime',False,TS,'now()')], unique=[['targetEnrollmentId'],['sourceEnrollmentId','promotionTermId']], indexes=[['branchId','studentId','performedAt']])

# 3. Teacher assignments
add('TeacherProfile',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('accountId','String',False,U),F('employeeNumber','String',True,'VarChar(50)'),F('jobTitle','String',True,'VarChar(100)'),F('employmentType','EmploymentType',True),F('employmentStatus','EmploymentStatus',False,None,'ACTIVE'),F('hireDate','DateTime',True,DATE),F('notes','String',True,TEXT),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['accountId'],['branchId','employeeNumber'],['branchId','id']], indexes=[['branchId','employmentStatus']])
add('ClassTeacherAssignment',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('teacherProfileId','String',False,U),F('schoolClassId','String',False,U),F('classArmId','String',True,U),F('academicSessionId','String',False,U),F('assignedByAccountId','String',False,U),F('effectiveFrom','DateTime',False,DATE),F('effectiveTo','DateTime',True,DATE),F('status','AssignmentStatus',False,None,'ACTIVE'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], indexes=[['branchId','academicSessionId','schoolClassId','classArmId','status'],['teacherProfileId','academicSessionId']])
add('TeachingAssignment',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('teacherProfileId','String',False,U),F('classSubjectId','String',False,U),F('classArmId','String',True,U),F('assignedByAccountId','String',False,U),F('assignmentSource','AssignmentSource'),F('status','AssignmentStatus',False,None,'ACTIVE'),F('effectiveFrom','DateTime',False,DATE),F('effectiveTo','DateTime',True,DATE),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], indexes=[['branchId','classSubjectId','classArmId','status'],['teacherProfileId','status']])
add('TeachingAssignmentRequest',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('teacherProfileId','String',False,U),F('classSubjectId','String',False,U),F('classArmId','String',True,U),F('requestMessage','String',True,TEXT),F('status','TeachingRequestStatus',False,None,'PENDING'),F('requestedAt','DateTime',False,TS,'now()'),F('reviewedByAccountId','String',True,U),F('reviewedAt','DateTime',True,TS),F('reviewNote','String',True,TEXT)], indexes=[['branchId','classSubjectId','status'],['teacherProfileId','status']])

# 4. Results and assessment
add('BranchSettings',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('resultEntryMode','ResultEntryMode'),F('approvalMode','ApprovalMode'),F('absentScorePolicy','ScoreTreatment',False,None,'REQUIRE_RESOLUTION'),F('excusedScorePolicy','ScoreTreatment',False,None,'REQUIRE_RESOLUTION'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['branchId']])
add('GradingScale',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('name','String',False,'VarChar(100)'),F('version','Int'),F('status','GradingScaleStatus',False,None,'DRAFT'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['branchId','name','version'],['branchId','id']])
add('GradingScaleBand',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('gradingScaleId','String',False,U),F('minPercentage','Decimal',False,'Decimal(5,2)'),F('maxPercentage','Decimal',False,'Decimal(5,2)'),F('gradeLabel','String',False,'VarChar(20)'),F('remark','String',True,'VarChar(150)'),F('displayOrder','Int')], indexes=[['branchId','gradingScaleId','displayOrder']])
add('AssessmentStructure',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('classSubjectId','String',False,U),F('academicTermId','String',False,U),F('gradingScaleId','String',False,U),F('name','String',True,'VarChar(100)'),F('status','AssessmentStructureStatus',False,None,'DRAFT'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['classSubjectId','academicTermId'],['branchId','id']], indexes=[['branchId','academicTermId','status']])
add('AssessmentComponent',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('assessmentStructureId','String',False,U),F('name','String',False,'VarChar(100)'),F('code','String',False,'VarChar(40)'),F('maxScore','Decimal',False,'Decimal(7,2)'),F('displayOrder','Int'),F('isRequired','Boolean',False,None,'true'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['assessmentStructureId','code'],['branchId','id']], indexes=[['branchId','assessmentStructureId','displayOrder']])
add('ResultSheet',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('classSubjectId','String',False,U),F('academicTermId','String',False,U),F('classArmId','String',True,U),F('assessmentStructureId','String',False,U),F('resultEntryModeSnapshot','ResultEntryMode'),F('approvalModeSnapshot','ApprovalMode'),F('status','ResultSheetStatus',False,None,'DRAFT'),F('createdByAccountId','String',False,U),F('submittedByAccountId','String',True,U),F('submittedAt','DateTime',True,TS),F('publishedByAccountId','String',True,U),F('publishedAt','DateTime',True,TS),F('currentVersion','Int',False,None,'0'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], indexes=[['branchId','status'],['branchId','academicTermId','classSubjectId','classArmId']])
add('StudentSubjectResult',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('resultSheetId','String',False,U),F('studentEnrollmentId','String',False,U),F('studentClassPlacementId','String',False,U),F('totalScore','Decimal',True,'Decimal(8,2)'),F('percentage','Decimal',True,'Decimal(5,2)'),F('gradeLabel','String',True,'VarChar(20)'),F('gradeRemark','String',True,'VarChar(150)'),F('teacherRemark','String',True,TEXT),F('calculatedAt','DateTime',True,TS),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['resultSheetId','studentEnrollmentId'],['branchId','id']], indexes=[['branchId','studentEnrollmentId']])
add('AssessmentScore',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('studentSubjectResultId','String',False,U),F('assessmentComponentId','String',False,U),F('score','Decimal',True,'Decimal(7,2)'),F('entryStatus','AssessmentEntryStatus'),F('recordedByAccountId','String',False,U),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['studentSubjectResultId','assessmentComponentId'],['branchId','id']], indexes=[['branchId','assessmentComponentId']])
add('ResultSheetSubmission',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('resultSheetId','String',False,U),F('submissionNumber','Int'),F('submitterAccountId','String',False,U),F('classTeacherAssignmentId','String',True,U),F('teachingAssignmentId','String',True,U),F('status','SubmissionStatus',False,None,'SUBMITTED'),F('submittedAt','DateTime',False,TS,'now()'),F('submissionNote','String',True,TEXT),F('createdAt','DateTime',False,TS,'now()')], unique=[['resultSheetId','submissionNumber']], indexes=[['branchId','resultSheetId','submittedAt']])
add('ResultReview',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('resultSheetId','String',False,U),F('submissionId','String',False,U),F('reviewStage','ReviewStage'),F('decision','ReviewDecision'),F('reviewedByAccountId','String',False,U),F('reviewedAt','DateTime',False,TS,'now()'),F('reviewNote','String',True,TEXT),F('reviewSequence','Int')], unique=[['submissionId','reviewStage','reviewSequence']], indexes=[['branchId','resultSheetId','reviewedAt']])
add('ResultSheetVersion',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('resultSheetId','String',False,U),F('versionNumber','Int'),F('publishedSnapshot','Json',False,'JsonB'),F('publishedByAccountId','String',False,U),F('publishedAt','DateTime',False,TS,'now()')], unique=[['resultSheetId','versionNumber']], indexes=[['branchId','publishedAt']])
add('ResultAuditLog',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('resultSheetId','String',False,U),F('studentSubjectResultId','String',True,U),F('assessmentScoreId','String',True,U),F('actorAccountId','String',False,U),F('action','String',False,'VarChar(60)'),F('beforeData','Json',True,'JsonB'),F('afterData','Json',True,'JsonB'),F('reason','String',True,TEXT),F('createdAt','DateTime',False,TS,'now()')], indexes=[['branchId','resultSheetId','createdAt'],['actorAccountId','createdAt']])

# 5. Reports and portal
add('ReportCardTemplate',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('name','String',False,'VarChar(120)'),F('description','String',True,TEXT),F('status','RecordStatus',False,None,'ACTIVE'),F('createdByAccountId','String',False,U),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['branchId','name'],['branchId','id']])
add('ReportCardTemplateVersion',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('templateId','String',False,U),F('versionNumber','Int'),F('definition','Json',False,'JsonB'),F('status','TemplateVersionStatus',False,None,'DRAFT'),F('createdByAccountId','String',False,U),F('createdAt','DateTime',False,TS,'now()'),F('activatedAt','DateTime',True,TS)], unique=[['templateId','versionNumber'],['branchId','id']], indexes=[['branchId','templateId','status']])
add('ReportCardComment',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('studentEnrollmentId','String',False,U),F('academicTermId','String',False,U),F('commentType','ReportCommentType'),F('body','String',False,TEXT),F('createdByAccountId','String',False,U),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['studentEnrollmentId','academicTermId','commentType']], indexes=[['branchId','academicTermId']])
add('ReportCardGenerationBatch',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('academicTermId','String',False,U),F('schoolClassId','String',False,U),F('classArmId','String',True,U),F('templateVersionId','String',False,U),F('startedByAccountId','String',False,U),F('status','GenerationBatchStatus',False,None,'QUEUED'),F('totalCount','Int',False,None,'0'),F('successCount','Int',False,None,'0'),F('failureCount','Int',False,None,'0'),F('startedAt','DateTime',True,TS),F('completedAt','DateTime',True,TS),F('errorSummary','Json',True,'JsonB'),F('createdAt','DateTime',False,TS,'now()')], indexes=[['branchId','academicTermId','schoolClassId','status']])
add('GeneratedReportCard',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('generationBatchId','String',True,U),F('studentEnrollmentId','String',False,U),F('academicTermId','String',False,U),F('templateVersionId','String',False,U),F('versionNumber','Int'),F('status','GeneratedReportStatus',False,None,'GENERATED'),F('contentSnapshot','Json',False,'JsonB'),F('fileStorageKey','String',True,TEXT),F('fileName','String',True,'VarChar(255)'),F('mimeType','String',True,'VarChar(120)'),F('fileSizeBytes','BigInt',True),F('generatedByAccountId','String',False,U),F('generatedAt','DateTime',False,TS,'now()'),F('publishedByAccountId','String',True,U),F('publishedAt','DateTime',True,TS),F('supersedesId','String',True,U),F('revokedByAccountId','String',True,U),F('revokedAt','DateTime',True,TS),F('revocationReason','String',True,TEXT)], unique=[['studentEnrollmentId','academicTermId','versionNumber'],['branchId','id']], indexes=[['branchId','status','academicTermId'],['studentEnrollmentId','academicTermId']])
add('StudentPortalAccount',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('studentId','String',False,U),F('accountId','String',False,U),F('createdByAccountId','String',False,U),F('activatedAt','DateTime',True,TS),F('deactivatedAt','DateTime',True,TS),F('createdAt','DateTime',False,TS,'now()')], unique=[['studentId'],['accountId'],['branchId','id']])
add('StudentPortalSettings',[
 F('id','String',False,U,'uuid()'),F('branchId','String',False,U),F('portalEnabled','Boolean',False,None,'false'),F('showPublishedResults','Boolean',False,None,'true'),F('showPublishedReportCards','Boolean',False,None,'true'),F('showHistoricalRecords','Boolean',False,None,'true'),F('updatedByAccountId','String',False,U),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['branchId']])

# 6. SaaS & billing
add('OrganizationBillingProfile',[
 F('id','String',False,U,'uuid()'),F('organizationId','String',False,U),F('billingName','String',False,'VarChar(180)'),F('billingEmail','String',True,'VarChar(254)'),F('billingPhone','String',True,'VarChar(40)'),F('streetAddress','String',True,'VarChar(240)'),F('addressLine2','String',True,'VarChar(240)'),F('city','String',True,'VarChar(100)'),F('stateOrRegion','String',True,'VarChar(100)'),F('postalCode','String',True,'VarChar(30)'),F('countryCode','String',False,'Char(2)'),F('taxIdentificationNumber','String',True,'VarChar(80)'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], unique=[['organizationId']])
add('SubscriptionPlan',[
 F('id','String',False,U,'uuid()'),F('code','String',False,'VarChar(60)'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True),F('archivedAt','DateTime',True,TS)], unique=[['code']])
add('SubscriptionPlanVersion',[
 F('id','String',False,U,'uuid()'),F('planId','String',False,U),F('versionNumber','Int'),F('displayName','String',False,'VarChar(100)'),F('description','String',True,TEXT),F('status','PlanVersionStatus',False,None,'DRAFT'),F('effectiveFrom','DateTime',True,TS),F('effectiveTo','DateTime',True,TS),F('publishedAt','DateTime',True,TS),F('createdAt','DateTime',False,TS,'now()')], unique=[['planId','versionNumber']], indexes=[['status','effectiveFrom']])
add('SubscriptionPlanPrice',[
 F('id','String',False,U,'uuid()'),F('planVersionId','String',False,U),F('billingInterval','BillingInterval'),F('currencyCode','String',False,'Char(3)'),F('amountMinor','BigInt'),F('isAvailable','Boolean',False,None,'true'),F('createdAt','DateTime',False,TS,'now()'),F('retiredAt','DateTime',True,TS)], unique=[['planVersionId','billingInterval','currencyCode']])
add('PlanEntitlement',[
 F('id','String',False,U,'uuid()'),F('planVersionId','String',False,U),F('entitlementKey','String',False,'VarChar(100)'),F('valueType','EntitlementValueType'),F('booleanValue','Boolean',True),F('integerValue','BigInt',True),F('textValue','String',True,'VarChar(200)'),F('isUnlimited','Boolean',False,None,'false')], unique=[['planVersionId','entitlementKey']])
add('Subscription',[
 F('id','String',False,U,'uuid()'),F('organizationId','String',False,U),F('planVersionId','String',False,U),F('planPriceId','String',False,U),F('status','SubscriptionStatus',False,None,'TRIALING'),F('startsAt','DateTime',False,TS),F('trialStartsAt','DateTime',True,TS),F('trialEndsAt','DateTime',True,TS),F('currentPeriodStartsAt','DateTime',True,TS),F('currentPeriodEndsAt','DateTime',True,TS),F('nextBillingAt','DateTime',True,TS),F('cancelAtPeriodEnd','Boolean',False,None,'false'),F('canceledAt','DateTime',True,TS),F('gracePeriodEndsAt','DateTime',True,TS),F('suspendedAt','DateTime',True,TS),F('suspensionReason','String',True,'VarChar(200)'),F('providerCustomerReference','String',True,'VarChar(160)'),F('providerSubscriptionReference','String',True,'VarChar(160)'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True)], indexes=[['organizationId','status'],['status','currentPeriodEndsAt']])
add('BillingInvoice',[
 F('id','String',False,U,'uuid()'),F('organizationId','String',False,U),F('subscriptionId','String',False,U),F('invoiceNumber','String',False,'VarChar(50)'),F('status','InvoiceStatus',False,None,'DRAFT'),F('currencyCode','String',False,'Char(3)'),F('subtotalMinor','BigInt'),F('taxMinor','BigInt',False,None,'0'),F('discountMinor','BigInt',False,None,'0'),F('totalMinor','BigInt'),F('periodStartsAt','DateTime',True,TS),F('periodEndsAt','DateTime',True,TS),F('issuedAt','DateTime',False,TS),F('dueAt','DateTime',False,TS),F('paidAt','DateTime',True,TS),F('voidedAt','DateTime',True,TS),F('billingSnapshot','Json',False,'JsonB'),F('planSnapshot','Json',False,'JsonB'),F('createdAt','DateTime',False,TS,'now()')], unique=[['organizationId','invoiceNumber']], indexes=[['organizationId','status','dueAt'],['subscriptionId','createdAt']])
add('SubscriptionPayment',[
 F('id','String',False,U,'uuid()'),F('invoiceId','String',False,U),F('subscriptionId','String',False,U),F('provider','String',False,'VarChar(40)'),F('providerReference','String',False,'VarChar(160)'),F('providerTransactionId','String',True,'VarChar(160)'),F('amountMinor','BigInt'),F('currencyCode','String',False,'Char(3)'),F('status','PaymentStatus',False,None,'INITIATED'),F('initiatedAt','DateTime',False,TS,'now()'),F('resolvedAt','DateTime',True,TS),F('failureCode','String',True,'VarChar(80)'),F('failureReason','String',True,TEXT),F('providerMetadata','Json',True,'JsonB')], unique=[['providerReference']], indexes=[['invoiceId','status'],['subscriptionId','initiatedAt']])
add('PaymentWebhookEvent',[
 F('id','String',False,U,'uuid()'),F('provider','String',False,'VarChar(40)'),F('providerEventId','String',False,'VarChar(180)'),F('eventType','String',False,'VarChar(120)'),F('payloadHash','String',False,'VarChar(128)'),F('payloadJson','Json',True,'JsonB'),F('signatureVerifiedAt','DateTime',True,TS),F('processingStatus','WebhookProcessingStatus',False,None,'RECEIVED'),F('attemptCount','Int',False,None,'0'),F('receivedAt','DateTime',False,TS,'now()'),F('processedAt','DateTime',True,TS),F('lastError','String',True,TEXT),F('subscriptionPaymentId','String',True,U)], unique=[['provider','providerEventId']], indexes=[['processingStatus','receivedAt']])
add('SubscriptionEvent',[
 F('id','String',False,U,'uuid()'),F('subscriptionId','String',False,U),F('eventType','String',False,'VarChar(80)'),F('fromStatus','SubscriptionStatus',True),F('toStatus','SubscriptionStatus',True),F('actorType','SubscriptionActorType'),F('actorAccountId','String',True,U),F('sourceReference','String',True,'VarChar(180)'),F('metadataJson','Json',True,'JsonB'),F('occurredAt','DateTime',False,TS,'now()')], indexes=[['subscriptionId','occurredAt']])
add('OrganizationDomain',[
 F('id','String',False,U,'uuid()'),F('organizationId','String',False,U),F('branchId','String',True,U),F('hostname','String',False,'VarChar(253)'),F('domainType','DomainType',False,None,'CUSTOM_DOMAIN'),F('status','DomainStatus',False,None,'PENDING_VERIFICATION'),F('verificationMethod','DomainVerificationMethod',False,None,'DNS_TXT'),F('verificationTokenHash','String',True,'VarChar(128)'),F('verificationExpiresAt','DateTime',True,TS),F('verifiedAt','DateTime',True,TS),F('sslStatus','SslStatus',False,None,'NOT_REQUESTED'),F('isPrimary','Boolean',False,None,'false'),F('createdAt','DateTime',False,TS,'now()'),F('updatedAt','DateTime',False,TS,None,True),F('disabledAt','DateTime',True,TS)], unique=[['hostname']], indexes=[['organizationId','status'],['branchId','status']])
add('OrganizationUsageSnapshot',[
 F('id','String',False,U,'uuid()'),F('organizationId','String',False,U),F('capturedAt','DateTime',False,TS,'now()'),F('branchCount','Int',False,None,'0'),F('activeStudentCount','Int',False,None,'0'),F('activeStaffAccountCount','Int',False,None,'0'),F('activeCustomDomainCount','Int',False,None,'0'),F('storageBytes','BigInt',True),F('metricsJson','Json',True,'JsonB')], indexes=[['organizationId','capturedAt']])

# Composite unique keys used by tenant-aware foreign keys and audit provenance.
def ensure_unique(model, fields):
    if fields not in models[model]['unique']:
        models[model]['unique'].append(fields)
ensure_unique('StudentPromotionRecord', ['targetPlacementId'])
ensure_unique('AcademicTerm', ['branchId','academicSessionId','id'])
ensure_unique('ClassArm', ['branchId','schoolClassId','id'])
ensure_unique('StudentEnrollment', ['branchId','studentId','id'])
ensure_unique('StudentClassPlacement', ['branchId','studentEnrollmentId','id'])
ensure_unique('ClassSubject', ['branchId','schoolClassId','id'])
ensure_unique('ResultSheet', ['branchId','classSubjectId','id'])
ensure_unique('ResultSheetSubmission', ['branchId','resultSheetId','id'])
ensure_unique('Subscription', ['organizationId','id'])
ensure_unique('SubscriptionPlanPrice', ['planVersionId','id'])
ensure_unique('BillingInvoice', ['id','subscriptionId'])
# Scope-specific provider references are unique within a payment provider, not globally.
models['SubscriptionPayment']['unique'] = [u for u in models['SubscriptionPayment']['unique'] if u != ['providerReference']]
ensure_unique('SubscriptionPayment', ['provider','providerReference'])
# Each student can have only one result row in a sheet; each component is scored once per result.
ensure_unique('AssessmentScore', ['studentSubjectResultId','assessmentComponentId'])

# Relation descriptors: child, FK field, parent, child relation field, parent inverse field, unique inverse
relations=[]
def rel(c, fk, p, cf=None, pf=None, one=False, ondelete='RESTRICT'):
    if cf is None: cf = p[0].lower()+p[1:]
    if pf is None: pf = c[0].lower()+c[1:]+'s'
    relations.append((c,fk,p,cf,pf,one,ondelete))
# tenant/auth
rel('Branch','organizationId','SchoolOrganization','organization','branches')
rel('UserAccount','organizationId','SchoolOrganization','organization','userAccounts')
rel('UserAccount','branchId','Branch','branch','userAccounts')
rel('Role','organizationId','SchoolOrganization','organization','roles')
rel('Role','branchId','Branch','branch','roles',False,'RESTRICT')
rel('RolePermission','roleId','Role','role','rolePermissions',False,'CASCADE')
rel('RolePermission','permissionId','Permission','permission','rolePermissions',False,'CASCADE')
rel('AccountRole','accountId','UserAccount','account','accountRoles',False,'CASCADE')
rel('AccountRole','roleId','Role','role','accountRoles',False,'CASCADE')
rel('AccountRole','assignedByAccountId','UserAccount','assignedBy','roleAssignmentsMade')
rel('AuthSession','accountId','UserAccount','account','authSessions',False,'CASCADE')
# academic
rel('AcademicSession','branchId','Branch','branch','academicSessions')
rel('AcademicSession','createdByAccountId','UserAccount','createdBy','academicSessionsCreated')
rel('AcademicTerm','branchId','Branch','branch','academicTerms')
rel('AcademicTerm','academicSessionId','AcademicSession','academicSession','terms')
rel('SchoolClass','branchId','Branch','branch','schoolClasses')
rel('ClassArm','branchId','Branch','branch','classArms')
rel('ClassArm','schoolClassId','SchoolClass','schoolClass','arms')
rel('Student','branchId','Branch','branch','students')
rel('StudentEnrollment','branchId','Branch','branch','studentEnrollments')
rel('StudentEnrollment','studentId','Student','student','enrollments')
rel('StudentEnrollment','academicSessionId','AcademicSession','academicSession','studentEnrollments')
rel('StudentEnrollment','createdByAccountId','UserAccount','createdBy','studentEnrollmentsCreated')
rel('StudentClassPlacement','branchId','Branch','branch','studentClassPlacements')
rel('StudentClassPlacement','studentEnrollmentId','StudentEnrollment','studentEnrollment','classPlacements')
rel('StudentClassPlacement','schoolClassId','SchoolClass','schoolClass','studentPlacements')
rel('StudentClassPlacement','classArmId','ClassArm','classArm','studentPlacements')
rel('StudentClassPlacement','recordedByAccountId','UserAccount','recordedBy','placementsRecorded')
rel('Subject','branchId','Branch','branch','subjects')
rel('ClassSubject','branchId','Branch','branch','classSubjects')
rel('ClassSubject','schoolClassId','SchoolClass','schoolClass','classSubjects')
rel('ClassSubject','subjectId','Subject','subject','classSubjects')
rel('ClassSubject','academicSessionId','AcademicSession','academicSession','classSubjects')
rel('StudentPromotionRecord','branchId','Branch','branch','studentPromotionRecords')
rel('StudentPromotionRecord','studentId','Student','student','promotionRecords')
rel('StudentPromotionRecord','promotionTermId','AcademicTerm','promotionTerm','promotionRecords')
rel('StudentPromotionRecord','sourceEnrollmentId','StudentEnrollment','sourceEnrollment','promotionRecordsAsSource')
rel('StudentPromotionRecord','sourcePlacementId','StudentClassPlacement','sourcePlacement','promotionRecordsAsSource')
rel('StudentPromotionRecord','targetEnrollmentId','StudentEnrollment','targetEnrollment','promotionRecordsAsTarget',True)
rel('StudentPromotionRecord','targetPlacementId','StudentClassPlacement','targetPlacement','promotionRecordsAsTarget',True)
rel('StudentPromotionRecord','performedByAccountId','UserAccount','performedBy','studentPromotionsPerformed')
# teacher
rel('TeacherProfile','branchId','Branch','branch','teacherProfiles')
rel('TeacherProfile','accountId','UserAccount','account','teacherProfile',True)
rel('ClassTeacherAssignment','branchId','Branch','branch','classTeacherAssignments')
rel('ClassTeacherAssignment','teacherProfileId','TeacherProfile','teacherProfile','classTeacherAssignments')
rel('ClassTeacherAssignment','schoolClassId','SchoolClass','schoolClass','classTeacherAssignments')
rel('ClassTeacherAssignment','classArmId','ClassArm','classArm','classTeacherAssignments')
rel('ClassTeacherAssignment','academicSessionId','AcademicSession','academicSession','classTeacherAssignments')
rel('ClassTeacherAssignment','assignedByAccountId','UserAccount','assignedBy','classTeacherAssignmentsMade')
rel('TeachingAssignment','branchId','Branch','branch','teachingAssignments')
rel('TeachingAssignment','teacherProfileId','TeacherProfile','teacherProfile','teachingAssignments')
rel('TeachingAssignment','classSubjectId','ClassSubject','classSubject','teachingAssignments')
rel('TeachingAssignment','classArmId','ClassArm','classArm','teachingAssignments')
rel('TeachingAssignment','assignedByAccountId','UserAccount','assignedBy','teachingAssignmentsMade')
rel('TeachingAssignmentRequest','branchId','Branch','branch','teachingAssignmentRequests')
rel('TeachingAssignmentRequest','teacherProfileId','TeacherProfile','teacherProfile','teachingAssignmentRequests')
rel('TeachingAssignmentRequest','classSubjectId','ClassSubject','classSubject','teachingAssignmentRequests')
rel('TeachingAssignmentRequest','classArmId','ClassArm','classArm','teachingAssignmentRequests')
rel('TeachingAssignmentRequest','reviewedByAccountId','UserAccount','reviewedBy','teachingAssignmentRequestsReviewed')
# results
rel('BranchSettings','branchId','Branch','branch','branchSettings',True)
rel('GradingScale','branchId','Branch','branch','gradingScales')
rel('GradingScaleBand','branchId','Branch','branch','gradingScaleBands')
rel('GradingScaleBand','gradingScaleId','GradingScale','gradingScale','bands')
rel('AssessmentStructure','branchId','Branch','branch','assessmentStructures')
rel('AssessmentStructure','classSubjectId','ClassSubject','classSubject','assessmentStructures')
rel('AssessmentStructure','academicTermId','AcademicTerm','academicTerm','assessmentStructures')
rel('AssessmentStructure','gradingScaleId','GradingScale','gradingScale','assessmentStructures')
rel('AssessmentComponent','branchId','Branch','branch','assessmentComponents')
rel('AssessmentComponent','assessmentStructureId','AssessmentStructure','assessmentStructure','components')
rel('ResultSheet','branchId','Branch','branch','resultSheets')
rel('ResultSheet','classSubjectId','ClassSubject','classSubject','resultSheets')
rel('ResultSheet','academicTermId','AcademicTerm','academicTerm','resultSheets')
rel('ResultSheet','classArmId','ClassArm','classArm','resultSheets')
rel('ResultSheet','assessmentStructureId','AssessmentStructure','assessmentStructure','resultSheets')
rel('ResultSheet','createdByAccountId','UserAccount','createdBy','resultSheetsCreated')
rel('ResultSheet','submittedByAccountId','UserAccount','submittedBy','resultSheetsSubmitted')
rel('ResultSheet','publishedByAccountId','UserAccount','publishedBy','resultSheetsPublished')
rel('StudentSubjectResult','branchId','Branch','branch','studentSubjectResults')
rel('StudentSubjectResult','resultSheetId','ResultSheet','resultSheet','studentSubjectResults')
rel('StudentSubjectResult','studentEnrollmentId','StudentEnrollment','studentEnrollment','subjectResults')
rel('StudentSubjectResult','studentClassPlacementId','StudentClassPlacement','studentClassPlacement','subjectResults')
rel('AssessmentScore','branchId','Branch','branch','assessmentScores')
rel('AssessmentScore','studentSubjectResultId','StudentSubjectResult','studentSubjectResult','assessmentScores')
rel('AssessmentScore','assessmentComponentId','AssessmentComponent','assessmentComponent','assessmentScores')
rel('AssessmentScore','recordedByAccountId','UserAccount','recordedBy','scoresRecorded')
rel('ResultSheetSubmission','branchId','Branch','branch','resultSheetSubmissions')
rel('ResultSheetSubmission','resultSheetId','ResultSheet','resultSheet','submissions')
rel('ResultSheetSubmission','submitterAccountId','UserAccount','submitter','resultSubmissions')
rel('ResultSheetSubmission','classTeacherAssignmentId','ClassTeacherAssignment','classTeacherAssignment','resultSubmissions')
rel('ResultSheetSubmission','teachingAssignmentId','TeachingAssignment','teachingAssignment','resultSubmissions')
rel('ResultReview','branchId','Branch','branch','resultReviews')
rel('ResultReview','resultSheetId','ResultSheet','resultSheet','resultReviews')
rel('ResultReview','submissionId','ResultSheetSubmission','submission','reviews')
rel('ResultReview','reviewedByAccountId','UserAccount','reviewedBy','resultReviewsMade')
rel('ResultSheetVersion','branchId','Branch','branch','resultSheetVersions')
rel('ResultSheetVersion','resultSheetId','ResultSheet','resultSheet','versions')
rel('ResultSheetVersion','publishedByAccountId','UserAccount','publishedBy','resultVersionsPublished')
rel('ResultAuditLog','branchId','Branch','branch','resultAuditLogs')
rel('ResultAuditLog','resultSheetId','ResultSheet','resultSheet','auditLogs')
rel('ResultAuditLog','studentSubjectResultId','StudentSubjectResult','studentSubjectResult','auditLogs',False,'SET NULL')
rel('ResultAuditLog','assessmentScoreId','AssessmentScore','assessmentScore','auditLogs',False,'SET NULL')
rel('ResultAuditLog','actorAccountId','UserAccount','actor','resultAuditEvents')
# reports/portal
rel('ReportCardTemplate','branchId','Branch','branch','reportCardTemplates')
rel('ReportCardTemplate','createdByAccountId','UserAccount','createdBy','reportTemplatesCreated')
rel('ReportCardTemplateVersion','branchId','Branch','branch','reportCardTemplateVersions')
rel('ReportCardTemplateVersion','templateId','ReportCardTemplate','template','versions')
rel('ReportCardTemplateVersion','createdByAccountId','UserAccount','createdBy','reportTemplateVersionsCreated')
rel('ReportCardComment','branchId','Branch','branch','reportCardComments')
rel('ReportCardComment','studentEnrollmentId','StudentEnrollment','studentEnrollment','reportCardComments')
rel('ReportCardComment','academicTermId','AcademicTerm','academicTerm','reportCardComments')
rel('ReportCardComment','createdByAccountId','UserAccount','createdBy','reportCardCommentsCreated')
rel('ReportCardGenerationBatch','branchId','Branch','branch','reportCardGenerationBatches')
rel('ReportCardGenerationBatch','academicTermId','AcademicTerm','academicTerm','reportCardGenerationBatches')
rel('ReportCardGenerationBatch','schoolClassId','SchoolClass','schoolClass','reportCardGenerationBatches')
rel('ReportCardGenerationBatch','classArmId','ClassArm','classArm','reportCardGenerationBatches')
rel('ReportCardGenerationBatch','templateVersionId','ReportCardTemplateVersion','templateVersion','generationBatches')
rel('ReportCardGenerationBatch','startedByAccountId','UserAccount','startedBy','reportBatchesStarted')
rel('GeneratedReportCard','branchId','Branch','branch','generatedReportCards')
rel('GeneratedReportCard','generationBatchId','ReportCardGenerationBatch','generationBatch','generatedReportCards',False,'SET NULL')
rel('GeneratedReportCard','studentEnrollmentId','StudentEnrollment','studentEnrollment','generatedReportCards')
rel('GeneratedReportCard','academicTermId','AcademicTerm','academicTerm','generatedReportCards')
rel('GeneratedReportCard','templateVersionId','ReportCardTemplateVersion','templateVersion','generatedReportCards')
rel('GeneratedReportCard','generatedByAccountId','UserAccount','generatedBy','reportsGenerated')
rel('GeneratedReportCard','publishedByAccountId','UserAccount','publishedBy','reportsPublished')
rel('GeneratedReportCard','supersedesId','GeneratedReportCard','supersedes','supersededBy',False,'SET NULL')
rel('GeneratedReportCard','revokedByAccountId','UserAccount','revokedBy','reportsRevoked')
rel('StudentPortalAccount','branchId','Branch','branch','studentPortalAccounts')
rel('StudentPortalAccount','studentId','Student','student','portalAccount',True)
rel('StudentPortalAccount','accountId','UserAccount','account','studentPortalAccount',True)
rel('StudentPortalAccount','createdByAccountId','UserAccount','createdBy','studentPortalAccountsCreated')
rel('StudentPortalSettings','branchId','Branch','branch','studentPortalSettings',True)
rel('StudentPortalSettings','updatedByAccountId','UserAccount','updatedBy','studentPortalSettingsUpdated')
# SaaS
rel('OrganizationBillingProfile','organizationId','SchoolOrganization','organization','billingProfile',True)
rel('SubscriptionPlanVersion','planId','SubscriptionPlan','plan','versions')
rel('SubscriptionPlanPrice','planVersionId','SubscriptionPlanVersion','planVersion','prices')
rel('PlanEntitlement','planVersionId','SubscriptionPlanVersion','planVersion','entitlements')
rel('Subscription','organizationId','SchoolOrganization','organization','subscriptions')
rel('Subscription','planVersionId','SubscriptionPlanVersion','planVersion','subscriptions')
rel('Subscription','planPriceId','SubscriptionPlanPrice','planPrice','subscriptions')
rel('BillingInvoice','organizationId','SchoolOrganization','organization','billingInvoices')
rel('BillingInvoice','subscriptionId','Subscription','subscription','billingInvoices')
rel('SubscriptionPayment','invoiceId','BillingInvoice','invoice','payments')
rel('SubscriptionPayment','subscriptionId','Subscription','subscription','payments')
rel('PaymentWebhookEvent','subscriptionPaymentId','SubscriptionPayment','subscriptionPayment','webhookEvents')
rel('SubscriptionEvent','subscriptionId','Subscription','subscription','events')
rel('SubscriptionEvent','actorAccountId','UserAccount','actorAccount','subscriptionEvents')
rel('OrganizationDomain','organizationId','SchoolOrganization','organization','domains')
rel('OrganizationDomain','branchId','Branch','branch','domains')
rel('OrganizationUsageSnapshot','organizationId','SchoolOrganization','organization','usageSnapshots')

# Enum catalog
ENUMS={
'OrganizationStatus':['SETUP','ACTIVE','SUSPENDED','ARCHIVED'],
'BranchStatus':['ACTIVE','SUSPENDED','ARCHIVED'],
'AccountScope':['PLATFORM','ORGANIZATION','BRANCH'],
'AccountStatus':['PENDING_ACTIVATION','ACTIVE','SUSPENDED','LOCKED'],
'AcademicSessionStatus':['DRAFT','UPCOMING','ACTIVE','COMPLETED','ARCHIVED'],
'AcademicTermStatus':['DRAFT','UPCOMING','ACTIVE','COMPLETED'],
'RecordStatus':['ACTIVE','ARCHIVED'],
'StudentStatus':['ACTIVE','INACTIVE','WITHDRAWN','TRANSFERRED','GRADUATED'],
'EnrollmentStatus':['ACTIVE','COMPLETED','WITHDRAWN','TRANSFERRED_OUT','CANCELLED'],
'PlacementChangeReason':['INITIAL','INTRA_SESSION_TRANSFER','PROMOTION','REPEAT','MANUAL_PLACEMENT'],
'EmploymentType':['FULL_TIME','PART_TIME','CONTRACT','OTHER'],
'EmploymentStatus':['ACTIVE','INACTIVE','LEFT'],
'AssignmentStatus':['ACTIVE','ENDED','REVOKED'],
'AssignmentSource':['DIRECT','APPROVED_REQUEST'],
'TeachingRequestStatus':['PENDING','APPROVED','REJECTED','WITHDRAWN'],
'ResultEntryMode':['CLASS_TEACHER','SUBJECT_TEACHER'],
'ApprovalMode':['REQUIRES_APPROVAL','DIRECT_PUBLISH'],
'ScoreTreatment':['ZERO','EXCLUDE','REQUIRE_RESOLUTION'],
'GradingScaleStatus':['DRAFT','ACTIVE','ARCHIVED'],
'AssessmentStructureStatus':['DRAFT','ACTIVE','LOCKED'],
'ResultSheetStatus':['DRAFT','SUBMITTED','UNDER_CLASS_TEACHER_REVIEW','UNDER_BRANCH_REVIEW','APPROVED','RETURNED_FOR_CORRECTION','PUBLISHED','REOPENED'],
'AssessmentEntryStatus':['SCORED','ABSENT','EXCUSED'],
'SubmissionStatus':['SUBMITTED','ACCEPTED','RETURNED_FOR_CORRECTION','SUPERSEDED'],
'ReviewStage':['CLASS_TEACHER_REVIEW','BRANCH_APPROVAL'],
'ReviewDecision':['APPROVED','RETURNED_FOR_CORRECTION'],
'TemplateVersionStatus':['DRAFT','ACTIVE','RETIRED'],
'ReportCommentType':['CLASS_TEACHER','BRANCH_HEAD','GENERAL'],
'GenerationBatchStatus':['QUEUED','PROCESSING','COMPLETED','PARTIAL_FAILURE','FAILED'],
'GeneratedReportStatus':['GENERATED','PUBLISHED','SUPERSEDED','REVOKED'],
'BillingInterval':['MONTHLY','YEARLY'],
'EntitlementValueType':['BOOLEAN','INTEGER','TEXT'],
'PlanVersionStatus':['DRAFT','PUBLISHED','RETIRED'],
'SubscriptionStatus':['TRIALING','ACTIVE','PAST_DUE','GRACE_PERIOD','SUSPENDED','CANCELED','EXPIRED'],
'InvoiceStatus':['DRAFT','OPEN','PAID','OVERDUE','VOID','UNCOLLECTIBLE'],
'PaymentStatus':['INITIATED','PENDING','SUCCESS','FAILED','REFUNDED','PARTIALLY_REFUNDED'],
'WebhookProcessingStatus':['RECEIVED','PROCESSING','PROCESSED','FAILED','IGNORED'],
'SubscriptionActorType':['USER','PLATFORM_ADMIN','PAYMENT_PROVIDER','SYSTEM'],
'DomainType':['CUSTOM_DOMAIN'],
'DomainStatus':['PENDING_VERIFICATION','VERIFIED','ACTIVE','FAILED','DISABLED'],
'DomainVerificationMethod':['DNS_TXT'],
'SslStatus':['NOT_REQUESTED','PENDING','ACTIVE','FAILED'],
}

# Helpers for Prisma and SQL

def camel_to_snake(s): return snake(s)
def prisma_field(field):
 n,t,opt,db,default,updated=field
 s=f'  {n} {t}'+('?' if opt else '')
 if n == 'id': s += ' @id'
 if default is not None:
  if isinstance(default, str) and default not in ENUMS.get(t,[]) and default not in ('uuid()','now()','true','false') and not re.fullmatch(r'-?\d+', default):
   s+=f' @default(\"{default}\")'
  else:
   s+=f' @default({default})'
 if updated: s+=' @updatedAt'
 if db: s+=f' @db.{db}'
 if n!='id' and camel_to_snake(n)!=n: s+=f' @map("{camel_to_snake(n)}")'
 return s
# relation fields and inverse fields
child_rel_fields={m:[] for m in models}; parent_rel_fields={m:[] for m in models}
for c,fk,p,cf,pf,one,ondelete in relations:
    rname=f'{c}_{fk}_{p}'
    child_rel_fields[c].append(f'  {cf} {p}{"?" if models[c]["fields"][[x[0] for x in models[c]["fields"]].index(fk)][2] else ""} @relation("{rname}", fields: [{fk}], references: [id], onDelete: {"Cascade" if ondelete=="CASCADE" else "SetNull" if ondelete=="SET NULL" else "Restrict"})')
    typ=f'{c}{"?" if one else "[]"}'
    parent_rel_fields[p].append(f'  {pf} {typ} @relation("{rname}")')

header='''// BOLXOLVE School Management Platform — Stage 8 schema baseline
// Generated as the Stage 8 implementation baseline for Working Specification v1.9.
// Tenant integrity beyond simple FKs is applied in the reviewed SQL migrations.
// Do not use `db push` in shared or production environments; use Prisma Migrate.

generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

datasource db {
  provider = "postgresql"
}
'''
for en,vals in ENUMS.items():
 header+=f'\nenum {en} {{\n'+''.join(f'  {v}\n' for v in vals)+f'  @@map("{snake(en)}")\n}}\n'
body=''
for name,data in models.items():
 body+=f'\nmodel {name} {{\n'
 body+='\n'.join(prisma_field(x) for x in data['fields'])+'\n'
 body+='\n'.join(child_rel_fields[name]+parent_rel_fields[name])+'\n'
 for u in data['unique']:
  body+='  @@unique(['+', '.join(u)+'])\n'
 for ix in data['indexes']:
  body+='  @@index(['+', '.join(ix)+'])\n'
 body+=f'  @@map("{data["table"]}")\n}}\n'
(ROOT/'prisma'/'schema.prisma').write_text(header+body)

# Generate initial SQL from the same field catalogue.
def sql_type(field):
 n,t,opt,db,default,updated=field
 if db:
  d=db.lower()
  if d=='uuid': return 'UUID'
  if d.startswith('varchar'): return d.upper()
  if d=='text': return 'TEXT'
  if d.startswith('timestamptz'): return 'TIMESTAMPTZ(6)'
  if d=='date': return 'DATE'
  if d.startswith('decimal'): return d.upper()
  if d=='jsonb': return 'JSONB'
  if d.startswith('char'): return d.upper()
 if t=='String': return 'TEXT'
 if t=='Int': return 'INTEGER'
 if t=='BigInt': return 'BIGINT'
 if t=='Boolean': return 'BOOLEAN'
 if t=='DateTime': return 'TIMESTAMPTZ(6)'
 if t=='Decimal': return 'NUMERIC'
 if t=='Json': return 'JSONB'
 if t in ENUMS: return snake(t).upper()
 raise ValueError((field))
def sql_default(field):
 n,t,opt,db,default,updated=field
 if n=='id': return ' DEFAULT gen_random_uuid()'
 if default is None: return ''
 if default=='uuid()': return ' DEFAULT gen_random_uuid()'
 if default=='now()': return ' DEFAULT CURRENT_TIMESTAMP'
 if default in ['true','false'] or re.fullmatch(r'-?\d+',str(default)): return f' DEFAULT {default}'
 if default in ENUMS.get(t,[]): return f" DEFAULT '{default}'"
 if isinstance(default, str): return " DEFAULT '" + default.replace("'", "''") + "'"
 return ''
lines=['-- Initial database schema generated from Stage 8 schema catalogue.','-- PostgreSQL 13+ provides gen_random_uuid() natively; no extension is required.','']
for en,vals in ENUMS.items():
 lines.append(f'CREATE TYPE {snake(en)} AS ENUM ('+', '.join("'"+v+"'" for v in vals)+');')
lines.append('')
for name,data in models.items():
 cols=[]
 for fld in data['fields']:
  n,t,opt,db,default,updated=fld
  col=camel_to_snake(n)+' '+sql_type(fld)
  if not opt: col+=' NOT NULL'
  col+=sql_default(fld)
  if n=='id': col+=' PRIMARY KEY'
  cols.append('  '+col)
 # FK constraints
 for c,fk,p,cf,pf,one,ondelete in relations:
  if c==name:
   cols.append(f'  CONSTRAINT fk_{data["table"]}_{camel_to_snake(fk)} FOREIGN KEY ({camel_to_snake(fk)}) REFERENCES {models[p]["table"]}(id) ON DELETE {ondelete.replace("SET NULL","SET NULL")} ON UPDATE CASCADE')
 lines.append(f'CREATE TABLE {data["table"]} (\n'+',\n'.join(cols)+'\n);')
 # add unique constraints and indexes
 for j,u in enumerate(data['unique']):
  fields=', '.join(camel_to_snake(x) for x in u)
  ix_name=f'uq_{data["table"]}_'+'_'.join(camel_to_snake(x) for x in u)
  lines.append(f'CREATE UNIQUE INDEX {ix_name} ON {data["table"]} ({fields});')
 for j,ix in enumerate(data['indexes']):
  fields=', '.join(camel_to_snake(x) for x in ix)
  ix_name=f'ix_{data["table"]}_'+'_'.join(camel_to_snake(x) for x in ix)
  lines.append(f'CREATE INDEX {ix_name} ON {data["table"]} ({fields});')
 lines.append('')
(ROOT/'prisma'/'migrations'/'0001_init'/'migration.sql').write_text('\n'.join(lines))

# Build integrity migration: tenant composites, checks, partial indexes, and invariants.
checks=[]
def add_check(table,name,expr): checks.append(f'ALTER TABLE {table} ADD CONSTRAINT {name} CHECK ({expr});')
# Scope/account integrity
add_check('user_account','ck_user_account_scope',"(scope_type = 'PLATFORM' AND organization_id IS NULL AND branch_id IS NULL) OR (scope_type = 'ORGANIZATION' AND organization_id IS NOT NULL AND branch_id IS NULL) OR (scope_type = 'BRANCH' AND branch_id IS NOT NULL AND organization_id IS NULL)")
add_check('role','ck_role_scope',"(scope_type = 'PLATFORM' AND organization_id IS NULL AND branch_id IS NULL) OR (scope_type = 'ORGANIZATION' AND organization_id IS NOT NULL AND branch_id IS NULL) OR (scope_type = 'BRANCH' AND branch_id IS NOT NULL AND organization_id IS NULL)")
add_check('academic_session','ck_academic_session_dates','start_date <= end_date')
add_check('academic_term','ck_academic_term_dates','start_date <= end_date')
add_check('grading_scale_band','ck_grading_scale_band_range','min_percentage >= 0 AND min_percentage < max_percentage AND max_percentage <= 100')
add_check('assessment_component','ck_assessment_component_max_score','max_score > 0')
add_check('assessment_score','ck_assessment_score_status','(entry_status = \'SCORED\' AND score IS NOT NULL AND score >= 0) OR (entry_status IN (\'ABSENT\', \'EXCUSED\') AND score IS NULL)')
add_check('student_subject_result','ck_student_result_values','(total_score IS NULL OR total_score >= 0) AND (percentage IS NULL OR (percentage >= 0 AND percentage <= 100))')
add_check('plan_entitlement','ck_plan_entitlement_value','(value_type = \'BOOLEAN\' AND boolean_value IS NOT NULL AND integer_value IS NULL AND text_value IS NULL AND is_unlimited = FALSE) OR (value_type = \'INTEGER\' AND boolean_value IS NULL AND text_value IS NULL AND ((is_unlimited = TRUE AND integer_value IS NULL) OR (is_unlimited = FALSE AND integer_value IS NOT NULL))) OR (value_type = \'TEXT\' AND boolean_value IS NULL AND integer_value IS NULL AND text_value IS NOT NULL AND is_unlimited = FALSE)')
add_check('billing_invoice','ck_billing_invoice_amounts','subtotal_minor >= 0 AND tax_minor >= 0 AND discount_minor >= 0 AND total_minor >= 0 AND total_minor = subtotal_minor + tax_minor - discount_minor')
add_check('subscription_payment','ck_subscription_payment_amount','amount_minor >= 0')
add_check('organization_usage_snapshot','ck_usage_counts_nonnegative','branch_count >= 0 AND active_student_count >= 0 AND active_staff_account_count >= 0 AND active_custom_domain_count >= 0 AND (storage_bytes IS NULL OR storage_bytes >= 0)')
add_check('result_sheet_submission','ck_result_submission_assignment_source','(class_teacher_assignment_id IS NOT NULL AND teaching_assignment_id IS NULL) OR (class_teacher_assignment_id IS NULL AND teaching_assignment_id IS NOT NULL)')
# tenant compound FK safeguards; referenced tables have unique (branch_id,id) via explicit unique in schema/SQL
for name, m in models.items():
 if any(f[0]=='branchId' for f in m['fields']):
  # Unique branch_id/id is added in schema if not already specified.
  pass
# ensure branch composite unique on all branch-owned models
for name,data in models.items():
 if any(f[0]=='branchId' for f in data['fields']) and ['branchId','id'] not in data['unique']:
  lines # no-op; we'll add SQL below
# Composite key indexes required for tenant-bound FK targets
extra=[]
for name,data in models.items():
 if any(f[0]=='branchId' for f in data['fields']) and ['branchId','id'] not in data['unique']:
  extra.append(f'CREATE UNIQUE INDEX uq_{data["table"]}_branch_id ON {data["table"]} (branch_id, id);')
# composite FKs for same-branch ownership (additional to ordinary Prisma-generated FKs)
cfks=[
 ('academic_term','branch_id, academic_session_id','academic_session','branch_id, id','academic_term_session_tenant_fk'),
 ('class_arm','branch_id, school_class_id','school_class','branch_id, id','class_arm_class_tenant_fk'),
 ('student_enrollment','branch_id, student_id','student','branch_id, id','enrollment_student_tenant_fk'),
 ('student_enrollment','branch_id, academic_session_id','academic_session','branch_id, id','enrollment_session_tenant_fk'),
 ('student_class_placement','branch_id, student_enrollment_id','student_enrollment','branch_id, id','placement_enrollment_tenant_fk'),
 ('student_class_placement','branch_id, school_class_id','school_class','branch_id, id','placement_class_tenant_fk'),
 ('class_subject','branch_id, school_class_id','school_class','branch_id, id','class_subject_class_tenant_fk'),
 ('class_subject','branch_id, subject_id','subject','branch_id, id','class_subject_subject_tenant_fk'),
 ('class_subject','branch_id, academic_session_id','academic_session','branch_id, id','class_subject_session_tenant_fk'),
 ('teacher_profile','branch_id, account_id','user_account','branch_id, id','teacher_profile_account_tenant_fk'),
 ('class_teacher_assignment','branch_id, teacher_profile_id','teacher_profile','branch_id, id','class_teacher_teacher_tenant_fk'),
 ('class_teacher_assignment','branch_id, school_class_id','school_class','branch_id, id','class_teacher_class_tenant_fk'),
 ('class_teacher_assignment','branch_id, academic_session_id','academic_session','branch_id, id','class_teacher_session_tenant_fk'),
 ('teaching_assignment','branch_id, teacher_profile_id','teacher_profile','branch_id, id','teaching_assignment_teacher_tenant_fk'),
 ('teaching_assignment','branch_id, class_subject_id','class_subject','branch_id, id','teaching_assignment_subject_tenant_fk'),
 ('teaching_assignment_request','branch_id, teacher_profile_id','teacher_profile','branch_id, id','teaching_request_teacher_tenant_fk'),
 ('teaching_assignment_request','branch_id, class_subject_id','class_subject','branch_id, id','teaching_request_subject_tenant_fk'),
 ('grading_scale_band','branch_id, grading_scale_id','grading_scale','branch_id, id','grading_band_scale_tenant_fk'),
 ('assessment_structure','branch_id, class_subject_id','class_subject','branch_id, id','assessment_structure_subject_tenant_fk'),
 ('assessment_structure','branch_id, academic_term_id','academic_term','branch_id, id','assessment_structure_term_tenant_fk'),
 ('assessment_component','branch_id, assessment_structure_id','assessment_structure','branch_id, id','assessment_component_structure_tenant_fk'),
 ('result_sheet','branch_id, class_subject_id','class_subject','branch_id, id','result_sheet_subject_tenant_fk'),
 ('result_sheet','branch_id, academic_term_id','academic_term','branch_id, id','result_sheet_term_tenant_fk'),
 ('result_sheet','branch_id, assessment_structure_id','assessment_structure','branch_id, id','result_sheet_structure_tenant_fk'),
 ('student_subject_result','branch_id, result_sheet_id','result_sheet','branch_id, id','student_result_sheet_tenant_fk'),
 ('student_subject_result','branch_id, student_enrollment_id','student_enrollment','branch_id, id','student_result_enrollment_tenant_fk'),
 ('student_subject_result','branch_id, student_class_placement_id','student_class_placement','branch_id, id','student_result_placement_tenant_fk'),
 ('assessment_score','branch_id, student_subject_result_id','student_subject_result','branch_id, id','assessment_score_result_tenant_fk'),
 ('assessment_score','branch_id, assessment_component_id','assessment_component','branch_id, id','assessment_score_component_tenant_fk'),
 ('result_sheet_submission','branch_id, result_sheet_id','result_sheet','branch_id, id','submission_sheet_tenant_fk'),
 ('result_review','branch_id, result_sheet_id','result_sheet','branch_id, id','review_sheet_tenant_fk'),
 ('result_sheet_version','branch_id, result_sheet_id','result_sheet','branch_id, id','result_version_sheet_tenant_fk'),
 ('result_audit_log','branch_id, result_sheet_id','result_sheet','branch_id, id','result_audit_sheet_tenant_fk'),
 ('report_card_template_version','branch_id, template_id','report_card_template','branch_id, id','template_version_template_tenant_fk'),
 ('report_card_generation_batch','branch_id, academic_term_id','academic_term','branch_id, id','report_batch_term_tenant_fk'),
 ('report_card_generation_batch','branch_id, school_class_id','school_class','branch_id, id','report_batch_class_tenant_fk'),
 ('generated_report_card','branch_id, student_enrollment_id','student_enrollment','branch_id, id','generated_report_enrollment_tenant_fk'),
 ('generated_report_card','branch_id, academic_term_id','academic_term','branch_id, id','generated_report_term_tenant_fk'),
 ('student_portal_account','branch_id, student_id','student','branch_id, id','portal_student_tenant_fk'),
 ('organization_domain','organization_id, branch_id','branch','organization_id, id','organization_domain_branch_owner_fk'),
]
# Branch(organization_id,id) is already emitted from its Prisma @@unique definition.
for a,b,c,d,n in cfks:
 extra.append(f'ALTER TABLE {a} ADD CONSTRAINT {n} FOREIGN KEY ({b}) REFERENCES {c} ({d}) ON DELETE RESTRICT ON UPDATE CASCADE;')
# nullable unique scope for result sheets and partial temporal uniqueness
extra += [
 "CREATE UNIQUE INDEX uq_result_sheet_whole_class ON result_sheet (class_subject_id, academic_term_id) WHERE class_arm_id IS NULL;",
 "CREATE UNIQUE INDEX uq_result_sheet_arm ON result_sheet (class_subject_id, academic_term_id, class_arm_id) WHERE class_arm_id IS NOT NULL;",
 "CREATE UNIQUE INDEX uq_active_session_per_branch ON academic_session (branch_id) WHERE status = 'ACTIVE';",
 "CREATE UNIQUE INDEX uq_promotion_term_per_session ON academic_term (academic_session_id) WHERE is_promotion_term = TRUE;",
 "CREATE UNIQUE INDEX uq_current_placement_per_enrollment ON student_class_placement (student_enrollment_id) WHERE effective_to IS NULL;",
 "CREATE UNIQUE INDEX uq_active_plan_subscription_per_org ON subscription (organization_id) WHERE status IN ('TRIALING','ACTIVE','PAST_DUE','GRACE_PERIOD','SUSPENDED');",
 "CREATE UNIQUE INDEX uq_primary_class_teacher_scope ON class_teacher_assignment (branch_id, academic_session_id, school_class_id, COALESCE(class_arm_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE status = 'ACTIVE';",
 "CREATE UNIQUE INDEX uq_primary_subject_teacher_scope ON teaching_assignment (branch_id, class_subject_id, COALESCE(class_arm_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE status = 'ACTIVE';",
 "CREATE UNIQUE INDEX uq_pending_teaching_request_scope ON teaching_assignment_request (teacher_profile_id, class_subject_id, COALESCE(class_arm_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE status = 'PENDING';",
 "CREATE UNIQUE INDEX uq_template_one_active_version ON report_card_template_version (template_id) WHERE status = 'ACTIVE';",
 "CREATE UNIQUE INDEX uq_one_primary_domain_per_target_org ON organization_domain (organization_id) WHERE branch_id IS NULL AND is_primary = TRUE AND status = 'ACTIVE';",
 "CREATE UNIQUE INDEX uq_one_primary_domain_per_target_branch ON organization_domain (branch_id) WHERE branch_id IS NOT NULL AND is_primary = TRUE AND status = 'ACTIVE';",
 "CREATE INDEX ix_result_sheet_submission_authority ON result_sheet_submission (branch_id, class_teacher_assignment_id, teaching_assignment_id);",
]
# Scope ownership and safe cross-tenant consistency for branch-linked domain records.
# Some complex whole-class-vs-arm overlap invariants remain transaction/service guarded and are documented.
# Case-normalized identifiers and scoped uniqueness.
extra += [
 "CREATE UNIQUE INDEX uq_school_organization_slug_ci ON school_organization (lower(slug));",
 "CREATE UNIQUE INDEX uq_branch_slug_ci ON branch (organization_id, lower(slug));",
 "CREATE UNIQUE INDEX uq_user_account_username_ci ON user_account (lower(username));",
 "CREATE UNIQUE INDEX uq_permission_key_ci ON permission (lower(key));",
 "CREATE UNIQUE INDEX uq_organization_domain_hostname_ci ON organization_domain (lower(hostname));",
 "CREATE UNIQUE INDEX uq_student_admission_number_ci ON student (branch_id, lower(admission_number));",
 "CREATE UNIQUE INDEX uq_role_platform_name_ci ON role (lower(name)) WHERE scope_type = 'PLATFORM';",
 "CREATE UNIQUE INDEX uq_role_org_name_ci ON role (organization_id, lower(name)) WHERE scope_type = 'ORGANIZATION';",
 "CREATE UNIQUE INDEX uq_role_branch_name_ci ON role (branch_id, lower(name)) WHERE scope_type = 'BRANCH';",
 "ALTER TABLE user_account ADD CONSTRAINT ck_user_account_username_lower CHECK (username = lower(username));",
 "ALTER TABLE school_organization ADD CONSTRAINT ck_organization_slug_lower CHECK (slug = lower(slug));",
 "ALTER TABLE branch ADD CONSTRAINT ck_branch_slug_lower CHECK (slug = lower(slug));",
 "ALTER TABLE organization_domain ADD CONSTRAINT ck_domain_hostname_lower CHECK (hostname = lower(hostname));",
 "ALTER TABLE class_teacher_assignment ADD CONSTRAINT ck_class_teacher_assignment_dates CHECK (effective_to IS NULL OR effective_to > effective_from);",
 "ALTER TABLE teaching_assignment ADD CONSTRAINT ck_teaching_assignment_dates CHECK (effective_to IS NULL OR effective_to > effective_from);",
 "ALTER TABLE subscription_plan_price ADD CONSTRAINT ck_plan_price_nonnegative CHECK (amount_minor >= 0);",
 "ALTER TABLE generated_report_card ADD CONSTRAINT ck_report_file_size_nonnegative CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0);",
]
# Additional compound FKs ensure child records cannot point across tenant/session boundaries.
extra += [
 "ALTER TABLE class_teacher_assignment ADD CONSTRAINT fk_class_teacher_arm_matches_class FOREIGN KEY (branch_id, school_class_id, class_arm_id) REFERENCES class_arm (branch_id, school_class_id, id) ON DELETE RESTRICT ON UPDATE CASCADE;",
 "ALTER TABLE student_class_placement ADD CONSTRAINT fk_placement_arm_matches_class FOREIGN KEY (branch_id, school_class_id, class_arm_id) REFERENCES class_arm (branch_id, school_class_id, id) ON DELETE RESTRICT ON UPDATE CASCADE;",
 "ALTER TABLE student_promotion_record ADD CONSTRAINT fk_promotion_source_student_enrollment FOREIGN KEY (branch_id, student_id, source_enrollment_id) REFERENCES student_enrollment (branch_id, student_id, id) ON DELETE RESTRICT ON UPDATE CASCADE;",
 "ALTER TABLE student_promotion_record ADD CONSTRAINT fk_promotion_target_student_enrollment FOREIGN KEY (branch_id, student_id, target_enrollment_id) REFERENCES student_enrollment (branch_id, student_id, id) ON DELETE RESTRICT ON UPDATE CASCADE;",
 "ALTER TABLE student_promotion_record ADD CONSTRAINT fk_promotion_source_placement FOREIGN KEY (branch_id, source_enrollment_id, source_placement_id) REFERENCES student_class_placement (branch_id, student_enrollment_id, id) ON DELETE RESTRICT ON UPDATE CASCADE;",
 "ALTER TABLE student_promotion_record ADD CONSTRAINT fk_promotion_target_placement FOREIGN KEY (branch_id, target_enrollment_id, target_placement_id) REFERENCES student_class_placement (branch_id, student_enrollment_id, id) ON DELETE RESTRICT ON UPDATE CASCADE;",
 "ALTER TABLE result_sheet_submission ADD CONSTRAINT fk_submission_class_teacher_assignment FOREIGN KEY (branch_id, class_teacher_assignment_id) REFERENCES class_teacher_assignment (branch_id, id) ON DELETE RESTRICT ON UPDATE CASCADE;",
 "ALTER TABLE result_sheet_submission ADD CONSTRAINT fk_submission_teaching_assignment FOREIGN KEY (branch_id, teaching_assignment_id) REFERENCES teaching_assignment (branch_id, id) ON DELETE RESTRICT ON UPDATE CASCADE;",
 "ALTER TABLE result_review ADD CONSTRAINT fk_review_exact_submission_sheet FOREIGN KEY (branch_id, result_sheet_id, submission_id) REFERENCES result_sheet_submission (branch_id, result_sheet_id, id) ON DELETE RESTRICT ON UPDATE CASCADE;",
 "ALTER TABLE student_portal_account ADD CONSTRAINT fk_student_portal_branch_account FOREIGN KEY (branch_id, account_id) REFERENCES user_account (branch_id, id) ON DELETE RESTRICT ON UPDATE CASCADE;",
 "ALTER TABLE report_card_generation_batch ADD CONSTRAINT fk_report_batch_arm_matches_class FOREIGN KEY (branch_id, school_class_id, class_arm_id) REFERENCES class_arm (branch_id, school_class_id, id) ON DELETE RESTRICT ON UPDATE CASCADE;",
 "ALTER TABLE subscription ADD CONSTRAINT fk_subscription_plan_price_version FOREIGN KEY (plan_version_id, plan_price_id) REFERENCES subscription_plan_price (plan_version_id, id) ON DELETE RESTRICT ON UPDATE CASCADE;",
 "ALTER TABLE billing_invoice ADD CONSTRAINT fk_invoice_org_subscription FOREIGN KEY (organization_id, subscription_id) REFERENCES subscription (organization_id, id) ON DELETE RESTRICT ON UPDATE CASCADE;",
 "ALTER TABLE subscription_payment ADD CONSTRAINT fk_payment_invoice_subscription FOREIGN KEY (invoice_id, subscription_id) REFERENCES billing_invoice (id, subscription_id) ON DELETE RESTRICT ON UPDATE CASCADE;",
]
# Cross-row checks that cannot be represented by a simple FK are enforced in the service layer
# and covered by integration tests: assignment-to-ClassSubject/arm matching, result sheet
# term/session matching, promotion-term/session matching, and score <= component maximum.

integrity=['-- Tenant and workflow integrity constraints (reviewed custom SQL).','-- This migration supplements standard Prisma-generated foreign keys.','']+extra+['']+checks+['']
(ROOT/'prisma'/'migrations'/'0002_integrity'/'migration.sql').write_text('\n'.join(integrity))

# Generate a lightweight SQL smoke test file.
smoke='''-- Run against a disposable PostgreSQL 18 test database after migrations.
-- Expected failures are wrapped in DO blocks and converted to explicit assertions.
DO $$
DECLARE org_id uuid; branch_a uuid; branch_b uuid; session_id uuid; class_id uuid; subj_b uuid;
BEGIN
  INSERT INTO school_organization (name, slug, status, country, timezone)
  VALUES ('Tenant A', 'tenant-a-test-' || gen_random_uuid()::text, 'ACTIVE', 'Nigeria', 'Africa/Lagos') RETURNING id INTO org_id;
  INSERT INTO branch (organization_id, name, code, slug, status)
  VALUES (org_id, 'Branch A', 'A', 'branch-a-' || gen_random_uuid()::text, 'ACTIVE') RETURNING id INTO branch_a;
  INSERT INTO branch (organization_id, name, code, slug, status)
  VALUES (org_id, 'Branch B', 'B', 'branch-b-' || gen_random_uuid()::text, 'ACTIVE') RETURNING id INTO branch_b;
  INSERT INTO academic_session (branch_id, name, start_date, end_date, status, created_by_account_id)
  VALUES (branch_a, 'Test Session', DATE '2026-09-01', DATE '2027-07-31', 'DRAFT',
    (SELECT id FROM user_account WHERE FALSE LIMIT 1))
  RETURNING id INTO session_id;
END $$;
'''
# Replace with better constraints test: user account scope check & cross-branch student session FK are tested in TS integration test.
(ROOT/'tests'/'smoke.sql').write_text('-- Execute after migrations. See tenant-integrity.test.ts for isolated fixtures.\nSELECT current_database(), version();\nSELECT COUNT(*) AS core_tables FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = \'BASE TABLE\';\n')

print('models',len(models),'relations',len(relations),'schema bytes',(ROOT/'prisma'/'schema.prisma').stat().st_size,'sql bytes',(ROOT/'prisma'/'migrations'/'0001_init'/'migration.sql').stat().st_size)
