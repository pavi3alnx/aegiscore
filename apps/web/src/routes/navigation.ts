import type { Role, User } from "../types/auth";
export const routes: {
  path: string;
  label: string;
  roles: Role[];
  icon:
    | "dashboard"
    | "requests"
    | "new"
    | "inbox"
    | "history"
    | "audit"
    | "users"
    | "settings"
    | "profile";
}[] = [
  {
    path: "/dashboard/admin",
    label: "Admin Dashboard",
    roles: ["ADMIN"],
    icon: "dashboard",
  },
  {
    path: "/dashboard/approver",
    label: "Approver Dashboard",
    roles: ["APPROVER"],
    icon: "dashboard",
  },
  {
    path: "/dashboard/requester",
    label: "Requester Dashboard",
    roles: ["REQUESTER"],
    icon: "dashboard",
  },
  {
    path: "/requests",
    label: "My Requests",
    roles: ["REQUESTER"],
    icon: "requests",
  },
  {
    path: "/requests/new",
    label: "New Request",
    roles: ["REQUESTER"],
    icon: "new",
  },
  {
    path: "/approvals",
    label: "Approval Inbox",
    roles: ["APPROVER"],
    icon: "inbox",
  },
  {
    path: "/approval-history",
    label: "My Approval History",
    roles: ["APPROVER"],
    icon: "history",
  },
  {
    path: "/admin/requests",
    label: "Requests",
    roles: ["ADMIN"],
    icon: "requests",
  },
  {
    path: "/admin/audit",
    label: "Audit Logs",
    roles: ["ADMIN"],
    icon: "audit",
  },
  {
    path: "/admin/users",
    label: "User Management",
    roles: ["ADMIN"],
    icon: "users",
  },
  {
    path: "/admin/settings",
    label: "Settings",
    roles: ["ADMIN"],
    icon: "settings",
  },
  {
    path: "/profile",
    label: "Profile",
    roles: ["REQUESTER", "APPROVER", "ADMIN"],
    icon: "profile",
  },
];
export function homeFor(user: User) {
  return user.roles.includes("ADMIN")
    ? "/dashboard/admin"
    : user.roles.includes("APPROVER")
      ? "/dashboard/approver"
      : user.roles.includes("REQUESTER")
        ? "/dashboard/requester"
        : "/profile";
}
