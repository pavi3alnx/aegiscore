export function amountState(amount: string) {
  if (!/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/.test(amount))
    return { valid: false, twoStages: false };
  const [whole, fraction = ""] = amount.split(".");
  const units = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return { valid: units > 0n, twoStages: units > 1000000n };
}
export const meaningful = (value: string, max: number) =>
  !!value.trim() && value.trim().length <= max && /[\p{L}\p{N}]/u.test(value);
export const timestamp = (value: string) =>
  new Date(value).toLocaleString(undefined, { timeZone: "UTC" }) + " UTC";
export const stageLabel = (
  status: string,
  active: number | null,
  total: number,
) => (status === "PENDING" ? `Stage ${active} of ${total}` : "Closed");

export function auditDescription(action: string, stage: number | null) {
  switch (action) {
    case "REQUEST_SUBMITTED":
      return "Request submitted.";
    case "APPROVAL_GRANTED":
    case "STAGE_APPROVED":
      return `Stage ${stage ?? ""} approval completed.`;
    case "APPROVAL_STAGE_ADVANCED":
      return "Stage 1 approval completed; request moved to Stage 2.";
    case "REQUEST_APPROVED":
      return "Request approved.";
    case "REQUEST_REJECTED":
      return `Request rejected at Stage ${stage ?? ""}.`;
    case "APPROVER_REASSIGNED":
      return `Stage ${stage ?? ""} approver reassigned by an administrator.`;
    default:
      return "Request activity recorded.";
  }
}

export function auditState(value: Record<string, unknown> | null) {
  if (!value) return "Request created";
  const status =
    typeof value.status === "string" ? value.status : "State updated";
  const stage =
    typeof value.activeStage === "number"
      ? ` · Stage ${value.activeStage}`
      : "";
  return `${status}${stage}`;
}
