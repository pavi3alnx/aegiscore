import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { RefreshCw } from "lucide-react";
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
import { getAdminRequests } from "../../services/admin";
import type { AdminRequest } from "../../services/admin";
import { stageLabel, timestamp } from "../requests/validation";

const statuses = ["ALL", "PENDING", "APPROVED", "REJECTED"] as const;

export function AdminRequestsPage() {
  const [params, setParams] = useSearchParams();
  const selected = statuses.includes(
    params.get("status") as (typeof statuses)[number],
  )
    ? (params.get("status") as (typeof statuses)[number])
    : "ALL";
  const [requests, setRequests] = useState<AdminRequest[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [stack, setStack] = useState<(string | undefined)[]>([undefined]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const pageCursor = stack[stack.length - 1];

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    getAdminRequests({
      status: selected === "ALL" ? undefined : selected,
      cursor: pageCursor,
    })
      .then((page) => {
        if (!controller.signal.aborted) {
          setRequests(page.requests);
          setCursor(page.nextCursor);
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error ? cause.message : "Unable to load requests.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [selected, pageCursor, revision]);

  function changeStatus(value: string) {
    setParams(value === "ALL" ? {} : { status: value }, { replace: true });
    setStack([undefined]);
  }

  return (
    <div className="space-y-5">
      <PageHeading
        title="Requests"
        description="Review requests across AegisCore and open a complete decision and audit history."
        action={
          <Button disabled={loading} onClick={() => setRevision((v) => v + 1)}>
            <RefreshCw size={15} /> Refresh
          </Button>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <label className="flex items-center gap-2 text-sm font-semibold">
            Request status
            <select
              className="field max-w-44 py-2"
              value={selected}
              onChange={(event) => changeStatus(event.target.value)}
            >
              {statuses.map((status) => (
                <option key={status} value={status}>
                  {status === "ALL"
                    ? "All requests"
                    : status[0] + status.slice(1).toLowerCase()}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-muted">
            Page contains {requests.length} requests
          </p>
        </div>
        {loading ? (
          <LoadingState />
        ) : error ? (
          <div className="space-y-3 p-4">
            <ErrorState message={error} />
            <Button onClick={() => setRevision((v) => v + 1)}>Retry</Button>
          </div>
        ) : requests.length ? (
          <DataTable<AdminRequest>
            caption="All administrative requests"
            rows={requests}
            rowKey={(request) => request.id}
            columns={[
              {
                key: "reference",
                label: "Reference",
                render: (r) => (
                  <Link
                    className="font-semibold text-action hover:underline"
                    to={`/admin/requests/${r.id}`}
                  >
                    {r.reference}
                  </Link>
                ),
              },
              {
                key: "requester",
                label: "Requester",
                render: (r) => (
                  <div className="max-w-56">
                    <p className="font-medium">{r.requester.displayName}</p>
                    <p
                      className="truncate text-xs text-muted"
                      title={r.requester.email}
                    >
                      {r.requester.email}
                    </p>
                  </div>
                ),
              },
              { key: "type", label: "Type", render: (r) => r.type },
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
                  <span className="whitespace-nowrap font-mono tabular-nums">
                    {r.amount}
                  </span>
                ),
              },
              {
                key: "stage",
                label: "Stage",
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
            title="No requests match"
            description="Choose another status or refresh the list."
          />
        )}
        <div className="flex items-center justify-between border-t border-line px-4 py-3">
          <Button
            disabled={loading || stack.length <= 1}
            onClick={() => setStack((value) => value.slice(0, -1))}
          >
            Previous
          </Button>
          <span className="text-xs text-muted">Page {stack.length}</span>
          <Button
            disabled={loading || !cursor}
            onClick={() => cursor && setStack((value) => [...value, cursor])}
          >
            Next
          </Button>
        </div>
      </Card>
    </div>
  );
}
