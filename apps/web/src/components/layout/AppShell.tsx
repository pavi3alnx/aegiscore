import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  ShieldCheck,
  LayoutDashboard,
  Files,
  PlusCircle,
  Inbox,
  History,
  ScrollText,
  Users,
  Settings,
  UserRound,
  PanelLeftClose,
  Menu,
  LogOut,
  X,
} from "lucide-react";
import { useAuth } from "../../features/auth/AuthProvider";
import { routes } from "../../routes/navigation";
import { ErrorState } from "../ui";
const icons = {
  dashboard: LayoutDashboard,
  requests: Files,
  new: PlusCircle,
  inbox: Inbox,
  history: History,
  audit: ScrollText,
  users: Users,
  settings: Settings,
  profile: UserRound,
};
export function AppShell() {
  const { user, logout } = useAuth();
  const [desktop, setDesktop] = useState(
    () => window.matchMedia("(min-width: 1024px)").matches,
  );
  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const update = () => setDesktop(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const location = useLocation();
  const title =
    routes.find((r) => r.path === location.pathname)?.label || "Workspace";
  useEffect(() => {
    setOpen(false);
    document.title = `${title} | AegisCore`;
  }, [location.pathname, title]);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  if (!user) return null;
  const visible = routes.filter(
    (r) =>
      r.icon === "profile" || r.roles.some((role) => user.roles.includes(role)),
  );
  async function leave() {
    setBusy(true);
    setError("");
    try {
      await logout();
    } catch {
      setError("Sign out could not be confirmed. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="min-h-screen">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:bg-white focus:p-3"
      >
        Skip to main content
      </a>
      {open && (
        <button
          aria-label="Close navigation overlay"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-30 bg-sidebar/50 lg:hidden"
        />
      )}
      <aside
        id="navigation"
        aria-label="Application sidebar"
        className={`${open ? "flex" : "hidden"} fixed inset-y-0 left-0 z-40 w-64 flex-col bg-sidebar text-white ${collapsed ? "lg:hidden" : "lg:flex"}`}
      >
        <div className="flex h-24 shrink-0 items-center gap-3 border-b border-white/10 px-6">
          <div className="rounded-lg bg-white/5 p-2 text-primary">
            <ShieldCheck size={25} aria-hidden="true" />
          </div>
          <div>
            <p className="text-lg font-bold tracking-tight">AegisCore</p>
            <p className="mt-1 text-[11px] text-slate-300">
              Approval &amp; Audit Management
            </p>
          </div>
          <button
            className="ml-auto lg:hidden"
            onClick={() => setOpen(false)}
            aria-label="Close navigation"
          >
            <X size={19} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6">
          <p className="mb-3 px-3 text-[10px] font-semibold uppercase tracking-[.18em] text-slate-400">
            Workspace
          </p>
          <nav aria-label="Primary navigation" className="space-y-1">
            {visible.map((item) => {
              const Icon = icons[item.icon];
              return (
                <NavLink
                  end
                  to={item.path}
                  key={item.path}
                  className="sidebar-link"
                >
                  <Icon size={19} aria-hidden="true" />
                  {item.label}
                </NavLink>
              );
            })}
          </nav>
        </div>
        <div className="border-t border-white/10 p-5">
          <div className="flex items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-sm font-semibold">
              {user.displayName.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">
                {user.displayName}
              </p>
              <p className="mt-1 text-[10px] text-slate-300">
                {user.roles.join(" / ") || "No assigned roles"}
              </p>
            </div>
          </div>
        </div>
      </aside>
      <div className={collapsed ? "" : "lg:pl-64"}>
        <header className="sticky top-0 z-20 flex min-h-20 items-center justify-between gap-3 border-b border-line bg-white px-4 sm:px-8">
          <div className="flex items-center gap-3">
            <button
              aria-label="Toggle navigation"
              aria-controls="navigation"
              aria-expanded={desktop ? !collapsed : open}
              onClick={() => {
                if (window.matchMedia("(min-width: 1024px)").matches)
                  setCollapsed(!collapsed);
                else setOpen(!open);
              }}
              className="rounded-lg p-2 text-muted hover:bg-slate-100"
            >
              <span className="hidden lg:block">
                <PanelLeftClose size={20} />
              </span>
              <span className="lg:hidden">
                <Menu size={20} />
              </span>
            </button>
            <span className="text-sm font-medium text-muted">
              Workspace <span className="mx-2 text-slate-300">/</span>
              <span className="text-ink">{title}</span>
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm font-medium sm:inline">
              {user.displayName}
            </span>
            <button
              onClick={() => void leave()}
              disabled={busy}
              className="btn px-3 py-2"
              aria-label="Sign out"
            >
              <LogOut size={16} aria-hidden="true" />
              <span className="hidden sm:inline">
                {busy ? "Signing out..." : "Sign out"}
              </span>
            </button>
          </div>
        </header>
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto max-w-[1440px] space-y-7 px-4 py-7 sm:px-8 lg:py-9"
        >
          {error && <ErrorState message={error} />}
          <Outlet />
        </main>
        <footer className="mx-4 flex flex-wrap justify-between gap-2 border-t border-line py-5 text-[11px] text-muted sm:mx-8">
          <span>AegisCore | Internal workspace</span>
          <span>Secure Decisions. Accountable Actions.</span>
        </footer>
      </div>
    </div>
  );
}
