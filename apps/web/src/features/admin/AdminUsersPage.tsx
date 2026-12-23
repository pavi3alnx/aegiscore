import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Save, Users } from "lucide-react";
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeading,
} from "../../components/ui";
import { useAuth } from "../auth/AuthProvider";
import {
  getAdminUsers,
  updateUserRoles,
  type AdminUser,
} from "../../services/admin";
import type { Role } from "../../types/auth";

const allRoles: Role[] = ["REQUESTER", "APPROVER", "ADMIN"];

export function AdminUsersPage() {
  const { user, updateCurrentRoles } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Role[]>>({});
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState("");
  const saveInFlight = useRef(new Set<string>());

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const page = await getAdminUsers();
      setUsers(page.users);
      setNextCursor(page.nextCursor);
      setDrafts({});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load users.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function loadMore() {
    if (!nextCursor) return;
    setMoreLoading(true);
    setError("");
    try {
      const page = await getAdminUsers(nextCursor);
      setUsers((current) => [...current, ...page.users]);
      setNextCursor(page.nextCursor);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load more users.");
    } finally {
      setMoreLoading(false);
    }
  }

  function toggleRole(account: AdminUser, role: Role) {
    const current = drafts[account.id] ?? account.roles;
    const next = current.includes(role)
      ? current.filter((value) => value !== role)
      : [...current, role];
    setDrafts((value) => ({ ...value, [account.id]: next }));
    setFeedback((value) => ({ ...value, [account.id]: "" }));
  }

  async function save(account: AdminUser) {
    const roles = drafts[account.id] ?? account.roles;
    if (saveInFlight.current.has(account.id)) return;
    saveInFlight.current.add(account.id);
    setSaving(account.id);
    setFeedback((value) => ({ ...value, [account.id]: "" }));
    try {
      const result = await updateUserRoles(account.id, roles);
      setUsers((current) =>
        current.map((item) =>
          item.id === account.id ? { ...item, roles: result.roles } : item,
        ),
      );
      setDrafts((current) => {
        const next = { ...current };
        delete next[account.id];
        return next;
      });
      setFeedback((current) => ({
        ...current,
        [account.id]: "Roles updated successfully.",
      }));
      if (account.id === user?.id) updateCurrentRoles(result.roles);
    } catch (e) {
      setFeedback((current) => ({
        ...current,
        [account.id]:
          e instanceof Error ? e.message : "Unable to update roles.",
      }));
    } finally {
      saveInFlight.current.delete(account.id);
      setSaving("");
    }
  }

  return (
    <div className="space-y-7">
      <PageHeading
        title="User Management"
        description="Review account roles and update access. Account activity is managed by the existing identity system."
      />
      {error && (
        <div className="space-y-3">
          <ErrorState message={error} />
          {!users.length && <Button onClick={() => void load()}>Retry</Button>}
        </div>
      )}
      {loading ? (
        <Card>
          <LoadingState />
        </Card>
      ) : users.length === 0 ? (
        <Card>
          <EmptyState
            title="No users found"
            description="There are no user accounts to display."
          />
        </Card>
      ) : (
        <Card>
          <div className="flex items-center gap-2 px-5 py-5">
            <Users size={18} className="text-action" aria-hidden="true" />
            <h2 className="font-semibold">Accounts and roles</h2>
          </div>
          <DataTable<AdminUser>
            caption="User accounts and assigned roles"
            rowKey={(account) => account.id}
            rows={users}
            columns={[
              {
                key: "account",
                label: "Account",
                render: (account) => (
                  <div className="min-w-48">
                    <p className="font-semibold">{account.displayName}</p>
                    <p className="mt-1 break-all text-xs text-muted">
                      {account.email}
                    </p>
                  </div>
                ),
              },
              {
                key: "status",
                label: "Status",
                render: (account) => (
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold ${account.isActive ? "bg-green-50 text-green-800" : "bg-slate-100 text-slate-700"}`}
                  >
                    {account.isActive ? "Active" : "Inactive"}
                  </span>
                ),
              },
              {
                key: "roles",
                label: "Assigned roles",
                render: (account) => {
                  const roles = drafts[account.id] ?? account.roles;
                  return (
                    <fieldset className="flex min-w-64 flex-wrap gap-x-4 gap-y-2">
                      <legend className="sr-only">
                        Roles for {account.displayName}
                      </legend>
                      {allRoles.map((role) => (
                        <label
                          key={role}
                          className="inline-flex items-center gap-2 text-xs font-medium"
                        >
                          <input
                            type="checkbox"
                            checked={roles.includes(role)}
                            onChange={() => toggleRole(account, role)}
                            aria-label={`${role} role for ${account.displayName}`}
                          />
                          {role}
                        </label>
                      ))}
                    </fieldset>
                  );
                },
              },
              {
                key: "actions",
                label: "Actions",
                render: (account) => {
                  const roles = drafts[account.id] ?? account.roles;
                  const changed =
                    roles.length !== account.roles.length ||
                    roles.some((role) => !account.roles.includes(role));
                  return (
                    <div className="min-w-40 space-y-2">
                      <Button
                        primary
                        disabled={!changed || saving === account.id || !!saving}
                        aria-busy={saving === account.id}
                        onClick={() => void save(account)}
                      >
                        <span className="inline-flex items-center gap-2">
                          <Save size={15} aria-hidden="true" />
                          {saving === account.id
                            ? "Saving…"
                            : changed
                              ? "Save roles"
                              : "Saved"}
                        </span>
                      </Button>
                      {feedback[account.id] && (
                        <p
                          role={
                            feedback[account.id].includes("successfully")
                              ? "status"
                              : "alert"
                          }
                          className={`max-w-56 text-xs ${feedback[account.id].includes("successfully") ? "text-green-800" : "text-red-700"}`}
                        >
                          {feedback[account.id]}
                        </p>
                      )}
                    </div>
                  );
                },
              },
            ]}
          />
          {nextCursor && (
            <div className="flex justify-center border-t border-line p-4">
              <Button disabled={moreLoading} onClick={() => void loadMore()}>
                {moreLoading ? "Loading…" : "Load more users"}
                {moreLoading ? (
                  <ChevronUp className="ml-2 inline" size={15} />
                ) : (
                  <ChevronDown className="ml-2 inline" size={15} />
                )}
              </Button>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
