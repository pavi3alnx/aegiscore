export interface Person {
  id: string;
  displayName: string;
}
export type Status = "PENDING" | "APPROVED" | "REJECTED";
export interface Decision {
  id: string;
  assignmentId: string;
  actorId: string;
  stage: number;
  outcome: "APPROVED" | "REJECTED";
  rejectionReason: string | null;
  decidedAt: string;
}
export interface Assignment {
  id: string;
  stage: number;
  approverId: string;
  approver: Person;
  decision: Decision | null;
}
export interface RequestRecord {
  id: string;
  reference: string;
  requesterId: string;
  requester: Person;
  type: "EXPENSE" | "ACCESS";
  category: string;
  reason: string;
  amount: string;
  status: Status;
  activeStage: number | null;
  requiredStages: number;
  version: number;
  submittedAt: string;
  updatedAt: string;
  assignments: Assignment[];
}
export interface RequestPage {
  requests: RequestRecord[];
  nextCursor: string | null;
}
export interface AuditEvent {
  id: string;
  actorId: string;
  action: string;
  stage: number | null;
  occurredAt: string;
  previousState: Record<string, unknown> | null;
  newState: Record<string, unknown>;
}
export interface RequestHistory {
  request: RequestRecord;
  decisions: Decision[];
  auditEvents: AuditEvent[];
}
export interface Submission {
  type: "EXPENSE" | "ACCESS";
  category: string;
  amount: string;
  reason: string;
  assignments: { stage: number; approverId: string }[];
}
