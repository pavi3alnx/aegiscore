import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import {
  Button,
  Card,
  DataTable,
  Dialog,
  ErrorState,
  LoadingState,
  PageHeading,
  StatusBadge,
} from "../../components/ui";
import { ApiError } from "../../services/api";
import { history, decide } from "../../services/requests";
import { useAuth } from "../auth/AuthProvider";
import type { RequestHistory, Decision } from "../../types/requests";
import {
  auditDescription,
  auditState,
  meaningful,
  timestamp,
  stageLabel,
} from "./validation";
export function RequestDetailsPage() {
  const { id = "" } = useParams();
  const location = useLocation();
  const { user } = useAuth();
  const [data, setData] = useState<RequestHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [command, setCommand] = useState<"APPROVE" | "REJECT" | null>(null);
  const [reason, setReason] = useState("");
  const [decisionError, setDecisionError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [blocked, setBlocked] = useState(false);
  const [success, setSuccess] = useState<{
    message: string;
    tone: "positive" | "neutral";
  } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    history(id, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setData(result);
          setBlocked(false);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [id, revision]);
  useEffect(() => {
    setCommand(null);
    setReason("");
    setDecisionError("");
    setSuccess(null);
  }, [id]);
  const r = data?.request;
  const current = r?.assignments.find((a) => a.stage === r.activeStage);
  const eligible =
    !!r &&
    r.status === "PENDING" &&
    r.requesterId !== user?.id &&
    !!user?.roles.includes("APPROVER") &&
    current?.approverId === user?.id &&
    !current?.decision &&
    !r.assignments.some((a) => a.decision?.actorId === user?.id);
  async function confirm() {
    if (!command || !r || pending.current) return;
    setDecisionError("");
    if (command === "REJECT" && !meaningful(reason, 2000)) {
      setDecisionError(
        "Enter a meaningful rejection reason, up to 2,000 characters.",
      );
      return;
    }
    pending.current = true;
    setBusy(true);
    try {
      const result = await decide(r.id, r.version, command, reason.trim());
      setSuccess({
        message:
          command === "REJECT"
            ? `Request ${result.request.reference} rejected.`
            : `Approval recorded for ${result.request.reference}.`,
        tone: command === "REJECT" ? "neutral" : "positive",
      });
      setCommand(null);
      setReason("");
      setRevision((x) => x + 1);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      setCommand(null);
      setBlocked(true);
      setDecisionError(
        status === 409
          ? "This request changed or was already decided. Refresh history before continuing."
          : status === 403
            ? "You no longer have permission for this decision. Refresh history to see the current assignment."
            : status === 404
              ? "This request is unavailable or you no longer have access."
              : e instanceof Error
                ? e.message
                : "Decision could not be confirmed. Refresh before retrying.",
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const submitted = (location.state as { message?: string } | null)?.message;
  if (loading)
    return (
      <Card>
        <LoadingState />
      </Card>
    );
  if (error || !data || !r)
    return (
      <>
        <PageHeading
          title="Request unavailable"
          description="Only authorized request history can be displayed."
        />
        <ErrorState message={error || "Request not found"} />
        <Button onClick={() => setRevision((x) => x + 1)}>Retry</Button>
      </>
    );
  const actor = (actorId: string) =>
    r.requester.id === actorId
      ? r.requester.displayName
      : r.assignments.find((a) => a.approverId === actorId)?.approver
          .displayName || actorId;
  return (
    <>
      <PageHeading
        title={r.reference}
        description={`${r.type} | ${r.category}`}
        action={<StatusBadge status={r.status} />}
      />
      {(success || submitted) && (
        <p
          role="status"
          className={`rounded-md border px-3 py-2 text-sm ${success?.tone === "neutral" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-green-200 bg-green-50 text-green-800"}`}
        >
          {success?.message || submitted}
        </p>
      )}
      {decisionError && !command && <ErrorState message={decisionError} />}
      <div className="flex flex-wrap gap-3">
        <Link
          className="btn"
          to={user?.roles.includes("APPROVER") ? "/approvals" : "/requests"}
        >
          Back to workspace
        </Link>
        <Button
          disabled={busy}
          onClick={() => {
            setDecisionError("");
            setRevision((x) => x + 1);
          }}
        >
          Refresh history
        </Button>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(240px,1fr)]">
        <Card className="space-y-6 p-6">
          <h2 className="text-lg font-semibold">Request information</h2>
          <dl className="grid gap-5 sm:grid-cols-2">
            {[
              ["Requester", r.requester.displayName],
              ["Amount", r.amount],
              ["Type", r.type],
              ["Category", r.category],
              [
                "Current approval stage",
                stageLabel(r.status, r.activeStage, r.requiredStages),
              ],
              ["Submitted", timestamp(r.submittedAt)],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">
                  {label}
                </dt>
                <dd className="mt-2 break-words text-sm">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="border-t border-line pt-5">
            <h3 className="text-sm font-semibold">Reason</h3>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-7 text-muted">
              {r.reason}
            </p>
          </div>
          {data.decisions
            .filter((d) => d.outcome === "REJECTED")
            .map((d) => (
              <div key={d.id} className="rounded-lg bg-red-50 p-4">
                <h3 className="font-semibold text-red-800">Rejection reason</h3>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm text-red-800">
                  {d.rejectionReason}
                </p>
              </div>
            ))}
        </Card>
        <Card className="p-6">
          <h2 className="font-semibold">Assigned approvers</h2>
          <ol className="mt-5 space-y-5">
            {r.assignments.map((a) => (
              <li key={a.id} className="border-l-2 border-primary pl-4">
                <p className="text-xs font-semibold uppercase text-muted">
                  Stage {a.stage}
                </p>
                <p className="mt-1 text-sm font-semibold">
                  {a.approver.displayName}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {a.decision
                    ? a.decision.outcome
                    : r.status !== "PENDING"
                      ? "Not reached"
                      : r.activeStage === a.stage
                        ? "Awaiting decision"
                        : "Waiting for previous stage"}
                </p>
              </li>
            ))}
          </ol>
          {eligible && !blocked && (
            <div className="mt-6 flex flex-wrap gap-3 border-t border-line pt-5">
              <Button
                primary
                disabled={busy}
                onClick={() => {
                  setDecisionError("");
                  setCommand("APPROVE");
                }}
              >
                Approve
              </Button>
              <Button
                disabled={busy}
                onClick={() => {
                  setDecisionError("");
                  setCommand("REJECT");
                }}
              >
                Reject
              </Button>
            </div>
          )}
        </Card>
      </div>
      <Card>
        <h2 className="p-5 font-semibold">Approval decisions</h2>
        {data.decisions.length ? (
          <DataTable<Decision>
            caption="Approval decisions"
            rows={data.decisions}
            rowKey={(d) => d.id}
            columns={[
              { key: "stage", label: "Stage", render: (d) => d.stage },
              { key: "actor", label: "Actor", render: (d) => actor(d.actorId) },
              {
                key: "outcome",
                label: "Decision",
                render: (d) => <StatusBadge status={d.outcome} />,
              },
              {
                key: "timestamp",
                label: "Decided at",
                render: (d) => timestamp(d.decidedAt),
              },
              {
                key: "reason",
                label: "Rejection reason",
                render: (d) => d.rejectionReason || "Not applicable",
              },
            ]}
          />
        ) : (
          <p className="px-5 pb-6 text-sm text-muted">
            No decisions recorded yet.
          </p>
        )}
      </Card>
      <Card className="p-6">
        <h2 className="font-semibold">Audit timeline</h2>
        <ol className="mt-5 space-y-5">
          {data.auditEvents.map((e) => (
            <li key={e.id} className="border-l-2 border-line pl-4">
              <p className="text-sm font-semibold">
                {auditDescription(e.action, e.stage)}
              </p>
              <p className="mt-1 text-xs text-muted">
                {actor(e.actorId)} | {timestamp(e.occurredAt)}
                {e.stage ? ` | Stage ${e.stage}` : ""}
              </p>
              <p className="mt-1 break-words text-xs text-muted">
                {auditState(e.previousState)} → {auditState(e.newState)}
              </p>
            </li>
          ))}
        </ol>
      </Card>
      {command && (
        <Dialog
          open
          dismissible={!busy}
          onClose={() => {
            if (!busy) setCommand(null);
          }}
          title={
            command === "APPROVE" ? "Confirm approval" : "Confirm rejection"
          }
        >
          <p className="mb-5 text-sm leading-6 text-muted">
            {command === "APPROVE"
              ? `Approve stage ${r.activeStage} of ${r.reference}?`
              : `Reject ${r.reference}? This immediately ends the request.`}
          </p>
          {command === "REJECT" && (
            <label className="block text-sm font-semibold">
              Rejection reason
              <textarea
                className="field mb-5 mt-2 min-h-28"
                maxLength={2000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={busy}
              />
            </label>
          )}
          {decisionError && <ErrorState message={decisionError} />}
          <div className="mt-5 flex justify-end gap-3">
            <Button disabled={busy} onClick={() => setCommand(null)}>
              Cancel
            </Button>
            <Button primary disabled={busy} onClick={() => void confirm()}>
              {busy
                ? "Recording decision..."
                : command === "APPROVE"
                  ? "Confirm approval"
                  : "Confirm rejection"}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
