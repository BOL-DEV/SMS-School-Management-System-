ALTER TABLE "user_account" ADD COLUMN "signature_url" TEXT;
ALTER TABLE "branch_settings" ADD COLUMN "principal_signatory_account_id" UUID;
ALTER TABLE "branch_settings"
  ADD CONSTRAINT "branch_settings_principal_signatory_account_id_fkey"
  FOREIGN KEY ("principal_signatory_account_id") REFERENCES "user_account"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
