import { Navigate, Route, Routes, Link } from "react-router-dom";
import { useAuth } from "./features/auth/AuthProvider";
import { LoginPage } from "./features/auth/LoginPage";
import { AppShell } from "./components/layout/AppShell";
import { ProtectedRoute } from "./routes/ProtectedRoute";
import { routes, homeFor } from "./routes/navigation";
import { ProfilePage } from "./features/dashboard/ProfilePage";
import { RequestListPage } from "./features/requests/RequestListPage";
import { NewRequestPage } from "./features/requests/NewRequestPage";
import { RequestDetailsPage } from "./features/requests/RequestDetailsPage";
import { AdminDashboardPage } from "./features/admin/AdminDashboardPage";
import { AdminUsersPage } from "./features/admin/AdminUsersPage";
import { AdminAuditPage } from "./features/admin/AdminAuditPage";
import { AdminRequestsPage } from "./features/admin/AdminRequestsPage";
import { AdminRequestDetailsPage } from "./features/admin/AdminRequestDetailsPage";
function Home() {
  const { user } = useAuth();
  return <Navigate replace to={user ? homeFor(user) : "/login"} />;
}
export function App() {
  const { isRestoring } = useAuth();
  if (isRestoring)
    return (
      <main className="p-6 text-sm text-muted" role="status">
        Restoring your session…
      </main>
    );
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          {routes.map((r) => (
            <Route
              key={r.path}
              element={
                <ProtectedRoute
                  roles={r.path === "/profile" ? undefined : r.roles}
                />
              }
            >
              <Route
                path={r.path}
                element={
                  r.path === "/requests/new" ? (
                    <NewRequestPage />
                  ) : r.path === "/dashboard/admin" ? (
                    <AdminDashboardPage />
                  ) : r.path === "/admin/users" ? (
                    <AdminUsersPage />
                  ) : r.path === "/admin/audit" ? (
                    <AdminAuditPage />
                  ) : r.path === "/requests" ? (
                    <RequestListPage key={r.path} title={r.label} />
                  ) : r.path === "/approvals" ? (
                    <RequestListPage key={r.path} inbox title={r.label} />
                  ) : (
                    <ProfilePage />
                  )
                }
              />
            </Route>
          ))}
          <Route element={<ProtectedRoute roles={["REQUESTER"]} />}>
            <Route
              path="/dashboard/requester"
              element={<Navigate replace to="/requests" />}
            />
          </Route>
          <Route element={<ProtectedRoute roles={["APPROVER"]} />}>
            <Route
              path="/dashboard/approver"
              element={<Navigate replace to="/approvals" />}
            />
          </Route>
          <Route element={<ProtectedRoute roles={["ADMIN"]} />}>
            <Route path="/admin/requests" element={<AdminRequestsPage />} />
            <Route
              path="/admin/requests/:id"
              element={<AdminRequestDetailsPage />}
            />
          </Route>
          <Route path="/requests/:id" element={<RequestDetailsPage />} />
          <Route path="/" element={<Home />} />
          <Route
            path="*"
            element={
              <div>
                <h1 className="text-2xl font-semibold">Page not found</h1>
                <Link className="btn mt-4" to="/">
                  Return to your workspace
                </Link>
              </div>
            }
          />
        </Route>
      </Route>
    </Routes>
  );
}
