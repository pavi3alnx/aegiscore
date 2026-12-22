import { Card, PageHeading } from "../../components/ui";
import { useAuth } from "../auth/AuthProvider";

export function ProfilePage() {
  const { user } = useAuth();
  if (!user) return null;
  const details = [
    ["Display name", user.displayName],
    ["Work email", user.email],
    ["Assigned roles", user.roles.join(", ") || "No roles assigned"],
  ];
  return (
    <>
      <PageHeading
        title="Your profile"
        description="Your current account and permissions, verified by AegisCore."
      />
      <Card className="max-w-2xl p-6">
        <dl className="grid gap-6 sm:grid-cols-2">
          {details.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">
                {label}
              </dt>
              <dd className="mt-2 break-words text-sm font-semibold">
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </Card>
    </>
  );
}
