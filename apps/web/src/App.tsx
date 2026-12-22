import { Navigate, Route, Routes, Link } from "react-router-dom";
import { useAuth } from "./features/auth/AuthProvider";
import { LoginPage } from "./features/auth/LoginPage";
import { AppShell } from "./components/layout/AppShell";
import { ProtectedRoute } from "./routes/ProtectedRoute";
import { routes, homeFor } from "./routes/navigation";
import { WorkspacePage } from "./features/dashboard/WorkspacePage";
import { RequestListPage } from "./features/requests/RequestListPage";
import { NewRequestPage } from "./features/requests/NewRequestPage";
import { RequestDetailsPage } from "./features/requests/RequestDetailsPage";
import { AdminDashboardPage } from "./features/admin/AdminDashboardPage";
import { AdminUsersPage } from "./features/admin/AdminUsersPage";
import { AdminAuditPage } from "./features/admin/AdminAuditPage";
function Home() {
  const { user } = useAuth();
  return <Navigate replace to={user ? homeFor(user) : "/login"} />;
}
export function App() {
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
                  ) : ["/requests", "/dashboard/requester"].includes(r.path) ? (
                    <RequestListPage key={r.path} title={r.label} />
                  ) : ["/approvals", "/dashboard/approver"].includes(r.path) ? (
                    <RequestListPage key={r.path} inbox title={r.label} />
                  ) : (
                    <WorkspacePage
                      title={r.label}
                      dashboard={r.path.startsWith("/dashboard/")}
                    />
                  )
                }
              />
            </Route>
          ))}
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
