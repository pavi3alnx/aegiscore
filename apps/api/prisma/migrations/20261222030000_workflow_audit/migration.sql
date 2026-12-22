ALTER TYPE "AuditAction" ADD VALUE 'APPROVAL_GRANTED';
ALTER TYPE "AuditAction" ADD VALUE 'APPROVAL_STAGE_ADVANCED';
ALTER TYPE "AuditAction" ADD VALUE 'REQUEST_APPROVED';
-- Check compares text so new enum values need not be used before their commit.
ALTER TABLE audit_events DROP CONSTRAINT audit_action_stage;
ALTER TABLE audit_events ADD CONSTRAINT audit_action_stage CHECK (
 (action::text = 'REQUEST_SUBMITTED' AND stage IS NULL) OR
 (action::text IN ('STAGE_APPROVED','APPROVAL_GRANTED','APPROVAL_STAGE_ADVANCED','REQUEST_APPROVED','REQUEST_REJECTED') AND stage IS NOT NULL AND stage IN (1,2))
);
