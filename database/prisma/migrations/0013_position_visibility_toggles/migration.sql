-- Add report and student portal position visibility toggles to branch_settings (default false)
ALTER TABLE branch_settings
  ADD COLUMN IF NOT EXISTS show_subject_position BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS show_class_position BOOLEAN NOT NULL DEFAULT false;
