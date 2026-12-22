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
