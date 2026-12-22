import { ApiError } from "../../lib/errors.js";
import { Prisma } from "../../generated/prisma/client.js";
export function invalid(message: string): never {
  throw new ApiError(400, "INVALID_INPUT", message);
}
export function identifier(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
  )
    invalid("Invalid identifier");
  return value.toLowerCase();
}
export function object(
  value: unknown,
  keys: string[],
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    invalid("Expected a JSON object");
  const data = value as Record<string, unknown>;
  if (Object.keys(data).some((key) => !keys.includes(key)))
    invalid("Unexpected input field");
  return data;
}
export function text(value: unknown, name: string, max: number): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.trim().length > max ||
    !/[\p{L}\p{N}]/u.test(value)
  )
    invalid(`${name} must contain meaningful text (maximum ${max} characters)`);
  return value.trim();
}
// One Decimal threshold for EXPENSE and ACCESS; no type-specific monetary policy.
export function requiredApprovalStages(amount: Prisma.Decimal): 1 | 2 {
  return amount.greaterThan("10000") ? 2 : 1;
}
export function submission(value: unknown) {
  const body = object(value, [
    "type",
    "category",
    "reason",
    "amount",
    "assignments",
  ]);
  if (body.type !== "EXPENSE" && body.type !== "ACCESS")
    invalid("type must be EXPENSE or ACCESS");
  const category = text(body.category, "category", 100);
  const reason = text(body.reason, "reason", 2000);
  if (
    typeof body.amount !== "string" ||
    !/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/.test(body.amount)
  )
    invalid(
      "amount must be a positive decimal string with up to 16 integer and 2 fractional digits",
    );
  const amount = new Prisma.Decimal(body.amount);
  if (!amount.greaterThan(0)) invalid("amount must be positive");
  const requiredStages = requiredApprovalStages(amount);
  if (
    !Array.isArray(body.assignments) ||
    body.assignments.length !== requiredStages
  )
    invalid("Provide exactly the required approval assignments");
  const assignments = body.assignments
    .map((item) => {
      const a = object(item, ["stage", "approverId"]);
      if (a.stage !== 1 && a.stage !== 2) invalid("Invalid assignment stage");
      return { stage: a.stage, approverId: identifier(a.approverId) };
    })
    .sort((a, b) => a.stage - b.stage);
  if (
    assignments.some((a, i) => a.stage !== i + 1) ||
    new Set(assignments.map((a) => a.approverId)).size !== requiredStages
  )
    invalid("Stages require distinct approvers and sequential coverage");
  return {
    type: body.type as "EXPENSE" | "ACCESS",
    category,
    reason,
    amount,
    requiredStages,
    assignments,
  };
}
export function decision(value: unknown, match: string | undefined) {
  const body = object(value, ["decision", "rejectionReason"]);
  if (body.decision !== "APPROVE" && body.decision !== "REJECT")
    invalid("decision must be APPROVE or REJECT");
  if (!match)
    throw new ApiError(
      428,
      "VERSION_REQUIRED",
      "If-Match request version is required",
    );
  if (!/^"[1-9]\d*"$/.test(match))
    invalid("If-Match must be a quoted positive integer");
  const version = Number(match.slice(1, -1));
  if (!Number.isSafeInteger(version) || version >= 2147483647)
    invalid("Invalid request version");
  const rejectionReason =
    body.decision === "REJECT"
      ? text(body.rejectionReason, "rejectionReason", 2000)
      : null;
  if (body.decision === "APPROVE" && body.rejectionReason !== undefined)
    invalid("rejectionReason applies only to rejection");
  return { decision: body.decision, rejectionReason, version };
}
export function pagination(query: Record<string, unknown>) {
  if (Object.keys(query).some((key) => !["limit", "cursor"].includes(key)))
    invalid("Unexpected query filter");
  const limit =
    query.limit === undefined
      ? 20
      : typeof query.limit === "string" && /^\d+$/.test(query.limit)
        ? Number(query.limit)
        : NaN;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    invalid("limit must be 1-100");
  return {
    limit,
    cursor: query.cursor === undefined ? undefined : identifier(query.cursor),
  };
}
