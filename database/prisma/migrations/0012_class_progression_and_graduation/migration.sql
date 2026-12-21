-- Add graduating class configuration and default next class progression to school_class
ALTER TABLE school_class
  ADD COLUMN IF NOT EXISTS is_graduating_class BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS allow_next_class_promotion BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS default_next_class_id UUID NULL REFERENCES school_class(id) ON DELETE SET NULL;

