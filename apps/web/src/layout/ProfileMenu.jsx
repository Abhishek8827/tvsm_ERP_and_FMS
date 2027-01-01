import { useEffect, useRef, useState } from "react";
import { Download, LogOut, UserPen } from "lucide-react";
import { Link } from "react-router-dom";
import { HoverTip } from "../components/ui";
import { useSchool } from "../lib/school";
import { NavIcon } from "./NavIcon";
import { useAuth } from "../auth/AuthContext";
import { useInstall } from "../pwa/pwa";
import { EditProfileDialog } from "./EditProfileDialog";

const ROLE_LABEL = {
  admin: "Admin",
  principal: "Principal",
  cashier: "Cashier",
  accountant: "Accountant",
  teacher: "Teacher",
};

/** Round photo, or the first letter of the name when there is no photo. */
export function Avatar({ user, className = "h-10 w-10 text-base" }) {
  return user.photo ? (
    <img
      src={user.photo}
      alt="Your photo"
      className={`${className} rounded-full object-cover ring-1 ring-line`}
    />
  ) : (
    <span
      aria-hidden="true"
      className={`${className} flex items-center justify-center rounded-full bg-brand-soft font-semibold text-brand-dark ring-1 ring-brand/20`}
    >
      {(user.name ?? "").trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

/**
 * Header profile button (the DP). Clicking it opens a small panel: who you are, Edit profile, a few
 * daily-use icons and Logout at the very end. It is closed otherwise.
 */
export function ProfileMenu({ layout = [] }) {
  const { user, role, signOut } = useAuth();
  const school = useSchool();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const box = useRef(null);
  const { canInstall, install } = useInstall();

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) =>
      box.current && !box.current.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!user) return null;
  const pages = layout
    .flatMap((e) => (e.type === "link" ? [e.item] : e.items))
    .filter((i) => !i.soon && i.path !== "/");
  const settings = pages.find((i) => i.key === "system-settings");
  // a few daily-use pages: the first two of the menu, and Settings when the role has it
  const daily = [
    ...pages.filter((i) => i.key !== "system-settings").slice(0, 3),
    settings,
  ]
    .filter(Boolean)
    .map((i) =>
      i.key === "system-settings" ? { ...i, label: "Settings" } : i,
    );
  const item =
    "flex min-h-10 w-full items-center gap-3 rounded-md px-3 text-sm font-medium text-ink transition-colors";
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-label="Profile menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:ring-2 hover:ring-brand/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <Avatar user={user} />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Profile"
          data-testid="profile-panel"
          className="panel absolute right-0 top-12 z-50 w-64 p-2 shadow-lift"
        >
          <div className="flex items-center gap-3 px-3 pb-3 pt-2">
            <Avatar user={user} className="h-12 w-12 text-lg" />
            <div className="min-w-0">
              <p
                data-testid="menu-name"
                className="truncate text-sm font-semibold text-ink"
              >
                {user.name}
              </p>
              <p
                data-testid="profile-post"
                className="text-xs font-medium text-brand-dark"
              >
                {ROLE_LABEL[role]}
              </p>
              <p className="truncate text-xs text-ink-muted">{school.name}</p>
            </div>
          </div>
          {daily.length > 0 && (
            <div className="flex justify-center gap-2 border-t border-line px-2 py-3">
              {daily.map((i) => (
                <HoverTip key={i.key} label={i.label} side="bottom">
                  <Link
                    to={i.path}
                    aria-label={i.label}
                    onClick={() => setOpen(false)}
                    className="flex h-10 w-10 items-center justify-center rounded-md border border-line text-ink transition-colors hover:bg-brand-soft hover:text-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    <NavIcon name={i.key} />
                  </Link>
                </HoverTip>
              ))}
            </div>
          )}
          <div className="border-t border-line pt-1">
            <button
              type="button"
              role="menuitem"
              className={`${item} hover:bg-brand-soft hover:text-brand-dark`}
              onClick={() => {
                setOpen(false);
                setEditing(true);
              }}
            >
              <UserPen size={18} aria-hidden="true" />
              Edit profile
            </button>
            {canInstall && (
              <button
                type="button"
                role="menuitem"
                className={`${item} hover:bg-brand-soft hover:text-brand-dark`}
                onClick={() => {
                  setOpen(false);
                  void install();
                }}
              >
                <Download size={18} aria-hidden="true" />
                Install app
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              className={`${item} hover:bg-danger-soft hover:text-danger`}
              onClick={() => void signOut()}
            >
              <LogOut size={18} aria-hidden="true" />
              Logout
            </button>
          </div>
        </div>
      )}
      {editing && <EditProfileDialog onClose={() => setEditing(false)} />}
    </div>
  );
}
