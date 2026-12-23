import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, RefreshCw } from "lucide-react";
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
import {
  getAdminRequest,
  getEligibleApprovers,
  reassignApprover,
  type AdminPerson,
  type AdminRequest,
  type AdminAuditEvent,
} from "../../services/admin";
import type { Decision } from "../../types/requests";
import {
  auditDescription,
  auditState,
  stageLabel,
  timestamp,
} from "../requests/validation";

type AdminDecision = Decision & { actor: AdminPerson };

export function AdminRequestDetailsPage() {
  const { id = "" } = useParams();
  const [request, setRequest] = useState<AdminRequest | null>(null);
  const [decisions, setDecisions] = useState<AdminDecision[]>([]);
  const [events, setEvents] = useState<AdminAuditEvent[]>([]);
  const [approvers, setApprovers] = useState<AdminPerson[]>([]);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [savingStage, setSavingStage] = useState<number | null>(null);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    Promise.all([
      getAdminRequest(id, controller.signal),
      getEligibleApprovers(),
    ])
      .then(([detail, list]) => {
        if (controller.signal.aborted) return;
        setRequest(detail.request);
        setDecisions(detail.decisions);
        setEvents(detail.auditEvents);
        setApprovers(list.approvers);
        setDrafts(
          Object.fromEntries(
            detail.request.assignments.map((a) => [a.stage, a.approverId]),
          ),
        );
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : "Unable to load request details.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [id, revision]);

  async function save(stage: number) {
    if (!request || savingStage !== null) return;
    setSavingStage(stage);
    setFeedback("");
    setError("");
    try {
      const result = await reassignApprover(
        request.id,
        stage,
        drafts[stage],
        request.version,
      );
      setFeedback(
        `Stage ${stage} approver reassigned to ${result.assignment.approver.displayName}.`,
      );
      setRevision((value) => value + 1);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to reassign the approver.",
      );
    } finally {
      setSavingStage(null);
    }
  }

  if (loading)
    return (
      <Card>
        <LoadingState />
      </Card>
    );
  if (error && !request)
    return (
      <>
        <PageHeading
          title="Request unavailable"
          description="Admin request details could not be loaded."
        />
        <ErrorState message={error} />
        <Button onClick={() => setRevision((v) => v + 1)}>Retry</Button>
      </>
    );
  if (!request) return null;

  return (
    <div className="space-y-5">
      <PageHeading
        title={request.reference}
        description={`${request.type} · ${request.category} · submitted ${timestamp(request.submittedAt)}`}
        action={<StatusBadge status={request.status} />}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link className="btn" to="/admin/requests">
          <ArrowLeft size={15} /> All requests
        </Link>
        <Button
          disabled={loading}
          onClick={() => setRevision((value) => value + 1)}
        >
          <RefreshCw size={15} /> Refresh
        </Button>
      </div>
      {feedback && (
        <p
          role="status"
          className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800"
        >
          {feedback}
        </p>
      )}
      {error && <ErrorState message={error} />}
      <Card className="p-4 sm:p-5">
        <h2 className="mb-4 font-semibold">Request details</h2>
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="detail-label">Requester</dt>
            <dd className="mt-1 text-sm font-medium">
              {request.requester.displayName}
            </dd>
            <dd className="text-xs text-muted">{request.requester.email}</dd>
          </div>
          <div>
            <dt className="detail-label">Amount</dt>
            <dd className="mt-1 font-mono text-sm tabular-nums">
              {request.amount}
            </dd>
          </div>
          <div>
            <dt className="detail-label">Approval stage</dt>
            <dd className="mt-1 text-sm">
              {stageLabel(
                request.status,
                request.activeStage,
                request.requiredStages,
              )}
            </dd>
          </div>
          <div>
            <dt className="detail-label">Submitted</dt>
            <dd className="mt-1 text-sm">{timestamp(request.submittedAt)}</dd>
          </div>
        </dl>
        <div className="mt-4 border-t border-line pt-4">
          <h3 className="detail-label">Reason</h3>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm">
            {request.reason}
          </p>
        </div>
      </Card>
      <Card>
        <div className="border-b border-line px-4 py-3">
          <h2 className="font-semibold">Approver assignments</h2>
          <p className="mt-1 text-xs text-muted">
            Only pending, undecided stages can be reassigned. Completed stages
            and decisions remain unchanged.
          </p>
        </div>
        <DataTable
          caption="Approval assignments by stage"
          rows={request.assignments}
          rowKey={(assignment) => assignment.id}
          columns={[
            {
              key: "stage",
              label: "Stage",
              render: (assignment) => `Stage ${assignment.stage}`,
            },
            {
              key: "assignee",
              label: "Assigned approver",
              render: (assignment) => (
                <div>
                  <p className="font-medium">
                    {assignment.approver.displayName}
                  </p>
                  <p className="text-xs text-muted">
                    {assignment.approver.email}
                  </p>
                </div>
              ),
            },
            {
              key: "status",
              label: "Stage status",
              render: (assignment) =>
                assignment.decision
                  ? `${assignment.decision.outcome} · ${timestamp(assignment.decision.decidedAt)}`
                  : request.status !== "PENDING"
                    ? "Closed"
                    : request.activeStage === assignment.stage
                      ? "Actionable"
                      : "Waiting for prior stage",
            },
            {
              key: "reassign",
              label: "Reassign",
              render: (assignment) => {
                const eligible = approvers.filter(
                  (candidate) =>
                    candidate.id !== request.requesterId &&
                    !request.assignments.some(
                      (other) =>
                        other.stage !== assignment.stage &&
                        other.approverId === candidate.id,
                    ),
                );
                const disabled =
                  request.status !== "PENDING" ||
                  !!assignment.decision ||
                  savingStage !== null;
                return (
                  <div className="flex min-w-64 flex-wrap gap-2">
                    <select
                      aria-label={`Stage ${assignment.stage} approver`}
                      className="field min-w-40 flex-1 py-2"
                      disabled={disabled}
                      value={drafts[assignment.stage] ?? assignment.approverId}
                      onChange={(event) =>
                        setDrafts((current) => ({
                          ...current,
                          [assignment.stage]: event.target.value,
                        }))
                      }
                    >
                      {eligible.map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>
                          {candidate.displayName} · {candidate.email}
                        </option>
                      ))}
                    </select>
                    <Button
                      primary
                      disabled={
                        disabled ||
                        drafts[assignment.stage] === assignment.approverId
                      }
                      onClick={() => void save(assignment.stage)}
                    >
                      {savingStage === assignment.stage ? "Saving…" : "Save"}
                    </Button>
                  </div>
                );
              },
            },
          ]}
        />
      </Card>
      <Card>
        <h2 className="border-b border-line px-4 py-3 font-semibold">
          Approval decisions
        </h2>
        {decisions.length ? (
          <DataTable<AdminDecision>
            caption="All request decisions"
            rows={decisions}
            rowKey={(decision) => decision.id}
            columns={[
              {
                key: "stage",
                label: "Stage",
                render: (decision) => `Stage ${decision.stage}`,
              },
              {
                key: "actor",
                label: "Decision actor",
                render: (decision) => (
                  <div>
                    {decision.actor.displayName}
                    <div className="text-xs text-muted">
                      {decision.actor.email}
                    </div>
                  </div>
                ),
              },
              {
                key: "outcome",
                label: "Decision",
                render: (decision) => <StatusBadge status={decision.outcome} />,
              },
              {
                key: "time",
                label: "Timestamp",
                render: (decision) => timestamp(decision.decidedAt),
              },
              {
                key: "reason",
                label: "Rejection reason",
                render: (decision) => decision.rejectionReason || "—",
              },
            ]}
          />
        ) : (
          <EmptyState
            title="No decisions yet"
            description="Stage decisions will appear here when recorded."
          />
        )}
      </Card>
      <Card>
        <h2 className="border-b border-line px-4 py-3 font-semibold">
          Audit history
        </h2>
        {events.length ? (
          <ol className="divide-y divide-line">
            {events.map((event) => (
              <li key={event.id} className="px-4 py-3">
                <p className="text-sm font-semibold">
                  {auditDescription(event.action, event.stage)}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {event.actor.displayName} · {event.actor.email} ·{" "}
                  {timestamp(event.occurredAt)}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {auditState(event.previousState)} →{" "}
                  {auditState(event.newState)}
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState
            title="No audit events"
            description="No events are recorded for this request."
          />
        )}
      </Card>
    </div>
  );
}
