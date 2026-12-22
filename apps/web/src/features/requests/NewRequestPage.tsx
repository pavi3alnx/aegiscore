import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Button,
  Card,
  ErrorState,
  LoadingState,
  PageHeading,
} from "../../components/ui";
import { approvers, submitRequest } from "../../services/requests";
import type { Person, Submission } from "../../types/requests";
import { useAuth } from "../auth/AuthProvider";
import { amountState, meaningful } from "./validation";
export function NewRequestPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [type, setType] = useState<"EXPENSE" | "ACCESS">("EXPENSE");
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const monetary = amountState(amount);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    approvers(controller.signal)
      .then((p) => {
        if (!controller.signal.aborted)
          setPeople(p.filter((person) => person.id !== user?.id));
      })
      .catch((e) => {
        if (!controller.signal.aborted) setLoadError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [retry, user?.id]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pending.current) return;
    setError("");
    if (
      !meaningful(category, 100) ||
      !meaningful(reason, 2000) ||
      !monetary.valid
    ) {
      setError(
        "Enter a meaningful category (up to 100 characters), reason (up to 2,000 characters), and a positive decimal amount with at most two decimal places.",
      );
      return;
    }
    const eligible = (id: string) =>
      people.some((p) => p.id === id) && id !== user?.id;
    if (
      !eligible(first) ||
      (monetary.twoStages && (!eligible(second) || second === first))
    ) {
      setError(
        "Select eligible approvers. Stage 1 and stage 2 must be different people.",
      );
      return;
    }
    const body: Submission = {
      type,
      category: category.trim(),
      amount,
      reason: reason.trim(),
      assignments: [
        { stage: 1, approverId: first },
        ...(monetary.twoStages ? [{ stage: 2, approverId: second }] : []),
      ],
    };
    const fingerprint = JSON.stringify(body);
    if (attempt.current?.fingerprint !== fingerprint)
      attempt.current = { fingerprint, key: crypto.randomUUID() };
    pending.current = true;
    setBusy(true);
    try {
      const result = await submitRequest(body, attempt.current!.key);
      navigate(`/requests/${result.request.id}`, {
        replace: true,
        state: {
          message: `Request ${result.request.reference} submitted successfully.`,
        },
      });
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Submission failed. Retry with unchanged fields to reuse the same submission key.",
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeading
        title="New Request"
        description="Submit an expense or access request for accountable approval."
      />
      {loading ? (
        <Card>
          <LoadingState />
        </Card>
      ) : loadError ? (
        <Card className="space-y-4 p-5">
          <ErrorState message={loadError} />
          <Button onClick={() => setRetry((x) => x + 1)}>
            Retry loading approvers
          </Button>
        </Card>
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
          <Card className="p-6">
            <form
              onSubmit={submit}
              noValidate
              className="space-y-5"
              aria-busy={busy}
            >
              {error && <ErrorState message={error} />}
              <fieldset disabled={busy} className="space-y-5">
                <label className="block text-sm font-semibold">
                  Request type
                  <select
                    className="field mt-2"
                    value={type}
                    onChange={(e) =>
                      setType(e.target.value as "EXPENSE" | "ACCESS")
                    }
                  >
                    <option value="EXPENSE">EXPENSE</option>
                    <option value="ACCESS">ACCESS</option>
                  </select>
                </label>
                <div className="grid gap-5 sm:grid-cols-2">
                  <label className="block text-sm font-semibold">
                    Category
                    <input
                      className="field mt-2"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      maxLength={100}
                    />
                  </label>
                  <label className="block text-sm font-semibold">
                    Amount
                    <input
                      inputMode="decimal"
                      className="field mt-2"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="0.00"
                    />
                  </label>
                </div>
                <label className="block text-sm font-semibold">
                  Reason
                  <textarea
                    className="field mt-2 min-h-32"
                    maxLength={2000}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
                <label className="block text-sm font-semibold">
                  Stage 1 approver
                  <select
                    className="field mt-2"
                    value={first}
                    onChange={(e) => {
                      setFirst(e.target.value);
                      if (e.target.value === second) setSecond("");
                    }}
                  >
                    <option value="">Select an approver</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.displayName}
                      </option>
                    ))}
                  </select>
                </label>
                {monetary.twoStages && (
                  <label className="block text-sm font-semibold">
                    Stage 2 approver
                    <select
                      className="field mt-2"
                      value={second}
                      onChange={(e) => setSecond(e.target.value)}
                    >
                      <option value="">Select a different approver</option>
                      {people
                        .filter((p) => p.id !== first)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.displayName}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                {people.length === 0 && (
                  <p role="status" className="text-sm text-muted">
                    No eligible approvers are available. Contact an
                    administrator.
                  </p>
                )}
                <p className="text-xs leading-5 text-muted">
                  If submission fails, retry with unchanged fields to reuse its
                  idempotency key. Reloading this page loses that in-memory key.
                </p>
                <div className="flex justify-end gap-3">
                  {busy ? (
                    <Button disabled>Cancel</Button>
                  ) : (
                    <Link className="btn" to="/requests">
                      Cancel
                    </Link>
                  )}
                  <Button
                    primary
                    type="submit"
                    disabled={busy || people.length === 0}
                  >
                    {busy ? "Submitting..." : "Submit request"}
                  </Button>
                </div>
              </fieldset>
            </form>
          </Card>
          <Card className="p-6">
            <h2 className="font-semibold">Approval policy</h2>
            <p className="mt-4 text-sm leading-7 text-muted">
              Amounts up to and including 10,000 require one approver. Higher
              amounts require two distinct approvers. Both request types require
              a positive amount. You cannot approve your own request.
            </p>
            <p className="mt-4 rounded-lg bg-blue-50 p-3 text-sm text-action">
              {monetary.twoStages
                ? "Two approval stages required"
                : "One approval stage for amounts up to 10,000"}
            </p>
          </Card>
        </div>
      )}
    </>
  );
}
