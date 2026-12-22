import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Clock3,
  Files,
  Users,
  XCircle,
} from "lucide-react";
import { Link } from "react-router-dom";
import {
  Card,
  EmptyState,
  ErrorState,
  KpiCard,
  LoadingState,
  PageHeading,
} from "../../components/ui";
import { getAdminOverview, type AdminOverview } from "../../services/admin";

export function AdminDashboardPage() {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await getAdminOverview());
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to load dashboard data.",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-7">
      <PageHeading
        title="Admin Dashboard"
        description="A live overview of requests and active accounts across AegisCore."
      />
      {loading ? (
        <LoadingState />
      ) : error ? (
        <div className="space-y-3">
          <ErrorState message={error} />
          <button className="btn" onClick={() => void load()}>
            Retry
          </button>
        </div>
      ) : data ? (
        <>
          {data.totalRequests === 0 && data.activeUsers === 0 ? (
            <Card>
              <EmptyState
                title="No administrative data yet"
                description="Request and account totals will appear here when the system has records."
              />
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <KpiCard
                label="Total requests"
                value={String(data.totalRequests)}
                description="All requests recorded"
                icon={<Files size={19} />}
              />
              <KpiCard
                label="Pending"
                value={String(data.pendingRequests)}
                description="Awaiting approval"
                icon={<Clock3 size={19} />}
              />
              <KpiCard
                label="Approved"
                value={String(data.approvedRequests)}
                description="Completed successfully"
                icon={<CheckCircle2 size={19} />}
              />
              <KpiCard
                label="Active users"
                value={String(data.activeUsers)}
                description="Currently enabled accounts"
                icon={<Users size={19} />}
              />
              <KpiCard
                label="Rejected"
                value={String(data.rejectedRequests)}
                description="Requests declined"
                icon={<XCircle size={19} />}
              />
            </div>
          )}
          <Card className="p-6">
            <div className="flex items-center gap-2">
              <Activity size={18} className="text-action" aria-hidden="true" />
              <h2 className="font-semibold">Requests by status</h2>
            </div>
            <dl className="mt-5 grid gap-4 sm:grid-cols-3">
              {(["PENDING", "APPROVED", "REJECTED"] as const).map((status) => (
                <div key={status} className="rounded-lg border border-line p-4">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-muted">
                    {status.toLowerCase()}
                  </dt>
                  <dd className="mt-2 text-2xl font-semibold tabular-nums">
                    {data.byStatus[status]}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="mt-5 flex flex-wrap gap-3 text-sm font-semibold">
              <Link className="text-action hover:underline" to="/admin/users">
                Manage users
              </Link>
              <Link className="text-action hover:underline" to="/admin/audit">
                Review audit logs
              </Link>
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}
