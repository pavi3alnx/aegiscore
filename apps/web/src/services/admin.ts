import { api } from "./api";
import type { Role } from "../types/auth";

export interface AdminOverview {
  totalRequests: number;
  pendingRequests: number;
  approvedRequests: number;
  rejectedRequests: number;
  activeUsers: number;
  byStatus: Record<"PENDING" | "APPROVED" | "REJECTED", number>;
}

export interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  isActive: boolean;
  roles: Role[];
}

export interface AuditEvent {
  id: string;
  action: string;
  stage: number | null;
  occurredAt: string;
  previousState: Record<string, unknown> | null;
  newState: Record<string, unknown>;
  actor: { id: string; displayName: string };
  request: {
    id: string;
    reference: string;
    category: string;
    amount: string;
  };
}

export interface AuditFilters {
  category?: string;
  stage?: string;
  state?: string;
  date?: string;
  from?: string;
  to?: string;
  limit?: number;
  cursor?: string;
}

export const getAdminOverview = () => api<AdminOverview>("/admin/overview");

export const getAdminUsers = (cursor?: string) => {
  const query = new URLSearchParams({ limit: "50" });
  if (cursor) query.set("cursor", cursor);
  return api<{ users: AdminUser[]; nextCursor: string | null }>(
    `/users?${query}`,
  );
};

export const updateUserRoles = (id: string, roles: Role[]) =>
  api<{ userId: string; roles: Role[] }>(`/users/${id}/roles`, {
    method: "PUT",
    body: { roles },
  });

export const getAuditEvents = (filters: AuditFilters = {}) => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters))
    if (value !== undefined && value !== "") query.set(key, String(value));
  return api<{ events: AuditEvent[]; nextCursor: string | null }>(
    `/audit${query.size ? `?${query}` : ""}`,
  );
};
