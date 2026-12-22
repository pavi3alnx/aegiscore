import { api } from "./api";
import type {
  RequestPage,
  RequestHistory,
  RequestRecord,
  Decision,
  Person,
  Submission,
} from "../types/requests";
export const listRequests = (
  inbox: boolean,
  cursor: string | null,
  signal?: AbortSignal,
) =>
  api<RequestPage>(
    `${inbox ? "/approvals/inbox" : "/requests"}?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    { signal },
  );
export const history = (id: string, signal?: AbortSignal) =>
  api<RequestHistory>(`/requests/${encodeURIComponent(id)}/history`, {
    signal,
  });
export const submitRequest = (body: Submission, key: string) =>
  api<{ request: RequestRecord }>("/requests", {
    method: "POST",
    body,
    headers: { "Idempotency-Key": key },
  });
export const decide = (
  id: string,
  version: number,
  decision: "APPROVE" | "REJECT",
  rejectionReason?: string,
) =>
  api<{ request: RequestRecord; decision: Decision }>(
    `/requests/${encodeURIComponent(id)}/decisions`,
    {
      method: "POST",
      body: { decision, ...(decision === "REJECT" ? { rejectionReason } : {}) },
      headers: { "If-Match": `"${version}"` },
    },
  );
export async function approvers(signal?: AbortSignal) {
  const people: Person[] = [];
  let cursor: string | null = null;
  const seen = new Set<string>();
  do {
    const page: { approvers: Person[]; nextCursor: string | null } = await api<{
      approvers: Person[];
      nextCursor: string | null;
    }>(
      `/approvers?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      { signal },
    );
    people.push(...page.approvers);
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor))
      throw new Error("Approver pagination could not be completed");
    if (cursor) seen.add(cursor);
  } while (cursor);
  return people;
}
