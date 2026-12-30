-- liquibase formatted sql

-- changeset lovable:002-add-e2b-sandbox-id labels:e2b context:all
-- comment: Add nullable e2bSandboxId column to Project.

ALTER TABLE "Project" ADD COLUMN "e2bSandboxId" TEXT;

-- rollback ALTER TABLE "Project" DROP COLUMN "e2bSandboxId";
