import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, RefreshCw } from "lucide-react";
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeading,
  StatusBadge,
} from "../../components/ui";
import { listRequests } from "../../services/requests";
import type { RequestPage, RequestRecord } from "../../types/requests";
import { timestamp, stageLabel } from "./validation";
export function RequestListPage({
  inbox = false,
  title,
}: {
  inbox?: boolean;
  title: string;
}) {
  const [page, setPage] = useState<RequestPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [retry, setRetry] = useState(0);
  const cursor = cursors[cursors.length - 1];
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    listRequests(inbox, cursor, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setPage(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : "Could not load requests");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [inbox, cursor, retry]);
  return (
    <>
      <PageHeading
        title={title}
        description={
          inbox
            ? "Requests assigned to you at their current approval stage."
            : "Track your expense and access requests through each approval stage."
        }
        action={
          !inbox ? (
            <Link className="btn btn-primary" to="/requests/new">
              <Plus size={16} />
              New Request
            </Link>
          ) : undefined
        }
      />
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <h2 className="font-semibold">
            {inbox ? "Pending decisions" : "Your requests"}
          </h2>
          <Button disabled={loading} onClick={() => setRetry((x) => x + 1)}>
            <RefreshCw size={15} />
            Refresh
          </Button>
        </div>
        {loading ? (
          <LoadingState />
        ) : error ? (
          <div className="space-y-4 p-5">
            <ErrorState message={error} />
            <Button onClick={() => setRetry((x) => x + 1)}>Retry</Button>
          </div>
        ) : page?.requests.length ? (
          <DataTable<RequestRecord>
            caption={title}
            rowKey={(r) => r.id}
            rows={page.requests}
            columns={[
              {
                key: "reference",
                label: "Reference",
                render: (r) => (
                  <Link
                    className="font-semibold text-action underline underline-offset-4"
                    to={`/requests/${r.id}`}
                  >
                    {r.reference}
                  </Link>
                ),
              },
              {
                key: "type",
                label: inbox ? "Requester" : "Type",
                render: (r) =>
                  inbox ? (
                    <div className="max-w-56">
                      <p className="font-medium">{r.requester.displayName}</p>
                      {r.requester.email && (
                        <p
                          className="truncate text-xs text-muted"
                          title={r.requester.email}
                        >
                          {r.requester.email}
                        </p>
                      )}
                    </div>
                  ) : (
                    r.type
                  ),
              },
              {
                key: "category",
                label: "Category",
                render: (r) => (
                  <span className="block max-w-44 truncate" title={r.category}>
                    {r.category}
                  </span>
                ),
              },
              {
                key: "amount",
                label: "Amount",
                render: (r) => (
                  <span className="font-mono tabular-nums">{r.amount}</span>
                ),
              },
              {
                key: "stage",
                label: "Approval stage",
                render: (r) =>
                  stageLabel(r.status, r.activeStage, r.requiredStages),
              },
              {
                key: "status",
                label: "Status",
                render: (r) => <StatusBadge status={r.status} />,
              },
              {
                key: "date",
                label: "Submitted",
                render: (r) => timestamp(r.submittedAt),
              },
            ]}
          />
        ) : (
          <EmptyState
            title={inbox ? "No pending approvals" : "No requests yet"}
            description={
              inbox
                ? "You have no actionable assignments on this page."
                : "Create a request to begin its approval workflow."
            }
          />
        )}
        <div className="flex items-center justify-between border-t border-line p-5">
          <span className="text-xs text-muted">
            Page {cursors.length}
            {page && !loading && !error
              ? ` | ${page.requests.length} records on this page`
              : ""}
          </span>
          <div className="flex gap-2">
            <Button
              disabled={loading || cursors.length === 1}
              onClick={() => setCursors((c) => c.slice(0, -1))}
            >
              Previous
            </Button>
            <Button
              disabled={loading || !!error || !page?.nextCursor}
              onClick={() => {
                if (page?.nextCursor)
                  setCursors((c) => [...c, page.nextCursor]);
              }}
            >
              Next
            </Button>
          </div>
        </div>
      </Card>
    </>
  );
}
