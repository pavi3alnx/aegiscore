import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "../features/auth/AuthProvider";
import type { Role } from "../types/auth";
import { Card, PageHeading } from "../components/ui";
export function ProtectedRoute({ roles }: { roles?: Role[] }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.some((r) => user.roles.includes(r)))
    return (
      <>
        <PageHeading
          title="Access restricted"
          description="Your current roles do not allow access to this workspace."
        />
        <Card className="p-6 text-sm text-muted">
          Contact an administrator if your permissions need to change.
        </Card>
      </>
    );
  return <Outlet />;
}
