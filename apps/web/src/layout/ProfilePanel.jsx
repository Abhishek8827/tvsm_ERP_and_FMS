import { ShieldUser } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { SCHOOL } from '@erp/shared';
import { Button, HoverTip } from '../components/ui';
import { EditProfileDialog } from './EditProfileDialog';
import { HomeButton } from './HomeButton';
import { NavIcon } from './NavIcon';
import { NotificationBell } from './NotificationBell';
import { useWide } from './useWide';

const ROLE_LABEL = { admin: 'Admin', principal: 'Principal', cashier: 'Cashier' };
const KEY = 'erp.profileCollapsed';
// the same hover look as the sidebar items
const RAIL_HOVER =
  'hover:-translate-y-px hover:scale-110 hover:shadow-md hover:ring-1 hover:ring-blue-300 active:scale-100';

const readSaved = () => {
  try {
    return localStorage.getItem(KEY) === 'true';
  } catch {
    return false; // storage blocked: start open
  }
};

function Avatar({ user, size }) {
  const box =
    size === 'sm'
      ? 'h-11 w-11 text-lg'
      : size === 'md'
        ? 'h-16 w-16 text-2xl ring-4 ring-white'
        : 'h-24 w-24 text-4xl ring-4 ring-brand/30 ring-offset-4';
  return user.photo ? (
    <img
      src={user.photo}
      alt="Your photo"
      className={`${box} rounded-full object-cover ring-1 ring-line`}
    />
  ) : (
    <span
      aria-hidden="true"
      className={`${box} flex items-center justify-center rounded-full bg-blue-50 font-semibold text-brand-dark`}
    >
      {(user.name ?? '').trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}

/**
 * The profile panel on the right (large screens). Its own column, not part of the top bar.
 * Open: photo, name, post, school, Edit profile, Home and the bell in the title row, three round
 * shortcuts and "Quick links". Collapsed: only the photo, name and post, standing vertically.
 * On the Dashboard you choose (a button remembers it); on every other page it is collapsed.
 */
export function ProfilePanel({ user, role, layout }) {
  const wide = useWide();
  const onDashboard = useLocation().pathname === '/';
  const [saved, setSaved] = useState(readSaved);
  const [otherOpen, setOtherOpen] = useState(false); // other pages: collapsed unless opened here
  const [editing, setEditing] = useState(false);
  const collapsed = onDashboard ? saved : !otherOpen;
  const toggle = () => {
    if (!onDashboard) {
      setOtherOpen((v) => !v);
      return;
    }
    const next = !saved;
    setSaved(next);
    try {
      localStorage.setItem(KEY, String(next));
    } catch {
      /* a convenience only */
    }
  };
  const pages = layout
    .flatMap((e) => (e.type === 'link' ? [e.item] : e.items))
    .filter((i) => !i.soon && i.path !== '/');
  const settings = pages.find((i) => i.key === 'system-settings');
  const shortcuts = [...pages.filter((i) => i.key !== 'system-settings').slice(0, 2), settings]
    .filter(Boolean)
    .map((i) => (i.key === 'system-settings' ? { ...i, label: 'Settings' } : i));
  const name = user.name ?? '';
  const toggleButton = (
    <HoverTip label={collapsed ? 'Expand profile' : 'Collapse profile'} side="bottom">
      <button
        type="button"
        onClick={toggle}
        aria-label={collapsed ? 'Expand profile panel' : 'Collapse profile panel'}
        aria-expanded={!collapsed}
        className="flex h-9 w-9 items-center justify-center rounded-xl text-ink transition hover:bg-blue-100 hover:text-brand-dark"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d={collapsed ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'}
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </HoverTip>
  );
  return (
    <aside
      aria-label="Your profile"
      className="hidden shrink-0 p-3 pl-0 xl:block"
      data-testid="profile-panel"
      data-collapsed={collapsed}
    >
      <div
        className={`flex h-full flex-col rounded-2xl shadow-card ring-1 ring-line transition-[width] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
          collapsed
            ? 'relative w-28 items-center gap-3 overflow-hidden profile-rail bg-gradient-to-b from-blue-50 via-white to-blue-50 px-2 py-4 ring-blue-200'
            : 'w-72 gap-5 overflow-y-auto bg-white p-5'
        }`}
      >
        {collapsed ? (
          <>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -left-12 top-20 h-44 w-44 rounded-full bg-blue-100/70"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-14 -right-12 h-44 w-44 rounded-full bg-blue-200/60"
            />
            <HoverTip label="Edit profile" side="left">
              <button
                type="button"
                aria-label="Edit profile"
                onClick={() => setEditing(true)}
                className="relative rounded-full transition duration-150 hover:scale-105"
              >
                <Avatar user={user} size="md" />
              </button>
            </HoverTip>
            {wide && (
              <div className="relative flex flex-col items-center gap-2">
                <HoverTip label="Home" side="left">
                  <HomeButton highlight className={RAIL_HOVER} />
                </HoverTip>
                <HoverTip label="Notifications" side="left">
                  <NotificationBell className={RAIL_HOVER} />
                </HoverTip>
              </div>
            )}
            <div className="relative flex flex-1 items-center justify-center">
              <p
                data-testid="profile-post"
                className="inline-flex rotate-180 items-center gap-2 rounded-full bg-white/80 px-4 py-6 text-lg font-bold uppercase tracking-widest text-brand-dark ring-1 ring-blue-200 [writing-mode:vertical-rl]"
              >
                <ShieldUser size={20} aria-hidden="true" />
                {ROLE_LABEL[role]}
              </p>
            </div>
            <div className="relative">{toggleButton}</div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-1">
              <h2 className="flex-1 text-base font-semibold text-ink">Your Profile</h2>
              {wide && <HomeButton />}
              {wide && <NotificationBell />}
              {toggleButton}
            </div>
            <div className="flex flex-col items-center text-center">
              <Avatar user={user} />
              <p
                data-testid="profile-name"
                className="mt-4 text-2xl font-semibold leading-tight text-ink"
              >
                {name}
              </p>
              <p data-testid="profile-post" className="text-base font-medium text-brand-dark">
                {ROLE_LABEL[role]}
              </p>
              <p className="mt-0.5 text-xs text-ink-muted">{SCHOOL.name}</p>
              <Button variant="secondary" className="mt-3" onClick={() => setEditing(true)}>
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
                      className="flex h-11 w-11 items-center justify-center rounded-full border border-line text-ink transition duration-150 hover:scale-110 hover:bg-blue-100 hover:text-brand-dark"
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
                    <span className="min-w-0 flex-1 truncate text-sm text-ink">{i.label}</span>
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
          </>
        )}
      </div>
      {editing && <EditProfileDialog onClose={() => setEditing(false)} />}
    </aside>
  );
}
