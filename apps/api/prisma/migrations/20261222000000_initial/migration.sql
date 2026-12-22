-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "RoleName" AS ENUM ('REQUESTER', 'APPROVER', 'ADMIN');

-- CreateEnum
CREATE TYPE "RequestType" AS ENUM ('EXPENSE', 'ACCESS');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "DecisionOutcome" AS ENUM ('APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('REQUEST_SUBMITTED', 'STAGE_APPROVED', 'REQUEST_REJECTED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "name" "RoleName" NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "requests" (
    "id" UUID NOT NULL,
    "requester_id" UUID NOT NULL,
    "type" "RequestType" NOT NULL,
    "category" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
    "required_stages" INTEGER NOT NULL,
    "active_stage" INTEGER,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_assignments" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "stage" INTEGER NOT NULL,
    "approver_id" UUID NOT NULL,

    CONSTRAINT "approval_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_decisions" (
    "id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "stage" INTEGER NOT NULL,
    "outcome" "DecisionOutcome" NOT NULL,
    "rejection_reason" TEXT,
    "decided_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "action" "AuditAction" NOT NULL,
    "request_id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stage" INTEGER,
    "previous_state" JSONB,
    "new_state" JSONB NOT NULL,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "roles_name_key" ON "roles"("name");

-- CreateIndex
CREATE INDEX "user_roles_role_id_idx" ON "user_roles"("role_id");

-- CreateIndex
CREATE INDEX "requests_requester_id_submitted_at_idx" ON "requests"("requester_id", "submitted_at");

-- CreateIndex
CREATE INDEX "approval_assignments_approver_id_request_id_idx" ON "approval_assignments"("approver_id", "request_id");

-- CreateIndex
CREATE UNIQUE INDEX "approval_assignments_request_id_stage_key" ON "approval_assignments"("request_id", "stage");

-- CreateIndex
CREATE UNIQUE INDEX "approval_assignments_request_id_approver_id_key" ON "approval_assignments"("request_id", "approver_id");

-- CreateIndex
CREATE UNIQUE INDEX "approval_assignments_id_approver_id_stage_key" ON "approval_assignments"("id", "approver_id", "stage");

-- CreateIndex
CREATE UNIQUE INDEX "approval_decisions_assignment_id_key" ON "approval_decisions"("assignment_id");

-- CreateIndex
CREATE INDEX "approval_decisions_actor_id_idx" ON "approval_decisions"("actor_id");

-- CreateIndex
CREATE UNIQUE INDEX "approval_decisions_assignment_id_actor_id_stage_key" ON "approval_decisions"("assignment_id", "actor_id", "stage");

-- CreateIndex
CREATE INDEX "audit_events_request_id_occurred_at_idx" ON "audit_events"("request_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_events_occurred_at_idx" ON "audit_events"("occurred_at");

-- CreateIndex
CREATE INDEX "audit_events_actor_id_idx" ON "audit_events"("actor_id");

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_assignments" ADD CONSTRAINT "approval_assignments_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_assignments" ADD CONSTRAINT "approval_assignments_approver_id_fkey" FOREIGN KEY ("approver_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_decisions" ADD CONSTRAINT "approval_decisions_assignment_id_actor_id_stage_fkey" FOREIGN KEY ("assignment_id", "actor_id", "stage") REFERENCES "approval_assignments"("id", "approver_id", "stage") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_decisions" ADD CONSTRAINT "approval_decisions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Prisma cannot represent these CHECK constraints or append-only triggers.
ALTER TABLE requests ADD CONSTRAINT requests_positive_amount CHECK (amount > 0),
 ADD CONSTRAINT requests_threshold CHECK ((amount <= 10000 AND required_stages = 1) OR (amount > 10000 AND required_stages = 2)),
 ADD CONSTRAINT requests_active_stage CHECK ((status = 'PENDING' AND active_stage IS NOT NULL AND active_stage BETWEEN 1 AND required_stages) OR (status IN ('APPROVED','REJECTED') AND active_stage IS NULL));
ALTER TABLE approval_assignments ADD CONSTRAINT assignments_stage CHECK (stage IN (1,2));
ALTER TABLE approval_decisions ADD CONSTRAINT decisions_stage CHECK (stage IN (1,2)),
 ADD CONSTRAINT decisions_rejection_reason CHECK (outcome <> 'REJECTED' OR (rejection_reason IS NOT NULL AND length(btrim(rejection_reason)) > 0));
ALTER TABLE audit_events ADD CONSTRAINT audit_action_stage CHECK ((action = 'REQUEST_SUBMITTED' AND stage IS NULL) OR (action IN ('STAGE_APPROVED','REQUEST_REJECTED') AND stage IS NOT NULL AND stage IN (1,2)));
CREATE FUNCTION reject_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Audit events are append-only' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER audit_events_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_events FOR EACH STATEMENT EXECUTE FUNCTION reject_audit_mutation();
