import { useState } from 'react';
import { Link } from 'react-router-dom';
import { SCHOOL } from '@erp/shared';
import { Button, HoverTip } from '../components/ui';
import { EditProfileDialog } from './EditProfileDialog';
import { NavIcon } from './NavIcon';

const ROLE_LABEL = { admin: 'Admin', principal: 'Principal', cashier: 'Cashier' };

/**
 * The profile panel on the right (large screens). Its own column, not part of the top bar: your
 * photo, name, post and the school, an Edit profile button, three round shortcuts (names show on
 * hover; the last is Settings for the Admin) and a "Quick links" list of the pages your role can
 * open. Only real pages of the role appear; nothing is made up.
 */
export function ProfilePanel({ user, role, layout }) {
  const [all, setAll] = useState(false);
  const [editing, setEditing] = useState(false);
  const pages = layout
    .flatMap((e) => (e.type === 'link' ? [e.item] : e.items))
    .filter((i) => !i.soon && i.path !== '/');
  const settings = pages.find((i) => i.key === 'system-settings');
  const shortcuts = [...pages.filter((i) => i.key !== 'system-settings').slice(0, 2), settings]
    .filter(Boolean)
    .map((i) => (i.key === 'system-settings' ? { ...i, label: 'Settings' } : i));
  const list = all ? pages : pages.slice(0, 5);
  const name = user.name ?? '';
  return (
    <aside
      aria-label="Your profile"
      className="hidden shrink-0 p-3 pl-0 xl:block"
      data-testid="profile-panel"
    >
      <div className="flex h-full w-72 flex-col gap-5 overflow-y-auto rounded-2xl bg-white p-5 shadow-card ring-1 ring-line [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <h2 className="text-base font-semibold text-ink">Your Profile</h2>
        <div className="flex flex-col items-center text-center">
          {user.photo ? (
            <img
              src={user.photo}
              alt="Your photo"
              className="h-24 w-24 rounded-full object-cover ring-4 ring-brand/30 ring-offset-4"
            />
          ) : (
            <span
              aria-hidden="true"
              className="flex h-24 w-24 items-center justify-center rounded-full bg-blue-50 text-4xl font-semibold text-brand-dark ring-4 ring-brand/30 ring-offset-4"
            >
              {name.trim().charAt(0).toUpperCase() || '?'}
            </span>
          )}
          <p data-testid="profile-name" className="mt-4 text-lg font-semibold text-ink">
            {name}
          </p>
          <p data-testid="profile-post" className="text-sm font-medium text-brand-dark">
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
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-line text-ink transition duration-150 hover:scale-110 hover:bg-blue-50 hover:text-brand-dark"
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
            {list.map((i) => (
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
        {pages.length > 5 && (
          <button
            type="button"
            onClick={() => setAll((a) => !a)}
            aria-expanded={all}
            className="min-h-10 shrink-0 rounded-full bg-blue-50 text-sm font-semibold text-brand-dark transition hover:bg-blue-100"
          >
            {all ? 'Show less' : 'See All'}
          </button>
        )}
      </div>
      {editing && <EditProfileDialog onClose={() => setEditing(false)} />}
    </aside>
  );
}
