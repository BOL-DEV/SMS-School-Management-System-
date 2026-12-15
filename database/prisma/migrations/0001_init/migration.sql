-- Initial database schema generated from Stage 8 schema catalogue.
-- PostgreSQL 13+ provides gen_random_uuid() natively; no extension is required.

CREATE TYPE organization_status AS ENUM ('SETUP', 'ACTIVE', 'SUSPENDED', 'ARCHIVED');
CREATE TYPE branch_status AS ENUM ('ACTIVE', 'SUSPENDED', 'ARCHIVED');
CREATE TYPE account_scope AS ENUM ('PLATFORM', 'ORGANIZATION', 'BRANCH');
CREATE TYPE account_status AS ENUM ('PENDING_ACTIVATION', 'ACTIVE', 'SUSPENDED', 'LOCKED');
CREATE TYPE academic_session_status AS ENUM ('DRAFT', 'UPCOMING', 'ACTIVE', 'COMPLETED', 'ARCHIVED');
CREATE TYPE academic_term_status AS ENUM ('DRAFT', 'UPCOMING', 'ACTIVE', 'COMPLETED');
CREATE TYPE record_status AS ENUM ('ACTIVE', 'ARCHIVED');
CREATE TYPE student_status AS ENUM ('ACTIVE', 'INACTIVE', 'WITHDRAWN', 'TRANSFERRED', 'GRADUATED');
CREATE TYPE enrollment_status AS ENUM ('ACTIVE', 'COMPLETED', 'WITHDRAWN', 'TRANSFERRED_OUT', 'CANCELLED');
CREATE TYPE placement_change_reason AS ENUM ('INITIAL', 'INTRA_SESSION_TRANSFER', 'PROMOTION', 'REPEAT', 'MANUAL_PLACEMENT');
CREATE TYPE employment_type AS ENUM ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'OTHER');
CREATE TYPE employment_status AS ENUM ('ACTIVE', 'INACTIVE', 'LEFT');
CREATE TYPE assignment_status AS ENUM ('ACTIVE', 'ENDED', 'REVOKED');
CREATE TYPE assignment_source AS ENUM ('DIRECT', 'APPROVED_REQUEST');
CREATE TYPE teaching_request_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');
CREATE TYPE result_entry_mode AS ENUM ('CLASS_TEACHER', 'SUBJECT_TEACHER');
CREATE TYPE approval_mode AS ENUM ('REQUIRES_APPROVAL', 'DIRECT_PUBLISH');
CREATE TYPE score_treatment AS ENUM ('ZERO', 'EXCLUDE', 'REQUIRE_RESOLUTION');
CREATE TYPE grading_scale_status AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');
CREATE TYPE assessment_structure_status AS ENUM ('DRAFT', 'ACTIVE', 'LOCKED');
CREATE TYPE result_sheet_status AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_CLASS_TEACHER_REVIEW', 'UNDER_BRANCH_REVIEW', 'APPROVED', 'RETURNED_FOR_CORRECTION', 'PUBLISHED', 'REOPENED');
CREATE TYPE assessment_entry_status AS ENUM ('SCORED', 'ABSENT', 'EXCUSED');
CREATE TYPE submission_status AS ENUM ('SUBMITTED', 'ACCEPTED', 'RETURNED_FOR_CORRECTION', 'SUPERSEDED');
CREATE TYPE review_stage AS ENUM ('CLASS_TEACHER_REVIEW', 'BRANCH_APPROVAL');
CREATE TYPE review_decision AS ENUM ('APPROVED', 'RETURNED_FOR_CORRECTION');
CREATE TYPE template_version_status AS ENUM ('DRAFT', 'ACTIVE', 'RETIRED');
CREATE TYPE report_comment_type AS ENUM ('CLASS_TEACHER', 'BRANCH_HEAD', 'GENERAL');
CREATE TYPE generation_batch_status AS ENUM ('QUEUED', 'PROCESSING', 'COMPLETED', 'PARTIAL_FAILURE', 'FAILED');
CREATE TYPE generated_report_status AS ENUM ('GENERATED', 'PUBLISHED', 'SUPERSEDED', 'REVOKED');
CREATE TYPE billing_interval AS ENUM ('MONTHLY', 'YEARLY');
CREATE TYPE entitlement_value_type AS ENUM ('BOOLEAN', 'INTEGER', 'TEXT');
CREATE TYPE plan_version_status AS ENUM ('DRAFT', 'PUBLISHED', 'RETIRED');
CREATE TYPE subscription_status AS ENUM ('TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD', 'SUSPENDED', 'CANCELED', 'EXPIRED');
CREATE TYPE invoice_status AS ENUM ('DRAFT', 'OPEN', 'PAID', 'OVERDUE', 'VOID', 'UNCOLLECTIBLE');
CREATE TYPE payment_status AS ENUM ('INITIATED', 'PENDING', 'SUCCESS', 'FAILED', 'REFUNDED', 'PARTIALLY_REFUNDED');
CREATE TYPE webhook_processing_status AS ENUM ('RECEIVED', 'PROCESSING', 'PROCESSED', 'FAILED', 'IGNORED');
CREATE TYPE subscription_actor_type AS ENUM ('USER', 'PLATFORM_ADMIN', 'PAYMENT_PROVIDER', 'SYSTEM');
CREATE TYPE domain_type AS ENUM ('CUSTOM_DOMAIN');
CREATE TYPE domain_status AS ENUM ('PENDING_VERIFICATION', 'VERIFIED', 'ACTIVE', 'FAILED', 'DISABLED');
CREATE TYPE domain_verification_method AS ENUM ('DNS_TXT');
CREATE TYPE ssl_status AS ENUM ('NOT_REQUESTED', 'PENDING', 'ACTIVE', 'FAILED');

CREATE TABLE school_organization (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name VARCHAR(180) NOT NULL,
  slug VARCHAR(80) NOT NULL,
  status ORGANIZATION_STATUS NOT NULL DEFAULT 'SETUP',
  country VARCHAR(80) NOT NULL DEFAULT 'Nigeria',
  timezone VARCHAR(80) NOT NULL DEFAULT 'Africa/Lagos',
  logo_url TEXT,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL
);
CREATE UNIQUE INDEX uq_school_organization_slug ON school_organization (slug);
CREATE INDEX ix_school_organization_status ON school_organization (status);

CREATE TABLE branch (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  organization_id UUID NOT NULL,
  name VARCHAR(160) NOT NULL,
  code VARCHAR(40) NOT NULL,
  slug VARCHAR(80) NOT NULL,
  status BRANCH_STATUS NOT NULL DEFAULT 'ACTIVE',
  address TEXT,
  phone_number VARCHAR(40),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_branch_organization_id FOREIGN KEY (organization_id) REFERENCES school_organization(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_branch_organization_id_code ON branch (organization_id, code);
CREATE UNIQUE INDEX uq_branch_organization_id_slug ON branch (organization_id, slug);
CREATE UNIQUE INDEX uq_branch_organization_id_id ON branch (organization_id, id);
CREATE INDEX ix_branch_organization_id_status ON branch (organization_id, status);

CREATE TABLE user_account (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  username VARCHAR(80) NOT NULL,
  full_name VARCHAR(180) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  email VARCHAR(254),
  email_verified_at TIMESTAMPTZ(6),
  phone_number VARCHAR(40),
  scope_type ACCOUNT_SCOPE NOT NULL,
  organization_id UUID,
  branch_id UUID,
  status ACCOUNT_STATUS NOT NULL DEFAULT 'PENDING_ACTIVATION',
  must_change_password BOOLEAN NOT NULL DEFAULT true,
  last_login_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_user_account_organization_id FOREIGN KEY (organization_id) REFERENCES school_organization(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_user_account_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_user_account_username ON user_account (username);
CREATE UNIQUE INDEX uq_user_account_branch_id_id ON user_account (branch_id, id);
CREATE INDEX ix_user_account_organization_id_status ON user_account (organization_id, status);
CREATE INDEX ix_user_account_branch_id_status ON user_account (branch_id, status);
CREATE INDEX ix_user_account_email ON user_account (email);

CREATE TABLE role (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  scope_type ACCOUNT_SCOPE NOT NULL,
  organization_id UUID,
  branch_id UUID,
  is_system_role BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_role_organization_id FOREIGN KEY (organization_id) REFERENCES school_organization(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_role_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX ix_role_organization_id ON role (organization_id);
CREATE INDEX ix_role_branch_id ON role (branch_id);

CREATE TABLE permission (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  key VARCHAR(120) NOT NULL,
  description TEXT,
  module VARCHAR(60) NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX uq_permission_key ON permission (key);

CREATE TABLE role_permission (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  role_id UUID NOT NULL,
  permission_id UUID NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_role_permission_role_id FOREIGN KEY (role_id) REFERENCES role(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_role_permission_permission_id FOREIGN KEY (permission_id) REFERENCES permission(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_role_permission_role_id_permission_id ON role_permission (role_id, permission_id);
CREATE INDEX ix_role_permission_permission_id ON role_permission (permission_id);

CREATE TABLE account_role (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  account_id UUID NOT NULL,
  role_id UUID NOT NULL,
  assigned_by_account_id UUID,
  assigned_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_account_role_account_id FOREIGN KEY (account_id) REFERENCES user_account(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_account_role_role_id FOREIGN KEY (role_id) REFERENCES role(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_account_role_assigned_by_account_id FOREIGN KEY (assigned_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_account_role_account_id_role_id ON account_role (account_id, role_id);
CREATE INDEX ix_account_role_role_id ON account_role (role_id);

CREATE TABLE auth_session (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  account_id UUID NOT NULL,
  refresh_token_hash VARCHAR(255) NOT NULL,
  device_label VARCHAR(160),
  last_used_at TIMESTAMPTZ(6),
  expires_at TIMESTAMPTZ(6) NOT NULL,
  revoked_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_auth_session_account_id FOREIGN KEY (account_id) REFERENCES user_account(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_auth_session_refresh_token_hash ON auth_session (refresh_token_hash);
CREATE INDEX ix_auth_session_account_id_expires_at ON auth_session (account_id, expires_at);
CREATE INDEX ix_auth_session_account_id_revoked_at ON auth_session (account_id, revoked_at);

CREATE TABLE academic_session (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  name VARCHAR(100) NOT NULL,
  code VARCHAR(50),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status ACADEMIC_SESSION_STATUS NOT NULL DEFAULT 'DRAFT',
  created_by_account_id UUID NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_academic_session_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_academic_session_created_by_account_id FOREIGN KEY (created_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_academic_session_branch_id_name ON academic_session (branch_id, name);
CREATE UNIQUE INDEX uq_academic_session_branch_id_id ON academic_session (branch_id, id);
CREATE INDEX ix_academic_session_branch_id_status ON academic_session (branch_id, status);

CREATE TABLE academic_term (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  academic_session_id UUID NOT NULL,
  name VARCHAR(80) NOT NULL,
  sequence_number INTEGER NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  is_promotion_term BOOLEAN NOT NULL DEFAULT false,
  status ACADEMIC_TERM_STATUS NOT NULL DEFAULT 'DRAFT',
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_academic_term_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_academic_term_academic_session_id FOREIGN KEY (academic_session_id) REFERENCES academic_session(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_academic_term_academic_session_id_sequence_number ON academic_term (academic_session_id, sequence_number);
CREATE UNIQUE INDEX uq_academic_term_branch_id_id ON academic_term (branch_id, id);
CREATE UNIQUE INDEX uq_academic_term_branch_id_academic_session_id_id ON academic_term (branch_id, academic_session_id, id);
CREATE INDEX ix_academic_term_branch_id_academic_session_id ON academic_term (branch_id, academic_session_id);
CREATE INDEX ix_academic_term_branch_id_is_promotion_term ON academic_term (branch_id, is_promotion_term);

CREATE TABLE school_class (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  name VARCHAR(80) NOT NULL,
  code VARCHAR(40) NOT NULL,
  display_order INTEGER,
  status RECORD_STATUS NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_school_class_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_school_class_branch_id_code ON school_class (branch_id, code);
CREATE UNIQUE INDEX uq_school_class_branch_id_id ON school_class (branch_id, id);
CREATE INDEX ix_school_class_branch_id_status ON school_class (branch_id, status);

CREATE TABLE class_arm (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  school_class_id UUID NOT NULL,
  name VARCHAR(60) NOT NULL,
  code VARCHAR(40),
  display_order INTEGER,
  status RECORD_STATUS NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_class_arm_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_class_arm_school_class_id FOREIGN KEY (school_class_id) REFERENCES school_class(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_class_arm_school_class_id_name ON class_arm (school_class_id, name);
CREATE UNIQUE INDEX uq_class_arm_branch_id_school_class_id_id ON class_arm (branch_id, school_class_id, id);
CREATE INDEX ix_class_arm_branch_id_school_class_id ON class_arm (branch_id, school_class_id);

CREATE TABLE student (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  admission_number VARCHAR(50) NOT NULL,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  middle_name VARCHAR(100),
  preferred_name VARCHAR(100),
  date_of_birth DATE,
  gender VARCHAR(30),
  photo_url TEXT,
  admission_date DATE,
  phone_number VARCHAR(40),
  email VARCHAR(254),
  status STUDENT_STATUS NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_student_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_student_branch_id_admission_number ON student (branch_id, admission_number);
CREATE UNIQUE INDEX uq_student_branch_id_id ON student (branch_id, id);
CREATE INDEX ix_student_branch_id_status ON student (branch_id, status);
CREATE INDEX ix_student_branch_id_last_name_first_name ON student (branch_id, last_name, first_name);

CREATE TABLE student_enrollment (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  student_id UUID NOT NULL,
  academic_session_id UUID NOT NULL,
  enrollment_date DATE NOT NULL,
  status ENROLLMENT_STATUS NOT NULL DEFAULT 'ACTIVE',
  created_by_account_id UUID NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_student_enrollment_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_enrollment_student_id FOREIGN KEY (student_id) REFERENCES student(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_enrollment_academic_session_id FOREIGN KEY (academic_session_id) REFERENCES academic_session(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_enrollment_created_by_account_id FOREIGN KEY (created_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_student_enrollment_branch_id_student_id_academic_session_id ON student_enrollment (branch_id, student_id, academic_session_id);
CREATE UNIQUE INDEX uq_student_enrollment_branch_id_id ON student_enrollment (branch_id, id);
CREATE UNIQUE INDEX uq_student_enrollment_branch_id_student_id_id ON student_enrollment (branch_id, student_id, id);
CREATE INDEX ix_student_enrollment_branch_id_academic_session_id_status ON student_enrollment (branch_id, academic_session_id, status);
CREATE INDEX ix_student_enrollment_student_id ON student_enrollment (student_id);

CREATE TABLE student_class_placement (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  student_enrollment_id UUID NOT NULL,
  school_class_id UUID NOT NULL,
  class_arm_id UUID,
  effective_from DATE NOT NULL,
  effective_to DATE,
  change_reason PLACEMENT_CHANGE_REASON NOT NULL,
  recorded_by_account_id UUID NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_student_class_placement_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_class_placement_student_enrollment_id FOREIGN KEY (student_enrollment_id) REFERENCES student_enrollment(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_class_placement_school_class_id FOREIGN KEY (school_class_id) REFERENCES school_class(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_class_placement_class_arm_id FOREIGN KEY (class_arm_id) REFERENCES class_arm(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_class_placement_recorded_by_account_id FOREIGN KEY (recorded_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_student_class_placement_branch_id_student_enrollment_id_id ON student_class_placement (branch_id, student_enrollment_id, id);
CREATE INDEX ix_student_class_placement_branch_id_student_enrollment_id_effective_to ON student_class_placement (branch_id, student_enrollment_id, effective_to);
CREATE INDEX ix_student_class_placement_branch_id_school_class_id_class_arm_id ON student_class_placement (branch_id, school_class_id, class_arm_id);

CREATE TABLE subject (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  name VARCHAR(100) NOT NULL,
  code VARCHAR(40) NOT NULL,
  description TEXT,
  status RECORD_STATUS NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_subject_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_subject_branch_id_code ON subject (branch_id, code);
CREATE UNIQUE INDEX uq_subject_branch_id_id ON subject (branch_id, id);
CREATE INDEX ix_subject_branch_id_status ON subject (branch_id, status);

CREATE TABLE class_subject (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  school_class_id UUID NOT NULL,
  subject_id UUID NOT NULL,
  academic_session_id UUID NOT NULL,
  display_order INTEGER,
  status RECORD_STATUS NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_class_subject_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_class_subject_school_class_id FOREIGN KEY (school_class_id) REFERENCES school_class(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_class_subject_subject_id FOREIGN KEY (subject_id) REFERENCES subject(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_class_subject_academic_session_id FOREIGN KEY (academic_session_id) REFERENCES academic_session(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_class_subject_branch_id_school_class_id_subject_id_academic_session_id ON class_subject (branch_id, school_class_id, subject_id, academic_session_id);
CREATE UNIQUE INDEX uq_class_subject_branch_id_id ON class_subject (branch_id, id);
CREATE UNIQUE INDEX uq_class_subject_branch_id_school_class_id_id ON class_subject (branch_id, school_class_id, id);
CREATE INDEX ix_class_subject_branch_id_academic_session_id_school_class_id ON class_subject (branch_id, academic_session_id, school_class_id);

CREATE TABLE student_promotion_record (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  student_id UUID NOT NULL,
  promotion_term_id UUID NOT NULL,
  source_enrollment_id UUID NOT NULL,
  source_placement_id UUID NOT NULL,
  target_enrollment_id UUID NOT NULL,
  target_placement_id UUID NOT NULL,
  performed_by_account_id UUID NOT NULL,
  performed_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  note TEXT,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_student_promotion_record_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_promotion_record_student_id FOREIGN KEY (student_id) REFERENCES student(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_promotion_record_promotion_term_id FOREIGN KEY (promotion_term_id) REFERENCES academic_term(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_promotion_record_source_enrollment_id FOREIGN KEY (source_enrollment_id) REFERENCES student_enrollment(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_promotion_record_source_placement_id FOREIGN KEY (source_placement_id) REFERENCES student_class_placement(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_promotion_record_target_enrollment_id FOREIGN KEY (target_enrollment_id) REFERENCES student_enrollment(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_promotion_record_target_placement_id FOREIGN KEY (target_placement_id) REFERENCES student_class_placement(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_promotion_record_performed_by_account_id FOREIGN KEY (performed_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_student_promotion_record_target_enrollment_id ON student_promotion_record (target_enrollment_id);
CREATE UNIQUE INDEX uq_student_promotion_record_source_enrollment_id_promotion_term_id ON student_promotion_record (source_enrollment_id, promotion_term_id);
CREATE UNIQUE INDEX uq_student_promotion_record_target_placement_id ON student_promotion_record (target_placement_id);
CREATE INDEX ix_student_promotion_record_branch_id_student_id_performed_at ON student_promotion_record (branch_id, student_id, performed_at);

CREATE TABLE teacher_profile (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  account_id UUID NOT NULL,
  employee_number VARCHAR(50),
  job_title VARCHAR(100),
  employment_type EMPLOYMENT_TYPE,
  employment_status EMPLOYMENT_STATUS NOT NULL DEFAULT 'ACTIVE',
  hire_date DATE,
  notes TEXT,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_teacher_profile_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_teacher_profile_account_id FOREIGN KEY (account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_teacher_profile_account_id ON teacher_profile (account_id);
CREATE UNIQUE INDEX uq_teacher_profile_branch_id_employee_number ON teacher_profile (branch_id, employee_number);
CREATE UNIQUE INDEX uq_teacher_profile_branch_id_id ON teacher_profile (branch_id, id);
CREATE INDEX ix_teacher_profile_branch_id_employment_status ON teacher_profile (branch_id, employment_status);

CREATE TABLE class_teacher_assignment (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  teacher_profile_id UUID NOT NULL,
  school_class_id UUID NOT NULL,
  class_arm_id UUID,
  academic_session_id UUID NOT NULL,
  assigned_by_account_id UUID NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE,
  status ASSIGNMENT_STATUS NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_class_teacher_assignment_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_class_teacher_assignment_teacher_profile_id FOREIGN KEY (teacher_profile_id) REFERENCES teacher_profile(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_class_teacher_assignment_school_class_id FOREIGN KEY (school_class_id) REFERENCES school_class(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_class_teacher_assignment_class_arm_id FOREIGN KEY (class_arm_id) REFERENCES class_arm(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_class_teacher_assignment_academic_session_id FOREIGN KEY (academic_session_id) REFERENCES academic_session(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_class_teacher_assignment_assigned_by_account_id FOREIGN KEY (assigned_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX ix_class_teacher_assignment_branch_id_academic_session_id_school_class_id_class_arm_id_status ON class_teacher_assignment (branch_id, academic_session_id, school_class_id, class_arm_id, status);
CREATE INDEX ix_class_teacher_assignment_teacher_profile_id_academic_session_id ON class_teacher_assignment (teacher_profile_id, academic_session_id);

CREATE TABLE teaching_assignment (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  teacher_profile_id UUID NOT NULL,
  class_subject_id UUID NOT NULL,
  class_arm_id UUID,
  assigned_by_account_id UUID NOT NULL,
  assignment_source ASSIGNMENT_SOURCE NOT NULL,
  status ASSIGNMENT_STATUS NOT NULL DEFAULT 'ACTIVE',
  effective_from DATE NOT NULL,
  effective_to DATE,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_teaching_assignment_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_teaching_assignment_teacher_profile_id FOREIGN KEY (teacher_profile_id) REFERENCES teacher_profile(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_teaching_assignment_class_subject_id FOREIGN KEY (class_subject_id) REFERENCES class_subject(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_teaching_assignment_class_arm_id FOREIGN KEY (class_arm_id) REFERENCES class_arm(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_teaching_assignment_assigned_by_account_id FOREIGN KEY (assigned_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX ix_teaching_assignment_branch_id_class_subject_id_class_arm_id_status ON teaching_assignment (branch_id, class_subject_id, class_arm_id, status);
CREATE INDEX ix_teaching_assignment_teacher_profile_id_status ON teaching_assignment (teacher_profile_id, status);

CREATE TABLE teaching_assignment_request (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  teacher_profile_id UUID NOT NULL,
  class_subject_id UUID NOT NULL,
  class_arm_id UUID,
  request_message TEXT,
  status TEACHING_REQUEST_STATUS NOT NULL DEFAULT 'PENDING',
  requested_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_by_account_id UUID,
  reviewed_at TIMESTAMPTZ(6),
  review_note TEXT,
  CONSTRAINT fk_teaching_assignment_request_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_teaching_assignment_request_teacher_profile_id FOREIGN KEY (teacher_profile_id) REFERENCES teacher_profile(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_teaching_assignment_request_class_subject_id FOREIGN KEY (class_subject_id) REFERENCES class_subject(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_teaching_assignment_request_class_arm_id FOREIGN KEY (class_arm_id) REFERENCES class_arm(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_teaching_assignment_request_reviewed_by_account_id FOREIGN KEY (reviewed_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX ix_teaching_assignment_request_branch_id_class_subject_id_status ON teaching_assignment_request (branch_id, class_subject_id, status);
CREATE INDEX ix_teaching_assignment_request_teacher_profile_id_status ON teaching_assignment_request (teacher_profile_id, status);

CREATE TABLE branch_settings (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  result_entry_mode RESULT_ENTRY_MODE NOT NULL,
  approval_mode APPROVAL_MODE NOT NULL,
  absent_score_policy SCORE_TREATMENT NOT NULL DEFAULT 'REQUIRE_RESOLUTION',
  excused_score_policy SCORE_TREATMENT NOT NULL DEFAULT 'REQUIRE_RESOLUTION',
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_branch_settings_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_branch_settings_branch_id ON branch_settings (branch_id);

CREATE TABLE grading_scale (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  name VARCHAR(100) NOT NULL,
  version INTEGER NOT NULL,
  status GRADING_SCALE_STATUS NOT NULL DEFAULT 'DRAFT',
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_grading_scale_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_grading_scale_branch_id_name_version ON grading_scale (branch_id, name, version);
CREATE UNIQUE INDEX uq_grading_scale_branch_id_id ON grading_scale (branch_id, id);

CREATE TABLE grading_scale_band (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  grading_scale_id UUID NOT NULL,
  min_percentage DECIMAL(5,2) NOT NULL,
  max_percentage DECIMAL(5,2) NOT NULL,
  grade_label VARCHAR(20) NOT NULL,
  remark VARCHAR(150),
  display_order INTEGER NOT NULL,
  CONSTRAINT fk_grading_scale_band_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_grading_scale_band_grading_scale_id FOREIGN KEY (grading_scale_id) REFERENCES grading_scale(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX ix_grading_scale_band_branch_id_grading_scale_id_display_order ON grading_scale_band (branch_id, grading_scale_id, display_order);

CREATE TABLE assessment_structure (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  class_subject_id UUID NOT NULL,
  academic_term_id UUID NOT NULL,
  grading_scale_id UUID NOT NULL,
  name VARCHAR(100),
  status ASSESSMENT_STRUCTURE_STATUS NOT NULL DEFAULT 'DRAFT',
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_assessment_structure_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_assessment_structure_class_subject_id FOREIGN KEY (class_subject_id) REFERENCES class_subject(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_assessment_structure_academic_term_id FOREIGN KEY (academic_term_id) REFERENCES academic_term(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_assessment_structure_grading_scale_id FOREIGN KEY (grading_scale_id) REFERENCES grading_scale(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_assessment_structure_class_subject_id_academic_term_id ON assessment_structure (class_subject_id, academic_term_id);
CREATE UNIQUE INDEX uq_assessment_structure_branch_id_id ON assessment_structure (branch_id, id);
CREATE INDEX ix_assessment_structure_branch_id_academic_term_id_status ON assessment_structure (branch_id, academic_term_id, status);

CREATE TABLE assessment_component (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  assessment_structure_id UUID NOT NULL,
  name VARCHAR(100) NOT NULL,
  code VARCHAR(40) NOT NULL,
  max_score DECIMAL(7,2) NOT NULL,
  display_order INTEGER NOT NULL,
  is_required BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_assessment_component_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_assessment_component_assessment_structure_id FOREIGN KEY (assessment_structure_id) REFERENCES assessment_structure(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_assessment_component_assessment_structure_id_code ON assessment_component (assessment_structure_id, code);
CREATE UNIQUE INDEX uq_assessment_component_branch_id_id ON assessment_component (branch_id, id);
CREATE INDEX ix_assessment_component_branch_id_assessment_structure_id_display_order ON assessment_component (branch_id, assessment_structure_id, display_order);

CREATE TABLE result_sheet (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  class_subject_id UUID NOT NULL,
  academic_term_id UUID NOT NULL,
  class_arm_id UUID,
  assessment_structure_id UUID NOT NULL,
  result_entry_mode_snapshot RESULT_ENTRY_MODE NOT NULL,
  approval_mode_snapshot APPROVAL_MODE NOT NULL,
  status RESULT_SHEET_STATUS NOT NULL DEFAULT 'DRAFT',
  created_by_account_id UUID NOT NULL,
  submitted_by_account_id UUID,
  submitted_at TIMESTAMPTZ(6),
  published_by_account_id UUID,
  published_at TIMESTAMPTZ(6),
  current_version INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_result_sheet_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_sheet_class_subject_id FOREIGN KEY (class_subject_id) REFERENCES class_subject(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_sheet_academic_term_id FOREIGN KEY (academic_term_id) REFERENCES academic_term(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_sheet_class_arm_id FOREIGN KEY (class_arm_id) REFERENCES class_arm(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_sheet_assessment_structure_id FOREIGN KEY (assessment_structure_id) REFERENCES assessment_structure(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_sheet_created_by_account_id FOREIGN KEY (created_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_sheet_submitted_by_account_id FOREIGN KEY (submitted_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_sheet_published_by_account_id FOREIGN KEY (published_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_result_sheet_branch_id_class_subject_id_id ON result_sheet (branch_id, class_subject_id, id);
CREATE INDEX ix_result_sheet_branch_id_status ON result_sheet (branch_id, status);
CREATE INDEX ix_result_sheet_branch_id_academic_term_id_class_subject_id_class_arm_id ON result_sheet (branch_id, academic_term_id, class_subject_id, class_arm_id);

CREATE TABLE student_subject_result (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  result_sheet_id UUID NOT NULL,
  student_enrollment_id UUID NOT NULL,
  student_class_placement_id UUID NOT NULL,
  total_score DECIMAL(8,2),
  percentage DECIMAL(5,2),
  grade_label VARCHAR(20),
  grade_remark VARCHAR(150),
  teacher_remark TEXT,
  calculated_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_student_subject_result_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_subject_result_result_sheet_id FOREIGN KEY (result_sheet_id) REFERENCES result_sheet(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_subject_result_student_enrollment_id FOREIGN KEY (student_enrollment_id) REFERENCES student_enrollment(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_subject_result_student_class_placement_id FOREIGN KEY (student_class_placement_id) REFERENCES student_class_placement(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_student_subject_result_result_sheet_id_student_enrollment_id ON student_subject_result (result_sheet_id, student_enrollment_id);
CREATE UNIQUE INDEX uq_student_subject_result_branch_id_id ON student_subject_result (branch_id, id);
CREATE INDEX ix_student_subject_result_branch_id_student_enrollment_id ON student_subject_result (branch_id, student_enrollment_id);

CREATE TABLE assessment_score (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  student_subject_result_id UUID NOT NULL,
  assessment_component_id UUID NOT NULL,
  score DECIMAL(7,2),
  entry_status ASSESSMENT_ENTRY_STATUS NOT NULL,
  recorded_by_account_id UUID NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_assessment_score_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_assessment_score_student_subject_result_id FOREIGN KEY (student_subject_result_id) REFERENCES student_subject_result(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_assessment_score_assessment_component_id FOREIGN KEY (assessment_component_id) REFERENCES assessment_component(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_assessment_score_recorded_by_account_id FOREIGN KEY (recorded_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_assessment_score_student_subject_result_id_assessment_component_id ON assessment_score (student_subject_result_id, assessment_component_id);
CREATE UNIQUE INDEX uq_assessment_score_branch_id_id ON assessment_score (branch_id, id);
CREATE INDEX ix_assessment_score_branch_id_assessment_component_id ON assessment_score (branch_id, assessment_component_id);

CREATE TABLE result_sheet_submission (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  result_sheet_id UUID NOT NULL,
  submission_number INTEGER NOT NULL,
  submitter_account_id UUID NOT NULL,
  class_teacher_assignment_id UUID,
  teaching_assignment_id UUID,
  status SUBMISSION_STATUS NOT NULL DEFAULT 'SUBMITTED',
  submitted_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  submission_note TEXT,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_result_sheet_submission_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_sheet_submission_result_sheet_id FOREIGN KEY (result_sheet_id) REFERENCES result_sheet(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_sheet_submission_submitter_account_id FOREIGN KEY (submitter_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_sheet_submission_class_teacher_assignment_id FOREIGN KEY (class_teacher_assignment_id) REFERENCES class_teacher_assignment(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_sheet_submission_teaching_assignment_id FOREIGN KEY (teaching_assignment_id) REFERENCES teaching_assignment(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_result_sheet_submission_result_sheet_id_submission_number ON result_sheet_submission (result_sheet_id, submission_number);
CREATE UNIQUE INDEX uq_result_sheet_submission_branch_id_result_sheet_id_id ON result_sheet_submission (branch_id, result_sheet_id, id);
CREATE INDEX ix_result_sheet_submission_branch_id_result_sheet_id_submitted_at ON result_sheet_submission (branch_id, result_sheet_id, submitted_at);

CREATE TABLE result_review (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  result_sheet_id UUID NOT NULL,
  submission_id UUID NOT NULL,
  review_stage REVIEW_STAGE NOT NULL,
  decision REVIEW_DECISION NOT NULL,
  reviewed_by_account_id UUID NOT NULL,
  reviewed_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  review_note TEXT,
  review_sequence INTEGER NOT NULL,
  CONSTRAINT fk_result_review_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_review_result_sheet_id FOREIGN KEY (result_sheet_id) REFERENCES result_sheet(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_review_submission_id FOREIGN KEY (submission_id) REFERENCES result_sheet_submission(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_review_reviewed_by_account_id FOREIGN KEY (reviewed_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_result_review_submission_id_review_stage_review_sequence ON result_review (submission_id, review_stage, review_sequence);
CREATE INDEX ix_result_review_branch_id_result_sheet_id_reviewed_at ON result_review (branch_id, result_sheet_id, reviewed_at);

CREATE TABLE result_sheet_version (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  result_sheet_id UUID NOT NULL,
  version_number INTEGER NOT NULL,
  published_snapshot JSONB NOT NULL,
  published_by_account_id UUID NOT NULL,
  published_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_result_sheet_version_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_sheet_version_result_sheet_id FOREIGN KEY (result_sheet_id) REFERENCES result_sheet(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_sheet_version_published_by_account_id FOREIGN KEY (published_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_result_sheet_version_result_sheet_id_version_number ON result_sheet_version (result_sheet_id, version_number);
CREATE INDEX ix_result_sheet_version_branch_id_published_at ON result_sheet_version (branch_id, published_at);

CREATE TABLE result_audit_log (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  result_sheet_id UUID NOT NULL,
  student_subject_result_id UUID,
  assessment_score_id UUID,
  actor_account_id UUID NOT NULL,
  action VARCHAR(60) NOT NULL,
  before_data JSONB,
  after_data JSONB,
  reason TEXT,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_result_audit_log_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_audit_log_result_sheet_id FOREIGN KEY (result_sheet_id) REFERENCES result_sheet(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_result_audit_log_student_subject_result_id FOREIGN KEY (student_subject_result_id) REFERENCES student_subject_result(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_result_audit_log_assessment_score_id FOREIGN KEY (assessment_score_id) REFERENCES assessment_score(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_result_audit_log_actor_account_id FOREIGN KEY (actor_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX ix_result_audit_log_branch_id_result_sheet_id_created_at ON result_audit_log (branch_id, result_sheet_id, created_at);
CREATE INDEX ix_result_audit_log_actor_account_id_created_at ON result_audit_log (actor_account_id, created_at);

CREATE TABLE report_card_template (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  status RECORD_STATUS NOT NULL DEFAULT 'ACTIVE',
  created_by_account_id UUID NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_report_card_template_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_report_card_template_created_by_account_id FOREIGN KEY (created_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_report_card_template_branch_id_name ON report_card_template (branch_id, name);
CREATE UNIQUE INDEX uq_report_card_template_branch_id_id ON report_card_template (branch_id, id);

CREATE TABLE report_card_template_version (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  template_id UUID NOT NULL,
  version_number INTEGER NOT NULL,
  definition JSONB NOT NULL,
  status TEMPLATE_VERSION_STATUS NOT NULL DEFAULT 'DRAFT',
  created_by_account_id UUID NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  activated_at TIMESTAMPTZ(6),
  CONSTRAINT fk_report_card_template_version_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_report_card_template_version_template_id FOREIGN KEY (template_id) REFERENCES report_card_template(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_report_card_template_version_created_by_account_id FOREIGN KEY (created_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_report_card_template_version_template_id_version_number ON report_card_template_version (template_id, version_number);
CREATE UNIQUE INDEX uq_report_card_template_version_branch_id_id ON report_card_template_version (branch_id, id);
CREATE INDEX ix_report_card_template_version_branch_id_template_id_status ON report_card_template_version (branch_id, template_id, status);

CREATE TABLE report_card_comment (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  student_enrollment_id UUID NOT NULL,
  academic_term_id UUID NOT NULL,
  comment_type REPORT_COMMENT_TYPE NOT NULL,
  body TEXT NOT NULL,
  created_by_account_id UUID NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_report_card_comment_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_report_card_comment_student_enrollment_id FOREIGN KEY (student_enrollment_id) REFERENCES student_enrollment(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_report_card_comment_academic_term_id FOREIGN KEY (academic_term_id) REFERENCES academic_term(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_report_card_comment_created_by_account_id FOREIGN KEY (created_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_report_card_comment_student_enrollment_id_academic_term_id_comment_type ON report_card_comment (student_enrollment_id, academic_term_id, comment_type);
CREATE INDEX ix_report_card_comment_branch_id_academic_term_id ON report_card_comment (branch_id, academic_term_id);

CREATE TABLE report_card_generation_batch (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  academic_term_id UUID NOT NULL,
  school_class_id UUID NOT NULL,
  class_arm_id UUID,
  template_version_id UUID NOT NULL,
  started_by_account_id UUID NOT NULL,
  status GENERATION_BATCH_STATUS NOT NULL DEFAULT 'QUEUED',
  total_count INTEGER NOT NULL DEFAULT 0,
  success_count INTEGER NOT NULL DEFAULT 0,
  failure_count INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ(6),
  completed_at TIMESTAMPTZ(6),
  error_summary JSONB,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_report_card_generation_batch_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_report_card_generation_batch_academic_term_id FOREIGN KEY (academic_term_id) REFERENCES academic_term(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_report_card_generation_batch_school_class_id FOREIGN KEY (school_class_id) REFERENCES school_class(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_report_card_generation_batch_class_arm_id FOREIGN KEY (class_arm_id) REFERENCES class_arm(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_report_card_generation_batch_template_version_id FOREIGN KEY (template_version_id) REFERENCES report_card_template_version(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_report_card_generation_batch_started_by_account_id FOREIGN KEY (started_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX ix_report_card_generation_batch_branch_id_academic_term_id_school_class_id_status ON report_card_generation_batch (branch_id, academic_term_id, school_class_id, status);

CREATE TABLE generated_report_card (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  generation_batch_id UUID,
  student_enrollment_id UUID NOT NULL,
  academic_term_id UUID NOT NULL,
  template_version_id UUID NOT NULL,
  version_number INTEGER NOT NULL,
  status GENERATED_REPORT_STATUS NOT NULL DEFAULT 'GENERATED',
  content_snapshot JSONB NOT NULL,
  file_storage_key TEXT,
  file_name VARCHAR(255),
  mime_type VARCHAR(120),
  file_size_bytes BIGINT,
  generated_by_account_id UUID NOT NULL,
  generated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  published_by_account_id UUID,
  published_at TIMESTAMPTZ(6),
  supersedes_id UUID,
  revoked_by_account_id UUID,
  revoked_at TIMESTAMPTZ(6),
  revocation_reason TEXT,
  CONSTRAINT fk_generated_report_card_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_generated_report_card_generation_batch_id FOREIGN KEY (generation_batch_id) REFERENCES report_card_generation_batch(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_generated_report_card_student_enrollment_id FOREIGN KEY (student_enrollment_id) REFERENCES student_enrollment(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_generated_report_card_academic_term_id FOREIGN KEY (academic_term_id) REFERENCES academic_term(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_generated_report_card_template_version_id FOREIGN KEY (template_version_id) REFERENCES report_card_template_version(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_generated_report_card_generated_by_account_id FOREIGN KEY (generated_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_generated_report_card_published_by_account_id FOREIGN KEY (published_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_generated_report_card_supersedes_id FOREIGN KEY (supersedes_id) REFERENCES generated_report_card(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_generated_report_card_revoked_by_account_id FOREIGN KEY (revoked_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_generated_report_card_student_enrollment_id_academic_term_id_version_number ON generated_report_card (student_enrollment_id, academic_term_id, version_number);
CREATE UNIQUE INDEX uq_generated_report_card_branch_id_id ON generated_report_card (branch_id, id);
CREATE INDEX ix_generated_report_card_branch_id_status_academic_term_id ON generated_report_card (branch_id, status, academic_term_id);
CREATE INDEX ix_generated_report_card_student_enrollment_id_academic_term_id ON generated_report_card (student_enrollment_id, academic_term_id);

CREATE TABLE student_portal_account (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  student_id UUID NOT NULL,
  account_id UUID NOT NULL,
  created_by_account_id UUID NOT NULL,
  activated_at TIMESTAMPTZ(6),
  deactivated_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_student_portal_account_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_portal_account_student_id FOREIGN KEY (student_id) REFERENCES student(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_portal_account_account_id FOREIGN KEY (account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_portal_account_created_by_account_id FOREIGN KEY (created_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_student_portal_account_student_id ON student_portal_account (student_id);
CREATE UNIQUE INDEX uq_student_portal_account_account_id ON student_portal_account (account_id);
CREATE UNIQUE INDEX uq_student_portal_account_branch_id_id ON student_portal_account (branch_id, id);

CREATE TABLE student_portal_settings (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  portal_enabled BOOLEAN NOT NULL DEFAULT false,
  show_published_results BOOLEAN NOT NULL DEFAULT true,
  show_published_report_cards BOOLEAN NOT NULL DEFAULT true,
  show_historical_records BOOLEAN NOT NULL DEFAULT true,
  updated_by_account_id UUID NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_student_portal_settings_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_student_portal_settings_updated_by_account_id FOREIGN KEY (updated_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_student_portal_settings_branch_id ON student_portal_settings (branch_id);

CREATE TABLE organization_billing_profile (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  organization_id UUID NOT NULL,
  billing_name VARCHAR(180) NOT NULL,
  billing_email VARCHAR(254),
  billing_phone VARCHAR(40),
  street_address VARCHAR(240),
  address_line2 VARCHAR(240),
  city VARCHAR(100),
  state_or_region VARCHAR(100),
  postal_code VARCHAR(30),
  country_code CHAR(2) NOT NULL,
  tax_identification_number VARCHAR(80),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_organization_billing_profile_organization_id FOREIGN KEY (organization_id) REFERENCES school_organization(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_organization_billing_profile_organization_id ON organization_billing_profile (organization_id);

CREATE TABLE subscription_plan (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  code VARCHAR(60) NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  archived_at TIMESTAMPTZ(6)
);
CREATE UNIQUE INDEX uq_subscription_plan_code ON subscription_plan (code);

CREATE TABLE subscription_plan_version (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  plan_id UUID NOT NULL,
  version_number INTEGER NOT NULL,
  display_name VARCHAR(100) NOT NULL,
  description TEXT,
  status PLAN_VERSION_STATUS NOT NULL DEFAULT 'DRAFT',
  effective_from TIMESTAMPTZ(6),
  effective_to TIMESTAMPTZ(6),
  published_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_subscription_plan_version_plan_id FOREIGN KEY (plan_id) REFERENCES subscription_plan(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_subscription_plan_version_plan_id_version_number ON subscription_plan_version (plan_id, version_number);
CREATE INDEX ix_subscription_plan_version_status_effective_from ON subscription_plan_version (status, effective_from);

CREATE TABLE subscription_plan_price (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  plan_version_id UUID NOT NULL,
  billing_interval BILLING_INTERVAL NOT NULL,
  currency_code CHAR(3) NOT NULL,
  amount_minor BIGINT NOT NULL,
  is_available BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  retired_at TIMESTAMPTZ(6),
  CONSTRAINT fk_subscription_plan_price_plan_version_id FOREIGN KEY (plan_version_id) REFERENCES subscription_plan_version(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_subscription_plan_price_plan_version_id_billing_interval_currency_code ON subscription_plan_price (plan_version_id, billing_interval, currency_code);
CREATE UNIQUE INDEX uq_subscription_plan_price_plan_version_id_id ON subscription_plan_price (plan_version_id, id);

CREATE TABLE plan_entitlement (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  plan_version_id UUID NOT NULL,
  entitlement_key VARCHAR(100) NOT NULL,
  value_type ENTITLEMENT_VALUE_TYPE NOT NULL,
  boolean_value BOOLEAN,
  integer_value BIGINT,
  text_value VARCHAR(200),
  is_unlimited BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT fk_plan_entitlement_plan_version_id FOREIGN KEY (plan_version_id) REFERENCES subscription_plan_version(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_plan_entitlement_plan_version_id_entitlement_key ON plan_entitlement (plan_version_id, entitlement_key);

CREATE TABLE subscription (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  organization_id UUID NOT NULL,
  plan_version_id UUID NOT NULL,
  plan_price_id UUID NOT NULL,
  status SUBSCRIPTION_STATUS NOT NULL DEFAULT 'TRIALING',
  starts_at TIMESTAMPTZ(6) NOT NULL,
  trial_starts_at TIMESTAMPTZ(6),
  trial_ends_at TIMESTAMPTZ(6),
  current_period_starts_at TIMESTAMPTZ(6),
  current_period_ends_at TIMESTAMPTZ(6),
  next_billing_at TIMESTAMPTZ(6),
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
  canceled_at TIMESTAMPTZ(6),
  grace_period_ends_at TIMESTAMPTZ(6),
  suspended_at TIMESTAMPTZ(6),
  suspension_reason VARCHAR(200),
  provider_customer_reference VARCHAR(160),
  provider_subscription_reference VARCHAR(160),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT fk_subscription_organization_id FOREIGN KEY (organization_id) REFERENCES school_organization(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_subscription_plan_version_id FOREIGN KEY (plan_version_id) REFERENCES subscription_plan_version(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_subscription_plan_price_id FOREIGN KEY (plan_price_id) REFERENCES subscription_plan_price(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_subscription_organization_id_id ON subscription (organization_id, id);
CREATE INDEX ix_subscription_organization_id_status ON subscription (organization_id, status);
CREATE INDEX ix_subscription_status_current_period_ends_at ON subscription (status, current_period_ends_at);

CREATE TABLE billing_invoice (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  organization_id UUID NOT NULL,
  subscription_id UUID NOT NULL,
  invoice_number VARCHAR(50) NOT NULL,
  status INVOICE_STATUS NOT NULL DEFAULT 'DRAFT',
  currency_code CHAR(3) NOT NULL,
  subtotal_minor BIGINT NOT NULL,
  tax_minor BIGINT NOT NULL DEFAULT 0,
  discount_minor BIGINT NOT NULL DEFAULT 0,
  total_minor BIGINT NOT NULL,
  period_starts_at TIMESTAMPTZ(6),
  period_ends_at TIMESTAMPTZ(6),
  issued_at TIMESTAMPTZ(6) NOT NULL,
  due_at TIMESTAMPTZ(6) NOT NULL,
  paid_at TIMESTAMPTZ(6),
  voided_at TIMESTAMPTZ(6),
  billing_snapshot JSONB NOT NULL,
  plan_snapshot JSONB NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_billing_invoice_organization_id FOREIGN KEY (organization_id) REFERENCES school_organization(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_billing_invoice_subscription_id FOREIGN KEY (subscription_id) REFERENCES subscription(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_billing_invoice_organization_id_invoice_number ON billing_invoice (organization_id, invoice_number);
CREATE UNIQUE INDEX uq_billing_invoice_id_subscription_id ON billing_invoice (id, subscription_id);
CREATE INDEX ix_billing_invoice_organization_id_status_due_at ON billing_invoice (organization_id, status, due_at);
CREATE INDEX ix_billing_invoice_subscription_id_created_at ON billing_invoice (subscription_id, created_at);

CREATE TABLE subscription_payment (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  invoice_id UUID NOT NULL,
  subscription_id UUID NOT NULL,
  provider VARCHAR(40) NOT NULL,
  provider_reference VARCHAR(160) NOT NULL,
  provider_transaction_id VARCHAR(160),
  amount_minor BIGINT NOT NULL,
  currency_code CHAR(3) NOT NULL,
  status PAYMENT_STATUS NOT NULL DEFAULT 'INITIATED',
  initiated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at TIMESTAMPTZ(6),
  failure_code VARCHAR(80),
  failure_reason TEXT,
  provider_metadata JSONB,
  CONSTRAINT fk_subscription_payment_invoice_id FOREIGN KEY (invoice_id) REFERENCES billing_invoice(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_subscription_payment_subscription_id FOREIGN KEY (subscription_id) REFERENCES subscription(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_subscription_payment_provider_provider_reference ON subscription_payment (provider, provider_reference);
CREATE INDEX ix_subscription_payment_invoice_id_status ON subscription_payment (invoice_id, status);
CREATE INDEX ix_subscription_payment_subscription_id_initiated_at ON subscription_payment (subscription_id, initiated_at);

CREATE TABLE payment_webhook_event (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  provider VARCHAR(40) NOT NULL,
  provider_event_id VARCHAR(180) NOT NULL,
  event_type VARCHAR(120) NOT NULL,
  payload_hash VARCHAR(128) NOT NULL,
  payload_json JSONB,
  signature_verified_at TIMESTAMPTZ(6),
  processing_status WEBHOOK_PROCESSING_STATUS NOT NULL DEFAULT 'RECEIVED',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  received_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  processed_at TIMESTAMPTZ(6),
  last_error TEXT,
  subscription_payment_id UUID,
  CONSTRAINT fk_payment_webhook_event_subscription_payment_id FOREIGN KEY (subscription_payment_id) REFERENCES subscription_payment(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_payment_webhook_event_provider_provider_event_id ON payment_webhook_event (provider, provider_event_id);
CREATE INDEX ix_payment_webhook_event_processing_status_received_at ON payment_webhook_event (processing_status, received_at);

CREATE TABLE subscription_event (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  subscription_id UUID NOT NULL,
  event_type VARCHAR(80) NOT NULL,
  from_status SUBSCRIPTION_STATUS,
  to_status SUBSCRIPTION_STATUS,
  actor_type SUBSCRIPTION_ACTOR_TYPE NOT NULL,
  actor_account_id UUID,
  source_reference VARCHAR(180),
  metadata_json JSONB,
  occurred_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_subscription_event_subscription_id FOREIGN KEY (subscription_id) REFERENCES subscription(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_subscription_event_actor_account_id FOREIGN KEY (actor_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX ix_subscription_event_subscription_id_occurred_at ON subscription_event (subscription_id, occurred_at);

CREATE TABLE organization_domain (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  organization_id UUID NOT NULL,
  branch_id UUID,
  hostname VARCHAR(253) NOT NULL,
  domain_type DOMAIN_TYPE NOT NULL DEFAULT 'CUSTOM_DOMAIN',
  status DOMAIN_STATUS NOT NULL DEFAULT 'PENDING_VERIFICATION',
  verification_method DOMAIN_VERIFICATION_METHOD NOT NULL DEFAULT 'DNS_TXT',
  verification_token_hash VARCHAR(128),
  verification_expires_at TIMESTAMPTZ(6),
  verified_at TIMESTAMPTZ(6),
  ssl_status SSL_STATUS NOT NULL DEFAULT 'NOT_REQUESTED',
  is_primary BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL,
  disabled_at TIMESTAMPTZ(6),
  CONSTRAINT fk_organization_domain_organization_id FOREIGN KEY (organization_id) REFERENCES school_organization(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_organization_domain_branch_id FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX uq_organization_domain_hostname ON organization_domain (hostname);
CREATE INDEX ix_organization_domain_organization_id_status ON organization_domain (organization_id, status);
CREATE INDEX ix_organization_domain_branch_id_status ON organization_domain (branch_id, status);

CREATE TABLE organization_usage_snapshot (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  organization_id UUID NOT NULL,
  captured_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  branch_count INTEGER NOT NULL DEFAULT 0,
  active_student_count INTEGER NOT NULL DEFAULT 0,
  active_staff_account_count INTEGER NOT NULL DEFAULT 0,
  active_custom_domain_count INTEGER NOT NULL DEFAULT 0,
  storage_bytes BIGINT,
  metrics_json JSONB,
  CONSTRAINT fk_organization_usage_snapshot_organization_id FOREIGN KEY (organization_id) REFERENCES school_organization(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX ix_organization_usage_snapshot_organization_id_captured_at ON organization_usage_snapshot (organization_id, captured_at);
