import { Link } from "react-router-dom";
import {
  Files,
  Clock3,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  ArrowRight,
} from "lucide-react";
import {
  Card,
  DataTable,
  EmptyState,
  KpiCard,
  PageHeading,
} from "../../components/ui";
import { useAuth } from "../auth/AuthProvider";
export function WorkspacePage({
  title,
  dashboard = false,
}: {
  title: string;
  dashboard?: boolean;
}) {
  const { user } = useAuth();
  if (title === "Profile")
    return (
      <>
        <PageHeading
          title="Your profile"
          description="Your current account and permissions, verified by AegisCore."
        />
        <Card className="max-w-2xl p-6">
          <dl className="grid gap-6 sm:grid-cols-2">
            {[
              ["Display name", user?.displayName],
              ["Work email", user?.email],
              ["Assigned roles", user?.roles.join(", ") || "No roles assigned"],
            ].map(([label, value]) => (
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
  return (
    <>
      <PageHeading
        title={title}
        description={
          dashboard
            ? "Your workspace for secure decisions and accountable actions."
            : "This workspace is prepared for the next implementation task."
        }
        action={
          <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-action">
            Frontend foundation
          </span>
        }
      />
      {dashboard && (
        <>
          <Card className="flex flex-wrap items-center justify-between gap-5 border-l-4 border-l-primary p-6">
            <div className="flex items-start gap-4">
              <div className="rounded-xl bg-blue-50 p-3 text-action">
                <ShieldCheck size={24} aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-lg font-semibold">
                  Welcome, {user?.displayName}.
                </h2>
                <p className="mt-1 max-w-xl text-sm leading-6 text-muted">
                  Your account is connected. Use your role-specific workspace to
                  get started.
                </p>
              </div>
            </div>
            <Link to="/profile" className="btn">
              View profile
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </Card>
          <div
            aria-label="Dashboard metrics awaiting integration"
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            {[
              ["Total requests", Files],
              ["Pending approvals", Clock3],
              ["Approved requests", CheckCircle2],
              ["Rejected requests", XCircle],
            ].map(([label, Icon]) => (
              <KpiCard
                key={String(label)}
                label={String(label)}
                value={"\u2014"}
                description="Dashboard data not connected yet"
                icon={typeof Icon !== "string" ? <Icon size={20} /> : null}
              />
            ))}
          </div>
        </>
      )}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-5">
          <h2 className="font-semibold">
            {dashboard ? "Recent requests" : title}
          </h2>
          <span className="text-xs text-muted">Integration pending</span>
        </div>
        <DataTable<{ id: string }>
          caption={`${title} requests`}
          columns={[
            { key: "reference", label: "Reference", render: (r) => r.id },
            { key: "category", label: "Category", render: () => null },
            { key: "amount", label: "Amount", render: () => null },
            { key: "stage", label: "Current stage", render: () => null },
            { key: "status", label: "Status", render: () => null },
          ]}
          rows={[]}
          rowKey={(r) => r.id}
        />
        <EmptyState
          title="Your workspace is ready"
          description="This is a foundation page. Business data and actions will be connected in a later task; no request results are being shown."
        />
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-6">
          <h2 className="font-semibold">Approval policy</h2>
          <p className="mt-3 text-sm leading-7 text-muted">
            Amounts up to and including 10,000 require one approval. Higher
            amounts require two distinct approvers. All requests require a
            positive amount.
          </p>
        </Card>
        <Card className="p-6">
          <h2 className="font-semibold">Accountability by design</h2>
          <p className="mt-3 text-sm leading-7 text-muted">
            Requesters cannot approve their own requests. Successful submissions
            and decisions are recorded in append-only audit history.
          </p>
        </Card>
      </div>
    </>
  );
}
