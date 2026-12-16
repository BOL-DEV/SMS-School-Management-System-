-- Start all newly provisioned accounts in ACTIVE status without temporary password rotation
ALTER TABLE user_account
  ALTER COLUMN status SET DEFAULT 'ACTIVE',
  ALTER COLUMN must_change_password SET DEFAULT false;

UPDATE user_account
SET status = 'ACTIVE'
WHERE status = 'PENDING_ACTIVATION';

UPDATE user_account
SET must_change_password = false
WHERE must_change_password = true;
