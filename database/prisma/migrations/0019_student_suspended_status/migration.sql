-- Add SUSPENDED to student_status so schools can suspend students independently
-- of session withdrawal (including before a portal login is provisioned).
ALTER TYPE "student_status" ADD VALUE IF NOT EXISTS 'SUSPENDED';
