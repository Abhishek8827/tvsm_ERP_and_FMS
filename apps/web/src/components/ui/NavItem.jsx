import { NavLink } from "react-router-dom";
import { NavIcon } from "../../layout/NavIcon";
import { HoverTip } from "./HoverTip";

/**
 * One sidebar link (light sidebar). The open page sits on a tinted tile. A module that is planned
 * but not built yet shows "(Soon)" after its name. `collapsed` = the icon-only sidebar: the name
 * stays in the page for screen readers and shows as a tooltip.
 */
export function NavItem({
  to,
  label,
  icon,
  soon = false,
  collapsed = false,
  onNavigate,
}) {
  const link = (
    <NavLink
      to={to}
      end={to === "/"}
      onClick={onNavigate}
      className={({ isActive }) =>
        `flex min-h-10 items-center rounded-md text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 ${
          collapsed ? "justify-center px-0" : "origin-left gap-3 px-3"
        } ${isActive ? "bg-blue-100 font-semibold text-brand-dark" : "text-ink hover:bg-blue-100 hover:text-brand-dark"}`
      }
    >
      <NavIcon name={icon} />
      <span className={collapsed ? "sr-only" : "whitespace-nowrap"}>
        {label}
        {soon && " "}
        {soon && (
          <span className="text-xs font-normal text-ink-muted">(Soon)</span>
        )}
      </span>
    </NavLink>
  );
  return collapsed ? (
    <HoverTip label={`${label}${soon ? " (Soon)" : ""}`}>{link}</HoverTip>
  ) : (
    link
  );
}
