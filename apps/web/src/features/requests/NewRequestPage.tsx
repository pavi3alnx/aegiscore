import { useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LoaderCircle } from "lucide-react";
import { Button, Card, ErrorState, PageHeading } from "../../components/ui";
import { submitRequest } from "../../services/requests";
import type { Submission } from "../../types/requests";
import { amountState, meaningful } from "./validation";
export function NewRequestPage() {
  const navigate = useNavigate();
  const [type, setType] = useState<"EXPENSE" | "ACCESS">("EXPENSE");
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const monetary = amountState(amount);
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
        "Check the required fields. Amount must be positive, with up to 16 whole-number digits and two decimal places.",
      );
      return;
    }
    const body: Submission = {
      type,
      category: category.trim(),
      amount,
      reason: reason.trim(),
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
                    maxLength={19}
                    aria-label="Amount"
                    aria-invalid={amount.length > 0 && !monetary.valid}
                  />
                  <span className="mt-1 block text-xs text-muted">
                    Positive amount; maximum two decimal places.
                  </span>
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
              <p className="text-xs leading-5 text-muted">
                Approvers are assigned automatically using current workload. If
                submission fails, retry with unchanged fields to reuse its
                idempotency key; reloading loses that in-memory key.
              </p>
              <div className="flex justify-end gap-3">
                {busy ? (
                  <Button disabled>Cancel</Button>
                ) : (
                  <Link className="btn" to="/requests">
                    Cancel
                  </Link>
                )}
                <Button primary type="submit" disabled={busy} aria-busy={busy}>
                  {busy ? (
                    <>
                      <LoaderCircle className="animate-spin" size={15} />{" "}
                      Submitting…
                    </>
                  ) : (
                    "Submit request"
                  )}
                </Button>
              </div>
            </fieldset>
          </form>
        </Card>
        <Card className="p-6">
          <h2 className="font-semibold">Approval policy</h2>
          <p className="mt-4 text-sm leading-7 text-muted">
            The system assigns active approvers automatically using their
            outstanding workload. Amounts up to and including 10,000 require one
            approval stage. Higher amounts require two distinct approvers; stage
            2 becomes actionable after stage 1 is approved.
          </p>
          <p className="mt-4 rounded-lg bg-blue-50 p-3 text-sm text-action">
            {!monetary.valid
              ? "Enter a valid positive amount to preview approval stages."
              : monetary.twoStages
                ? "Two distinct approval stages required."
                : "One approval stage required (amount up to 10,000)."}
          </p>
        </Card>
      </div>
    </>
  );
}
