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
