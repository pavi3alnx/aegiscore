import { beforeEach, describe, it, expect, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { RequestListPage } from "./features/requests/RequestListPage";
import { NewRequestPage } from "./features/requests/NewRequestPage";
import { RequestDetailsPage } from "./features/requests/RequestDetailsPage";
import { ProtectedRoute } from "./routes/ProtectedRoute";
import { amountState } from "./features/requests/validation";
import type { RequestRecord } from "./types/requests";
const auth = vi.hoisted(() => ({
  user: {
    id: "owner",
    displayName: "Requester",
    email: "owner@example.com",
    roles: ["REQUESTER"] as string[],
  },
}));
vi.mock("./features/auth/AuthProvider", () => ({ useAuth: () => auth }));
const fetchMock = vi.fn();
const record: RequestRecord = {
  id: "request-one",
  reference: "AEG-REQ-2026-00100",
  requesterId: "owner",
  requester: { id: "owner", displayName: "Requester" },
  type: "EXPENSE",
  category: "Travel",
  reason: "Customer visit",
  amount: "10001",
  status: "PENDING",
  activeStage: 1,
  requiredStages: 2,
  version: 4,
  submittedAt: "2026-12-22T10:00:00Z",
  updatedAt: "2026-12-22T10:00:00Z",
  assignments: [
    {
      id: "assignment-one",
      stage: 1,
      approverId: "approver-one",
      approver: { id: "approver-one", displayName: "Approver One" },
      decision: null,
    },
    {
      id: "assignment-two",
      stage: 2,
      approverId: "approver-two",
      approver: { id: "approver-two", displayName: "Approver Two" },
      decision: null,
    },
  ],
};
const history = (r = record) => ({
  request: r,
  decisions: [],
  auditEvents: [
    {
      id: "event",
      actorId: "owner",
      action: "REQUEST_SUBMITTED",
      occurredAt: r.submittedAt,
      stage: null,
      previousState: null,
      newState: { status: "PENDING", activeStage: 1, version: 1 },
    },
  ],
});
function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
function mount(element: React.ReactNode, path = "/requests") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/requests/:id" element={element} />
        <Route path="/requests" element={element} />
        <Route path="/approvals" element={element} />
        <Route path="/requests/new" element={element} />
      </Routes>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  auth.user = {
    id: "owner",
    displayName: "Requester",
    email: "owner@example.com",
    roles: ["REQUESTER"],
  };
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
async function form() {
  render(
    <MemoryRouter initialEntries={["/requests/new"]}>
      <Routes>
        <Route path="/requests/new" element={<NewRequestPage />} />
        <Route
          path="/requests/:id"
          element={<p>Request created destination</p>}
        />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByLabelText("Category");
  return userEvent.setup();
}
async function fill(u: ReturnType<typeof userEvent.setup>, amount = "10000") {
  await u.type(screen.getByLabelText("Category"), "Travel");
  await u.type(screen.getByLabelText("Amount"), amount);
  await u.type(screen.getByLabelText("Reason"), "Customer visit");
}
describe("requester workspace", () => {
  it("loads own requests, shows status and details links, and paginates", async () => {
    fetchMock
      .mockResolvedValueOnce(
        response({ requests: [record], nextCursor: "cursor-one" }),
      )
      .mockResolvedValueOnce(response({ requests: [], nextCursor: null }));
    mount(<RequestListPage title="My Requests" />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    expect(
      await screen.findByRole("link", { name: record.reference }),
    ).toHaveAttribute("href", "/requests/request-one");
    expect(screen.getByText("Pending")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("No requests yet")).toBeVisible();
    expect(fetchMock.mock.calls[1][0]).toContain("cursor=cursor-one");
  });
  it("shows error and retries the list", async () => {
    fetchMock
      .mockResolvedValueOnce(
        response({ error: { message: "Could not load" } }, 500),
      )
      .mockResolvedValueOnce(response({ requests: [], nextCursor: null }));
    mount(<RequestListPage title="My Requests" />);
    expect(await screen.findByRole("alert")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No requests yet")).toBeVisible();
  });
  it("validates money without floating point and enforces the threshold", () => {
    expect(amountState("0").valid).toBe(false);
    expect(amountState("-1").valid).toBe(false);
    expect(amountState("1.001").valid).toBe(false);
    expect(amountState("10000.00").twoStages).toBe(false);
    expect(amountState("10000.01").twoStages).toBe(true);
    expect(amountState("10001").twoStages).toBe(true);
  });
  it("validates form fields and hides stage two at 10000", async () => {
    const u = await form();
    await u.click(screen.getByRole("button", { name: "Submit request" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Amount must be positive",
    );
    await fill(u);
    expect(screen.queryByLabelText("Stage 2 approver")).not.toBeInTheDocument();
  });
  it("explains automatic assignment and submits only requester fields", async () => {
    const u = await form();
    await fill(u);
    expect(
      screen.getByText(/assigns active approvers automatically/i),
    ).toBeVisible();
    expect(screen.queryByLabelText("Stage 1 approver")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Stage 2 approver")).not.toBeInTheDocument();
    expect(
      screen.getByText("One approval stage required (amount up to 10,000)."),
    ).toBeVisible();
    fetchMock.mockResolvedValueOnce(response({ request: record }));
    await u.click(screen.getByRole("button", { name: "Submit request" }));
    await screen.findByText("Request created destination");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const submitted = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(Object.keys(submitted).sort()).toEqual([
      "amount",
      "category",
      "reason",
      "type",
    ]);
  });
  it("shows two approval stages above 10000", async () => {
    const u = await form();
    await fill(u, "10001");
    expect(
      screen.getByText("Two distinct approval stages required."),
    ).toBeVisible();
  });
  it("retries submission with the same idempotency key and navigates after confirmed success", async () => {
    const u = await form();
    await fill(u);
    fetchMock
      .mockResolvedValueOnce(response({}, 500))
      .mockResolvedValueOnce(response({ request: record }));
    await u.click(screen.getByRole("button", { name: "Submit request" }));
    expect(await screen.findByRole("alert")).toBeVisible();
    await u.click(screen.getByRole("button", { name: "Submit request" }));
    await screen.findByText("Request created destination");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const first = fetchMock.mock.calls[0][1];
    const second = fetchMock.mock.calls[1][1];
    expect(first.headers["Idempotency-Key"]).toBe(
      second.headers["Idempotency-Key"],
    );
    expect(JSON.parse(first.body)).not.toHaveProperty("requesterId");
  });
  it("renders real history fields and excludes requester decision actions", async () => {
    fetchMock.mockResolvedValueOnce(response(history()));
    mount(<RequestDetailsPage />, "/requests/request-one");
    expect(
      await screen.findByRole("heading", { name: record.reference }),
    ).toBeVisible();
    expect(screen.getByText("Customer visit")).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "Audit timeline" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Approve" }),
    ).not.toBeInTheDocument();
  });
});
describe("approver workspace", () => {
  it("shows inbox loading, records and empty state after refresh", async () => {
    fetchMock
      .mockResolvedValueOnce(response({ requests: [record], nextCursor: null }))
      .mockResolvedValueOnce(response({ requests: [], nextCursor: null }));
    mount(<RequestListPage inbox title="Approval Inbox" />, "/approvals");
    expect(screen.getByRole("status")).toBeVisible();
    await screen.findByRole("link", { name: record.reference });
    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("No pending approvals")).toBeVisible();
    expect(fetchMock.mock.calls[0][0]).toContain("/approvals/inbox");
  });
  it("shows inbox errors and retry", async () => {
    fetchMock.mockRejectedValueOnce(new Error("Offline"));
    mount(<RequestListPage inbox title="Approval Inbox" />, "/approvals");
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();
  });
  it.each(["APPROVE", "REJECT"] as const)(
    "confirms %s with If-Match and refreshes history",
    async (decision) => {
      auth.user = { ...auth.user, id: "approver-one", roles: ["APPROVER"] };
      fetchMock.mockResolvedValueOnce(response(history()));
      mount(<RequestDetailsPage />, "/requests/request-one");
      const u = userEvent.setup();
      await u.click(
        await screen.findByRole("button", {
          name: decision === "APPROVE" ? "Approve" : "Reject",
        }),
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
      if (decision === "REJECT") {
        await u.click(
          screen.getByRole("button", { name: "Confirm rejection" }),
        );
        expect(screen.getAllByRole("alert")[0]).toHaveTextContent(
          "meaningful rejection reason",
        );
        await u.type(
          screen.getByLabelText("Rejection reason"),
          "Missing evidence",
        );
      }
      fetchMock
        .mockResolvedValueOnce(response({ request: record, decision: {} }))
        .mockResolvedValueOnce(
          response(
            history({
              ...record,
              status: decision === "REJECT" ? "REJECTED" : "PENDING",
              activeStage: decision === "REJECT" ? null : 2,
              version: 5,
            }),
          ),
        );
      await u.click(
        screen.getByRole("button", {
          name:
            decision === "APPROVE" ? "Confirm approval" : "Confirm rejection",
        }),
      );
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
      expect(fetchMock.mock.calls[1][1].headers["If-Match"]).toBe('"4"');
      expect(JSON.parse(fetchMock.mock.calls[1][1].body).decision).toBe(
        decision,
      );
      expect(fetchMock.mock.calls[2][0]).toContain("/history");
      expect(await screen.findByRole("status")).toHaveTextContent(
        decision === "REJECT" ? "rejected" : "Approval recorded",
      );
    },
  );
  it.each([403, 409])(
    "handles decision error %s without claiming success",
    async (status) => {
      auth.user = { ...auth.user, id: "approver-one", roles: ["APPROVER"] };
      fetchMock
        .mockResolvedValueOnce(response(history()))
        .mockResolvedValueOnce(
          response({ error: { message: "Denied" } }, status),
        );
      mount(<RequestDetailsPage />, "/requests/request-one");
      await userEvent.click(
        await screen.findByRole("button", { name: "Approve" }),
      );
      await userEvent.click(
        screen.getByRole("button", { name: "Confirm approval" }),
      );
      expect(await screen.findByRole("alert")).toHaveTextContent(
        status === 409 ? "changed" : "permission",
      );
      expect(screen.queryByText(/Approval recorded/)).not.toBeInTheDocument();
    },
  );
  it("does not reveal unauthorized history", async () => {
    fetchMock.mockResolvedValueOnce(
      response({ error: { message: "Request not found" } }, 404),
    );
    mount(<RequestDetailsPage />, "/requests/request-one");
    expect(
      await screen.findByRole("heading", { name: "Request unavailable" }),
    ).toBeVisible();
    expect(screen.queryByText(record.reference)).not.toBeInTheDocument();
  });
  it("denies requester-only routes to approvers", () => {
    auth.user = { ...auth.user, id: "approver-one", roles: ["APPROVER"] };
    render(
      <MemoryRouter initialEntries={["/new"]}>
        <Routes>
          <Route element={<ProtectedRoute roles={["REQUESTER"]} />}>
            <Route path="/new" element={<NewRequestPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("heading", { name: "Access restricted" }),
    ).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
