import { Landmark, LogOut, Users } from "lucide-react";
import { Suspense } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { BottomNav, Button, Spinner } from "../components/ui";
import { ThemeToggle } from "./ThemeToggle";

/**
 * The platform Owner's frame: a top bar and the page. It makes no school calls (no school profile,
 * search or notifications), because the Owner is not inside any school.
 */
export function OwnerShell() {
  const { user, signOut } = useAuth();
  return (
    <div className="flex min-h-dvh flex-col bg-app">
      <header className="bar flex h-14 shrink-0 items-center justify-between gap-3 px-4 text-ink">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="text-base font-bold tracking-wide text-brand-dark">
            Aksoftech ERP
          </span>
          <span className="text-xs font-medium uppercase tracking-wide text-ink-muted">
            Owner
          </span>
        </div>
        <nav
          aria-label="Owner menu"
          className="hidden items-center gap-1 md:flex"
        >
          {[
            ["/owner/schools", "Schools"],
            ["/owner/owners", "Owners"],
          ].map(([to, label]) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `rounded-md px-3 py-1.5 text-sm font-medium ${isActive ? "bg-brand-soft font-semibold text-brand-ink" : "text-ink-muted hover:text-ink"}`
              }
            >
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <span
            data-testid="owner-name"
            className="hidden max-w-48 truncate text-sm sm:block"
          >
            {user?.name}
          </span>
          <ThemeToggle />
          <Button variant="secondary" onClick={() => void signOut()}>
            <LogOut size={16} aria-hidden="true" />
            Logout
          </Button>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 p-4 pb-24 md:p-6">
        <Suspense fallback={<Spinner />}>
          <Outlet />
        </Suspense>
      </main>
      <BottomNav
        label="Owner pages"
        items={[
          {
            to: "/owner/schools",
            label: "Schools",
            icon: <Landmark size={20} strokeWidth={1.8} aria-hidden="true" />,
          },
          {
            to: "/owner/owners",
            label: "Owners",
            icon: <Users size={20} strokeWidth={1.8} aria-hidden="true" />,
          },
        ]}
      />
    </div>
  );
}
