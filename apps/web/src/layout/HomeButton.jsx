import { Link } from "react-router-dom";

/** Round-cornered Home button: goes to the Dashboard. Used in the top bar and the profile panel. */
export function HomeButton({ className = "", highlight = false }) {
  return (
    <Link
      to="/"
      aria-label="Home"
      title="Home: go to the Dashboard"
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 ${
        highlight
          ? "bg-brand-fill text-white hover:bg-brand-fill-hover"
          : "text-ink hover:bg-brand-soft hover:text-brand-dark"
      } ${className}`}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M4 11l8-7 8 7M6 10v10h4v-6h4v6h4V10"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </Link>
  );
}
