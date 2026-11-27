import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useSchool } from "../lib/school";
import { Button, HoverTip } from "../components/ui";
import { EditProfileDialog } from "./EditProfileDialog";
import { Avatar } from "./ProfileMenu";
import { NavIcon } from "./NavIcon";

const ROLE_LABEL = {
  admin: "Admin",
  principal: "Principal",
  cashier: "Cashier",
};

function Big({ user }) {
  return (
    <div className="flex justify-center">
      <Avatar
        user={user}
        className="h-24 w-24 text-4xl ring-4 ring-brand/20 ring-offset-4"
      />
    </div>
  );
}

/**
 * The profile card on the right. Shown only on the Dashboard, on large screens (xl+). Same panel look as the
 * sidebar and header. Photo, name, post, school, Edit profile, three round shortcuts and Quick links.
 */
export function ProfilePanel({ user, role, layout }) {
  const school = useSchool();
  const onDashboard = useLocation().pathname === "/";
  const [editing, setEditing] = useState(false);
  if (!onDashboard) return null;
  const pages = layout
    .flatMap((e) => (e.type === "link" ? [e.item] : e.items))
    .filter((i) => !i.soon && i.path !== "/");
  const settings = pages.find((i) => i.key === "system-settings");
  const shortcuts = [
    ...pages.filter((i) => i.key !== "system-settings").slice(0, 2),
    settings,
  ]
    .filter(Boolean)
    .map((i) =>
      i.key === "system-settings" ? { ...i, label: "Settings" } : i,
    );
  return (
    <aside
      aria-label="Your profile"
      className="hidden shrink-0 p-3 pl-0 xl:block"
      data-testid="profile-panel"
    >
      <div className="panel flex h-full w-72 flex-col gap-5 overflow-y-auto p-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <h2 className="text-base font-semibold text-ink">Your Profile</h2>
        <div className="flex flex-col items-center text-center">
          <Big user={user} />
          <p
            data-testid="profile-name"
            className="mt-4 text-2xl font-semibold leading-tight text-ink"
          >
            {user.name ?? ""}
          </p>
          <p
            data-testid="profile-post"
            className="text-base font-medium text-brand-dark"
          >
            {ROLE_LABEL[role]}
          </p>
          <p className="mt-0.5 text-xs text-ink-muted">{school.name}</p>
          <Button
            variant="secondary"
            className="mt-3"
            onClick={() => setEditing(true)}
          >
            Edit profile
          </Button>
        </div>
        {shortcuts.length > 0 && (
          <div className="flex justify-center gap-3">
            {shortcuts.map((i) => (
              <HoverTip key={i.key} label={i.label} side="bottom">
                <Link
                  to={i.path}
                  aria-label={i.label}
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-line text-ink transition-colors duration-150 hover:bg-blue-100 hover:text-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
                >
                  <NavIcon name={i.key} />
                </Link>
              </HoverTip>
            ))}
          </div>
        )}
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <h3 className="text-base font-semibold text-ink">Quick links</h3>
          <ul className="flex flex-col divide-y divide-line">
            {pages.slice(0, 5).map((i) => (
              <li key={i.key} className="flex items-center gap-3 py-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-brand-dark">
                  <NavIcon name={i.key} />
                </span>
                <span className="min-w-0 flex-1 truncate text-sm text-ink">
                  {i.label}
                </span>
                <Link
                  to={i.path}
                  aria-label={`Go to ${i.label}`}
                  className="rounded-full bg-brand px-3 py-1 text-xs font-medium text-white transition hover:bg-brand-dark"
                >
                  Open
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {editing && <EditProfileDialog onClose={() => setEditing(false)} />}
    </aside>
  );
}
