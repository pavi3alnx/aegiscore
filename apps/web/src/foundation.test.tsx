import { beforeEach, describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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
    [["REQUESTER"], "Requester Dashboard", "Approval Inbox"],
    [["APPROVER"], "Approver Dashboard", "User Management"],
    [["ADMIN"], "Admin Dashboard", "New Request"],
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
      expect(sessionStorage.length).toBe(0);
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
  it("forbids a direct route with the wrong role", async () => {
    successful(["REQUESTER"]);
    mount("/login", true);
    const u = await login();
    await screen.findByRole("heading", { name: "Requester Dashboard" });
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
    await screen.findByRole("heading", { name: "Requester Dashboard" });
    await u.click(screen.getByRole("button", { name: "Sign out" }));
    expect(
      await screen.findByRole("heading", { name: "Welcome back" }),
    ).toBeVisible();
    expect(fetchMock.mock.calls[3][0]).toBe("/api/v1/auth/logout");
    expect(fetchMock.mock.calls[3][1].headers.Authorization).toBe(
      "Bearer test-token",
    );
  });
  it("retains a session and displays retry feedback when logout fails", async () => {
    successful(["REQUESTER"]);
    fetchMock.mockResolvedValueOnce(response({}, 500));
    mount();
    const u = await login();
    await screen.findByRole("heading", { name: "Requester Dashboard" });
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
