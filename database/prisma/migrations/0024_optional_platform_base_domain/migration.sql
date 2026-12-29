ALTER TABLE "platform_config" ALTER COLUMN "platform_base_domain" SET DEFAULT '';
UPDATE "platform_config" SET "platform_base_domain" = '' WHERE "platform_base_domain" = 'bolxolve.com';
