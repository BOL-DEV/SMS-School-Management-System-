-- Add dynamic result upload window toggle to branch_settings (default OPEN = true)
ALTER TABLE branch_settings
  ADD COLUMN IF NOT EXISTS result_upload_open BOOLEAN NOT NULL DEFAULT true;
