import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Filter, ScrollText } from "lucide-react";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeading,
} from "../../components/ui";
import {
  getAuditEvents,
  type AuditEvent,
  type AuditFilters,
} from "../../services/admin";
import { auditDescription } from "../requests/validation";

const initialFilters = {
  category: "",
  stage: "",
  state: "",
  date: "",
  from: "",
  to: "",
};

function snapshot(value: Record<string, unknown> | null) {
  return value ? JSON.stringify(value, null, 2) : "No previous state";
}

export function AdminAuditPage() {
  const [values, setValues] = useState(initialFilters);
  const [active, setActive] = useState<AuditFilters>({ limit: 30 });
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (filters: AuditFilters, append = false) => {
    setLoading(!append);
    setMoreLoading(append);
    setError("");
    try {
      const result = await getAuditEvents(filters);
      setEvents((current) =>
        append ? [...current, ...result.events] : result.events,
      );
      setNextCursor(result.nextCursor);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load audit events.");
    } finally {
      setLoading(false);
      setMoreLoading(false);
    }
  }, []);
  useEffect(() => {
    void load(active);
  }, [active, load]);

  function apply(event: FormEvent) {
    event.preventDefault();
    const filters: AuditFilters = { limit: 30 };
    for (const key of [
      "category",
      "stage",
      "state",
      "date",
      "from",
      "to",
    ] as const)
      if (values[key]) filters[key] = values[key];
    setActive(filters);
  }

  function clear() {
    setValues(initialFilters);
    setActive({ limit: 30 });
  }

  function more() {
    if (nextCursor) void load({ ...active, cursor: nextCursor }, true);
  }

  return (
    <div className="space-y-7">
      <PageHeading
        title="Audit Logs"
        description="Review append-only request events with server-applied filters for category, stage, request state and date."
      />
      <Card className="p-5 sm:p-6">
        <form onSubmit={apply} className="space-y-4">
          <div className="flex items-center gap-2">
            <Filter size={18} className="text-action" aria-hidden="true" />
            <h2 className="font-semibold">Filter events</h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <label className="text-sm font-semibold">
              Category
              <input
                className="field mt-2"
                value={values.category}
                onChange={(e) =>
                  setValues({ ...values, category: e.target.value })
                }
                maxLength={100}
                placeholder="All categories"
              />
            </label>
            <label className="text-sm font-semibold">
              Approval stage
              <select
                className="field mt-2"
                value={values.stage}
                onChange={(e) =>
                  setValues({ ...values, stage: e.target.value })
                }
              >
                <option value="">All stages</option>
                <option value="1">Stage 1</option>
                <option value="2">Stage 2</option>
              </select>
            </label>
            <label className="text-sm font-semibold">
              Request state at event
              <select
                className="field mt-2"
                value={values.state}
                onChange={(e) =>
                  setValues({ ...values, state: e.target.value })
                }
              >
                <option value="">All states</option>
                <option value="PENDING">Pending</option>
                <option value="APPROVED">Approved</option>
                <option value="REJECTED">Rejected</option>
              </select>
            </label>
            <label className="text-sm font-semibold">
              Exact event date
              <input
                type="date"
                className="field mt-2"
                value={values.date}
                onChange={(e) =>
                  setValues({
                    ...values,
                    date: e.target.value,
                    from: "",
                    to: "",
                  })
                }
              />
            </label>
            <label className="text-sm font-semibold">
              From date
              <input
                type="date"
                className="field mt-2"
                value={values.from}
                disabled={!!values.date}
                onChange={(e) =>
                  setValues({ ...values, from: e.target.value, date: "" })
                }
              />
            </label>
            <label className="text-sm font-semibold">
              To date
              <input
                type="date"
                className="field mt-2"
                value={values.to}
                disabled={!!values.date}
                onChange={(e) =>
                  setValues({ ...values, to: e.target.value, date: "" })
                }
              />
            </label>
          </div>
          <p className="text-xs text-muted">
            Date range includes both selected UTC calendar dates. Enter both
            range dates or use an exact date.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button primary type="submit">
              Apply filters
            </Button>
            <Button type="button" onClick={clear}>
              Clear filters
            </Button>
          </div>
        </form>
      </Card>
      <Card>
        <div className="flex items-center gap-2 border-b border-line px-5 py-5">
          <ScrollText size={18} className="text-action" aria-hidden="true" />
          <h2 className="font-semibold">Request event history</h2>
        </div>
        {loading ? (
          <LoadingState />
        ) : error ? (
          <div className="space-y-3 p-5">
            <ErrorState message={error} />
            <Button onClick={() => void load(active)}>Retry</Button>
          </div>
        ) : events.length === 0 ? (
          <EmptyState
            title="No matching audit events"
            description="Try changing or clearing the filters to see other request events."
          />
        ) : (
          <>
            <div className="divide-y divide-line">
              {events.map((event) => (
                <article key={event.id} className="space-y-3 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">
                        {auditDescription(event.action, event.stage)}
                      </p>
                      <p className="mt-1 text-sm text-muted">
                        {event.request.reference} · {event.request.category} ·{" "}
                        {event.request.amount}
                      </p>
                    </div>
                    <time
                      className="text-xs text-muted"
                      dateTime={event.occurredAt}
                    >
                      {new Date(event.occurredAt).toLocaleString()}
                    </time>
                  </div>
                  <dl className="grid gap-2 text-sm sm:grid-cols-3">
                    <div>
                      <dt className="text-xs text-muted">Actor</dt>
                      <dd>{event.actor.displayName}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted">Approval stage</dt>
                      <dd>{event.stage ? `Stage ${event.stage}` : "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted">State after event</dt>
                      <dd>{String(event.newState.status ?? "—")}</dd>
                    </div>
                  </dl>
                  <details className="text-sm">
                    <summary className="cursor-pointer font-medium text-action">
                      View state changes
                    </summary>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div>
                        <p className="mb-1 text-xs font-semibold text-muted">
                          Previous
                        </p>
                        <pre className="overflow-auto rounded-lg bg-slate-50 p-3 text-xs">
                          {snapshot(event.previousState)}
                        </pre>
                      </div>
                      <div>
                        <p className="mb-1 text-xs font-semibold text-muted">
                          New
                        </p>
                        <pre className="overflow-auto rounded-lg bg-slate-50 p-3 text-xs">
                          {snapshot(event.newState)}
                        </pre>
                      </div>
                    </div>
                  </details>
                </article>
              ))}
            </div>
            {nextCursor && (
              <div className="flex justify-center border-t border-line p-4">
                <Button disabled={moreLoading} onClick={more}>
                  {moreLoading ? "Loading…" : "Load more events"}
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
