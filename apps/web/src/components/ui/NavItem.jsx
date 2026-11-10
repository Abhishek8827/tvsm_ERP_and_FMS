import { NavLink } from 'react-router-dom';
import { NavIcon } from '../../layout/NavIcon';

/**
 * One sidebar link (light sidebar). The open page sits on a tinted tile. A module that is planned
 * but not built yet shows "(Soon)" after its name. `collapsed` = the icon-only sidebar: the name
 * stays in the page for screen readers and shows as a tooltip.
 */
export function NavItem({ to, label, icon, soon = false, collapsed = false, onNavigate }) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      onClick={onNavigate}
      title={collapsed ? label : undefined}
      className={({ isActive }) =>
        `flex min-h-10 items-center rounded-xl text-sm transition-colors ${
          collapsed ? 'justify-center px-0' : 'gap-3 px-3'
        } ${isActive ? 'bg-blue-50 font-semibold text-brand-dark' : 'text-ink hover:bg-slate-100'}`
      }
    >
      <NavIcon name={icon} />
      <span className={collapsed ? 'sr-only' : 'whitespace-nowrap'}>
        {label}
        {soon && ' '}
        {soon && <span className="text-xs font-normal text-ink-muted">(Soon)</span>}
      </span>
    </NavLink>
  );
}
