import { beforeEach, describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter } from "react-router-dom";
import { AuthProvider } from "./features/auth/AuthProvider";
import { App } from "./App";
import {
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  KpiCard,
  LoadingState,
  StatusBadge,
} from "./components/ui";
import type { Role } from "./types/auth";
const fetchMock = vi.fn();
const user = (roles: Role[]) => ({
  id: "11111111-1111-4111-8111-111111111111",
  displayName: "Test Account",
  email: "test@example.com",
  roles,
});
function mount(path = "/login", probe = false) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        {probe && <Link to="/admin/users">Test restricted route</Link>}
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}
function response(body: unknown, status = 200) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
function successful(roles: Role[]) {
  fetchMock
    .mockResolvedValueOnce(
      response({
        accessToken: "test-token",
        tokenType: "Bearer",
        expiresIn: 900,
        user: user(roles),
      }),
    )
    .mockResolvedValueOnce(response({ user: user(roles) }));
  if (!roles.includes("ADMIN"))
    fetchMock.mockResolvedValueOnce(
      response({ requests: [], nextCursor: null }),
    );
  else
    fetchMock.mockResolvedValueOnce(
      response({
        totalRequests: 0,
        pendingRequests: 0,
        approvedRequests: 0,
        rejectedRequests: 0,
        activeUsers: 1,
        byStatus: { PENDING: 0, APPROVED: 0, REJECTED: 0 },
      }),
    );
}
async function login() {
  const u = userEvent.setup();
  await u.type(screen.getByLabelText("Work email"), "test@example.com");
  await u.type(screen.getByLabelText("Password"), "test-fixture-password");
  await u.click(screen.getByRole("button", { name: "Sign in to AegisCore" }));
  return u;
}
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  window.sessionStorage.clear();
  window.matchMedia = vi.fn().mockReturnValue({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});
describe("authentication and authorization", () => {
  it("validates missing input and toggles password", async () => {
    mount();
    const u = userEvent.setup();
    await u.click(screen.getByRole("button", { name: "Sign in to AegisCore" }));
    expect(screen.getByText("Enter a valid work email.")).toBeVisible();
    expect(screen.getByText("Enter your password.")).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
    await u.click(screen.getByRole("button", { name: "Show password" }));
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
  });
  it("shows login failure without navigating", async () => {
    fetchMock.mockResolvedValueOnce(
      response(
        {
          error: {
            code: "INVALID_CREDENTIALS",
            message: "Invalid email or password",
          },
        },
        401,
      ),
    );
    mount();
    await login();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invalid email or password",
    );
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  });
  it("redirects anonymous protected access to login", () => {
    mount("/admin/users");
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  });
  it.each([
    [["REQUESTER"], "My Requests", "Audit Logs"],
    [["APPROVER"], "Approval Inbox", "User Management"],
    [["ADMIN"], "Admin Dashboard", "Approval Inbox"],
  ] as [Role[], string, string][])(
    "redirects roles %j and filters navigation",
    async (roles, title, hidden) => {
      successful(roles);
      mount();
      await login();
      expect(await screen.findByRole("heading", { name: title })).toBeVisible();
      expect(
        screen.queryByRole("link", { name: hidden }),
      ).not.toBeInTheDocument();
      expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe(
        "Bearer test-token",
      );
      expect(localStorage.length).toBe(0);
      expect(sessionStorage.length).toBe(1);
      expect(
        JSON.parse(sessionStorage.getItem("aegiscore.auth.session")!),
      ).toMatchObject({
        accessToken: "test-token",
        expiresAt: expect.any(Number),
      });
    },
  );
  it("shows all granted role navigation for multi-role users", async () => {
    successful(["REQUESTER", "APPROVER", "ADMIN"]);
    mount();
    await login();
    expect(
      await screen.findByRole("heading", { name: "Admin Dashboard" }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "New Request" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Approval Inbox" })).toBeVisible();
  });
  it("shows requester and approver workspaces to users with both roles", async () => {
    successful(["REQUESTER", "APPROVER"]);
    fetchMock.mockResolvedValueOnce(
      response({ requests: [], nextCursor: null }),
    );
    mount();
    const u = await login();
    expect(
      await screen.findByRole("heading", { name: "My Requests" }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Approval Inbox" })).toBeVisible();
    await u.click(screen.getByRole("link", { name: "Approval Inbox" }));
    expect(
      await screen.findByRole("heading", { name: "Approval Inbox" }),
    ).toBeVisible();
  });
  it("restores an authenticated session and current roles after a page refresh", async () => {
    successful(["ADMIN"]);
    const firstPage = mount();
    await login();
    await screen.findByRole("heading", { name: "Admin Dashboard" });
    expect(sessionStorage.getItem("aegiscore.auth.session")).not.toBeNull();

    firstPage.unmount();
    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce(response({ user: user(["REQUESTER", "ADMIN"]) }))
      .mockResolvedValueOnce(
        response({
          totalRequests: 0,
          pendingRequests: 0,
          approvedRequests: 0,
          rejectedRequests: 0,
          activeUsers: 1,
          byStatus: { PENDING: 0, APPROVED: 0, REJECTED: 0 },
        }),
      );
    mount("/");

    expect(
      await screen.findByRole("heading", { name: "Admin Dashboard" }),
    ).toBeVisible();
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe(
      "Bearer test-token",
    );
    expect(screen.getByRole("link", { name: "New Request" })).toBeVisible();
  });
  it("clears an expired stored session without sending it to the API", async () => {
    sessionStorage.setItem(
      "aegiscore.auth.session",
      JSON.stringify({
        accessToken: "expired-token",
        expiresAt: Date.now() - 1,
      }),
    );
    mount("/");

    expect(
      await screen.findByRole("heading", { name: "Welcome back" }),
    ).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("aegiscore.auth.session")).toBeNull();
  });
  it("opens the status-filtered admin request listing from a dashboard summary", async () => {
    successful(["ADMIN"]);
    fetchMock.mockResolvedValueOnce(
      response({ requests: [], nextCursor: null }),
    );
    mount();
    const u = await login();
    await screen.findByRole("heading", { name: "Admin Dashboard" });
    await u.click(await screen.findByRole("link", { name: /Pending/ }));
    expect(
      await screen.findByRole("heading", { name: "Requests" }),
    ).toBeVisible();
    const listCall = fetchMock.mock.calls.find((call) =>
      String(call[0]).includes("/admin/requests?"),
    );
    expect(String(listCall?.[0])).toContain("status=PENDING");
  });
  it("loads admin users and saves multiple role changes", async () => {
    successful(["ADMIN"]);
    const account = {
      id: "22222222-2222-4222-8222-222222222222",
      email: "staff@example.com",
      displayName: "Staff Member",
      isActive: true,
      roles: ["REQUESTER"],
    };
    fetchMock
      .mockResolvedValueOnce(response({ users: [account], nextCursor: null }))
      .mockResolvedValueOnce(
        response({ userId: account.id, roles: ["REQUESTER", "APPROVER"] }),
      );
    mount();
    const u = await login();
    await screen.findByRole("heading", { name: "Admin Dashboard" });
    await u.click(screen.getByRole("link", { name: "User Management" }));
    expect(await screen.findByText("Staff Member")).toBeVisible();
    await u.click(
      screen.getByRole("checkbox", { name: "APPROVER role for Staff Member" }),
    );
    await u.click(screen.getByRole("button", { name: "Save roles" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Roles updated successfully",
    );
    const saved = screen.getByRole("button", { name: "Saved" });
    expect(saved).toBeDisabled();
    expect(saved).toHaveAttribute("aria-busy", "false");
    const update = fetchMock.mock.calls.find((call) =>
      call[0].endsWith(`/users/${account.id}/roles`),
    );
    expect(update?.[1].method).toBe("PUT");
    expect(JSON.parse(update?.[1].body)).toEqual({
      roles: ["REQUESTER", "APPROVER"],
    });
  });
  it("clears role-save loading and allows retry after an API failure", async () => {
    successful(["ADMIN"]);
    const account = {
      id: "33333333-3333-4333-8333-333333333333",
      email: "staff@example.com",
      displayName: "Staff Member",
      isActive: true,
      roles: ["REQUESTER"],
    };
    fetchMock
      .mockResolvedValueOnce(response({ users: [account], nextCursor: null }))
      .mockResolvedValueOnce(
        response({ error: { message: "Role update failed" } }, 409),
      );
    mount();
    const u = await login();
    await screen.findByRole("heading", { name: "Admin Dashboard" });
    await u.click(screen.getByRole("link", { name: "User Management" }));
    await screen.findByText("Staff Member");
    await u.click(
      screen.getByRole("checkbox", { name: "APPROVER role for Staff Member" }),
    );
    await u.click(screen.getByRole("button", { name: "Save roles" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Role update failed",
    );
    const retry = screen.getByRole("button", { name: "Save roles" });
    expect(retry).toBeEnabled();
    expect(retry).toHaveAttribute("aria-busy", "false");
  });
  it("applies audit filters through the admin API", async () => {
    successful(["ADMIN"]);
    fetchMock
      .mockResolvedValueOnce(response({ events: [], nextCursor: null }))
      .mockResolvedValueOnce(response({ events: [], nextCursor: null }));
    mount();
    const u = await login();
    await screen.findByRole("heading", { name: "Admin Dashboard" });
    await u.click(screen.getByRole("link", { name: "Audit Logs" }));
    await screen.findByText("No matching audit events");
    await u.type(screen.getByLabelText("Category"), "TRAVEL");
    await u.selectOptions(screen.getByLabelText("Approval stage"), "1");
    await u.selectOptions(
      screen.getByLabelText("Request state at event"),
      "PENDING",
    );
    await u.type(screen.getByLabelText("Exact event date"), "2026-12-22");
    await u.click(screen.getByRole("button", { name: "Apply filters" }));
    await screen.findByText("No matching audit events");
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          (call) =>
            String(call[0]).includes("/api/v1/audit?") &&
            String(call[0]).includes("category=TRAVEL"),
        ),
      ).toBe(true),
    );
    const auditCall = fetchMock.mock.calls.find(
      (call) =>
        String(call[0]).includes("/audit?") &&
        String(call[0]).includes("category=TRAVEL"),
    );
    expect(auditCall).toBeDefined();
    expect(String(auditCall?.[0])).toContain("stage=1");
    expect(String(auditCall?.[0])).toContain("state=PENDING");
    expect(String(auditCall?.[0])).toContain("date=2026-12-22");
  });
  it("forbids a direct route with the wrong role", async () => {
    successful(["REQUESTER"]);
    mount("/login", true);
    const u = await login();
    await screen.findByRole("heading", { name: "My Requests" });
    await u.click(screen.getByRole("link", { name: "Test restricted route" }));
    expect(
      await screen.findByRole("heading", { name: "Access restricted" }),
    ).toBeVisible();
  });

  it("logs out using the backend before clearing memory", async () => {
    successful(["REQUESTER"]);
    fetchMock.mockResolvedValueOnce(response(null, 204));
    mount();
    const u = await login();
    await screen.findByRole("heading", { name: "My Requests" });
    await u.click(screen.getByRole("button", { name: "Sign out" }));
    expect(
      await screen.findByRole("heading", { name: "Welcome back" }),
    ).toBeVisible();
    expect(fetchMock.mock.calls[3][0]).toBe("/api/v1/auth/logout");
    expect(fetchMock.mock.calls[3][1].headers.Authorization).toBe(
      "Bearer test-token",
    );
    expect(sessionStorage.getItem("aegiscore.auth.session")).toBeNull();
  });
  it("retains a session and displays retry feedback when logout fails", async () => {
    successful(["REQUESTER"]);
    fetchMock.mockResolvedValueOnce(response({}, 500));
    mount();
    const u = await login();
    await screen.findByRole("heading", { name: "My Requests" });
    await u.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Sign out could not be confirmed",
    );
  });
  it("handles revoked/expired responses during profile verification", async () => {
    fetchMock
      .mockResolvedValueOnce(
        response({
          accessToken: "test-token",
          expiresIn: 900,
          user: user(["REQUESTER"]),
        }),
      )
      .mockResolvedValueOnce(
        response(
          { error: { message: "A valid bearer token is required" } },
          401,
        ),
      );
    mount();
    await login();
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    expect(sessionStorage.getItem("aegiscore.auth.session")).toBeNull();
  });
});
describe("reusable UI", () => {
  it("renders cards badges table and request states", () => {
    render(
      <>
        <Card>
          <KpiCard
            label="Metric"
            value={"\u2014"}
            description="Not connected"
            icon={null}
          />
        </Card>
        <StatusBadge status="APPROVED" />
        <StatusBadge status="PENDING" />
        <StatusBadge status="REJECTED" />
        <DataTable
          caption="Test table"
          columns={[
            { key: "name", label: "Name", render: (r: { id: string }) => r.id },
          ]}
          rows={[{ id: "record" }]}
          rowKey={(r) => r.id}
        />
        <EmptyState title="Empty" description="No records" />
        <LoadingState />
        <ErrorState message="Test error" />
      </>,
    );
    expect(screen.getByText("Approved")).toBeVisible();
    expect(screen.getByRole("table", { name: "Test table" })).toBeVisible();
    expect(screen.getByText("record")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    expect(screen.getByRole("alert")).toHaveTextContent("Test error");
  });
});
