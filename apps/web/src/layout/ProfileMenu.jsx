import { useEffect, useRef, useState } from "react";
import { Download, LogOut, UserPen } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { useInstall } from "../pwa/pwa";
import { EditProfileDialog } from "./EditProfileDialog";

const ROLE_LABEL = {
  admin: "Admin",
  principal: "Principal",
  cashier: "Cashier",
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
      className={`${className} flex items-center justify-center rounded-full bg-blue-50 font-semibold text-brand-dark ring-1 ring-blue-100`}
    >
      {(user.name ?? "").trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

/** Header profile button. Opens a small menu: who you are, Edit profile, Sign out. */
export function ProfileMenu() {
  const { user, role, signOut } = useAuth();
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
  const item =
    "flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-ink transition-colors";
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
          className="panel absolute right-0 top-12 z-50 w-60 p-2 shadow-lift"
        >
          <div className="px-3 pb-2 pt-1">
            <p
              data-testid="menu-name"
              className="truncate text-sm font-semibold text-ink"
            >
              {user.name}
            </p>
            <p className="text-xs text-ink-muted">{ROLE_LABEL[role]}</p>
          </div>
          <div className="border-t border-line pt-1">
            <button
              type="button"
              role="menuitem"
              className={`${item} hover:bg-blue-50 hover:text-brand-dark`}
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
                className={`${item} hover:bg-blue-50 hover:text-brand-dark`}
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
              className={`${item} hover:bg-red-50 hover:text-danger`}
              onClick={() => void signOut()}
            >
              <LogOut size={18} aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      )}
      {editing && <EditProfileDialog onClose={() => setEditing(false)} />}
    </div>
  );
}
