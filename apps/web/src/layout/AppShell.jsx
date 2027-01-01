import { Suspense, useEffect, useMemo, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { bottomNavKeys, navLayoutForRole } from "@erp/shared";
import { useAuth } from "../auth/AuthContext";
import {
  BottomNav,
  HoverTip,
  NavGroup,
  NavItem,
  Spinner,
} from "../components/ui";
import { NavIcon } from "./NavIcon";
import { Breadcrumbs } from "./Breadcrumbs";
import { Clock } from "./Clock";
import { ThemeToggle } from "./ThemeToggle";
import { NotificationBell } from "./NotificationBell";
import { Footer } from "./Footer";
import { HomeButton } from "./HomeButton";
import { MenuSearch } from "./MenuSearch";
import { ProfileMenu } from "./ProfileMenu";
import { useSchool } from "../lib/school";
import { useSchoolSync } from "../lib/useSchoolSync";

const GROUPS_KEY = "erp.navOpen";
const COLLAPSED_KEY = "erp.navCollapsed";

/** Every category closed except `key` (or all closed when key is null). */
const onlyOpen = (layout, key) =>
  Object.fromEntries(
    layout.filter((e) => e.type === "group").map((e) => [e.key, e.key === key]),
  );

// localStorage can throw (private window, blocked data), so these choices are conveniences only.
const read = (key, fallback) => {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* the choice just is not remembered */
  }
};

function Hamburger({ className = "", ...props }) {
  return (
    <button
      type="button"
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-ink transition-colors hover:bg-ink/5 ${className}`}
      {...props}
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M4 7h16M4 12h16M4 17h10"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}

/**
 * App shell. A fixed light sidebar (never hides on desktop; can shrink to icons) and a separate white top bar with
 * its own shadow; the page sits below the bar. Sidebar = the school logo, then the menu: standalone links and collapsible
 * categories, the signed-in person and Sign out at the bottom. Top bar = phone menu button, greeting,
 * school name in the middle, Home, the Approvals bell (Admin) and the live IST clock. On phones the sidebar is a drawer.
 */
export function AppShell() {
  const { role, signOut } = useAuth();
  useSchoolSync();
  const school = useSchool();
  const [drawer, setDrawer] = useState(false);
  const [openGroups, setOpenGroups] = useState(() => read(GROUPS_KEY, {}));
  const [collapsed, setCollapsed] = useState(() =>
    (() => {
      const saved = read(COLLAPSED_KEY, null);
      if (saved !== null) return saved === true;
      // nothing chosen yet: open on wide screens, icons only on narrower ones
      return typeof window.matchMedia === "function"
        ? !window.matchMedia("(min-width: 1024px)").matches
        : false;
    })(),
  );
  const { pathname } = useLocation();
  const layout = useMemo(() => (role ? navLayoutForRole(role) : []), [role]);
  // Icon-only sidebar: one single column with every page's icon, no category breaks.
  const flatLayout = useMemo(
    () =>
      layout.flatMap((e, i) => [
        // a thin line between one group and the next
        ...(i > 0 ? [{ type: "sep", key: `sep-${i}` }] : []),
        ...(e.type === "link"
          ? [e]
          : e.items.map((item) => ({ type: "link", item }))),
      ]),
    [layout],
  );

  // The phone's bottom bar: the pages this role uses most (from the shared list), then "More".
  const bottomItems = useMemo(() => {
    const pages = flatLayout
      .filter((e) => e.type === "link" && !e.item.soon)
      .map((e) => e.item);
    return bottomNavKeys(
      role,
      pages.map((i) => i.key),
    ).map((key) => {
      const i = pages.find((p) => p.key === key);
      return { to: i.path, label: i.label, icon: <NavIcon name={i.key} /> };
    });
  }, [flatLayout, role]);

  // Arriving on a page opens its category (a category the person closed earlier opens again).
  const activeKey = layout.find(
    (e) =>
      e.type === "group" &&
      e.items.some((i) => i.path !== "/" && pathname.startsWith(i.path)),
  )?.key;
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setDrawer(false); // any page change (menu link, tile, search, back button) closes the phone menu
    if (activeKey) setOpenGroups(onlyOpen(layout, activeKey)); // one category open at a time
  }
  // Escape closes the phone menu; growing the window to desktop width also closes it, so it can
  // never be left open behind the page.
  useEffect(() => {
    if (!drawer) return undefined;
    const onKey = (e) => e.key === "Escape" && setDrawer(false);
    const mq = window.matchMedia?.("(min-width: 768px)");
    const onWide = (e) => e.matches && setDrawer(false);
    window.addEventListener("keydown", onKey);
    mq?.addEventListener?.("change", onWide);
    return () => {
      window.removeEventListener("keydown", onKey);
      mq?.removeEventListener?.("change", onWide);
    };
  }, [drawer]);
  const isOpen = (key) => openGroups[key] ?? key === activeKey;

  if (!role) return null;
  const rail = collapsed;

  // Accordion: opening a category closes all the others.
  const toggleGroup = (key) => {
    const next = onlyOpen(layout, isOpen(key) ? null : key);
    setOpenGroups(next);
    write(GROUPS_KEY, next);
  };

  const toggleCollapsed = () =>
    setCollapsed((c) => {
      write(COLLAPSED_KEY, !c);
      return !c;
    });

  /** `rail` = the icon-only sidebar (desktop only). The phone drawer is always full width. */
  const renderMenu = (rail) => (
    <>
      <div
        className={`flex shrink-0 items-center ${rail ? "flex-col gap-2" : "gap-2"}`}
      >
        <Link
          to="/"
          aria-label={`${school.shortName} School home`}
          onClick={() => setDrawer(false)}
          className="flex min-w-0 flex-1 items-center"
        >
          <img
            src={school.logoSrc}
            alt={`${school.shortName} School logo`}
            className="h-10 w-10 shrink-0 rounded-full bg-surface object-contain ring-1 ring-line"
          />
          {!rail && (
            <span
              data-testid="sidebar-tag"
              className="ml-3 text-lg font-bold tracking-[0.18em] text-brand-dark"
            >
              {school.shortName}
            </span>
          )}
        </Link>
        {!drawer && (
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={rail ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!rail}
            title={rail ? "Expand sidebar" : "Collapse sidebar"}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-dark transition-colors hover:bg-brand-soft"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <path
                d={rail ? "m9 6 6 6-6 6" : "m15 6-6 6 6 6"}
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        )}
      </div>
      <nav
        aria-label="Main"
        className="relative flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {(rail ? flatLayout : layout).map((e) =>
          e.type === "sep" ? (
            <div
              key={e.key}
              role="separator"
              className="mx-auto my-1 h-px w-8 shrink-0 bg-line"
            />
          ) : e.type === "link" ? (
            <NavItem
              key={e.item.key}
              to={e.item.path}
              label={e.item.label}
              icon={e.item.key}
              soon={e.item.soon}
              collapsed={rail}
              onNavigate={() => setDrawer(false)}
            />
          ) : (
            <NavGroup
              key={e.key}
              id={e.key}
              label={e.label}
              items={e.items}
              open={isOpen(e.key)}
              collapsed={rail}
              onToggle={() => toggleGroup(e.key)}
              onNavigate={() => setDrawer(false)}
            />
          ),
        )}
      </nav>
    </>
  );
  const renderAccount = (rail) => (
    <div className="shrink-0 border-t border-line pt-3">
      <HoverTip label="Sign out" disabled={!rail}>
        <button
          type="button"
          onClick={() => void signOut()}
          aria-label="Sign out"
          className={`flex min-h-10 w-full items-center rounded-md text-sm font-medium text-ink transition-colors duration-150 hover:bg-danger-soft hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger focus-visible:ring-offset-2 ${
            rail ? "justify-center px-0" : "gap-3 px-3"
          }`}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h10"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {!rail && <span>Sign out</span>}
        </button>
      </HoverTip>
    </div>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-app">
      {/* Top bar: the full width of the page. The sidebar and the page sit below it. */}
      <header className="bar relative z-30 grid h-14 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 px-3 text-ink md:grid-cols-[minmax(0,1fr)_auto] md:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Hamburger
            className="md:hidden"
            aria-label="Open menu"
            aria-expanded={drawer}
            aria-controls="mobile-menu"
            onClick={() => setDrawer(true)}
          />
          <MenuSearch layout={layout} />
        </div>
        <h1
          data-testid="school-name"
          className="text-center text-base font-bold tracking-[0.18em] text-brand-dark md:hidden"
        >
          {school.shortName}
        </h1>
        <div className="flex min-w-0 items-center justify-end gap-2">
          <div className="hidden lg:block">
            <Clock />
          </div>
          <div className="hidden md:block">
            <ThemeToggle />
          </div>
          <div className="hidden md:block">
            <HomeButton className="h-10 w-10" />
          </div>
          <NotificationBell compact />
          <ProfileMenu layout={layout} />
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        {/* Sidebar: always on screen (md+), its own scroll inside. Icons + names, or icons only. */}
        <div
          className={`hidden shrink-0 transition-[width] duration-200 md:block ${
            rail ? "w-[72px]" : "w-[264px]"
          }`}
        >
          <aside
            aria-label="Sidebar"
            data-testid="sidebar"
            data-collapsed={rail}
            className="flex h-full flex-col gap-3 border-r border-line bg-sidebar px-3 pb-3 pt-4"
          >
            {renderMenu(rail)}
            {renderAccount(rail)}
          </aside>
        </div>

        {drawer && (
          <div className="fixed inset-0 z-40">
            <button
              type="button"
              aria-label="Close menu"
              className="absolute inset-0 bg-black/40"
              onClick={() => setDrawer(false)}
            />
            <div
              id="mobile-menu"
              className="relative flex h-full w-72 max-w-[85%] flex-col gap-3 bg-sidebar px-3 pb-4 pt-4"
            >
              {renderMenu(false)}
              {renderAccount(false)}
            </div>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="flex min-h-full flex-col">
              <main className="min-w-0 flex-1 p-4 md:p-6">
                <Breadcrumbs />
                <Suspense
                  fallback={
                    <div className="flex min-h-[16rem] items-center justify-center p-6">
                      <Spinner label="Just a moment" />
                    </div>
                  }
                >
                  <Outlet />
                </Suspense>
              </main>
              <Footer />
            </div>
          </div>
        </div>
      </div>
      <BottomNav items={bottomItems} onMore={() => setDrawer(true)} />
    </div>
  );
}
