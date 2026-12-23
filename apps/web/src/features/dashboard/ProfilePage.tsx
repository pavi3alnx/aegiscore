import { Card, PageHeading } from "../../components/ui";
import { useAuth } from "../auth/AuthProvider";

export function ProfilePage() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <>
      <PageHeading
        title="Your profile"
        description="Your current account and permissions, verified by AegisCore."
      />
      <Card className="max-w-3xl p-4 sm:p-5">
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="detail-label">Display name</dt>
            <dd className="mt-1 break-words text-sm font-semibold">
              {user.displayName}
            </dd>
          </div>
          <div>
            <dt className="detail-label">Work email</dt>
            <dd className="mt-1 break-all text-sm font-semibold">
              {user.email}
            </dd>
          </div>
          <div>
            <dt className="detail-label">Assigned roles</dt>
            <dd className="mt-1 flex flex-wrap gap-1.5">
              {user.roles.length ? (
                user.roles.map((role) => (
                  <span
                    key={role}
                    className="rounded bg-blue-50 px-2 py-1 text-xs font-semibold text-action"
                  >
                    {role}
                  </span>
                ))
              ) : (
                <span className="text-sm">No roles assigned</span>
              )}
            </dd>
          </div>
          {user.isActive !== undefined && (
            <div>
              <dt className="detail-label">Account status</dt>
              <dd className="mt-1">
                <span
                  className={`rounded px-2 py-1 text-xs font-semibold ${user.isActive ? "bg-green-50 text-green-800" : "bg-slate-100 text-slate-700"}`}
                >
                  {user.isActive ? "Active" : "Inactive"}
                </span>
              </dd>
            </div>
          )}
        </dl>
      </Card>
    </>
  );
}
