import { CalendarDays } from "lucide-react";
import { dateText } from "../../lib/dates";

/**
 * Today's date as a compact pill (soft brand surface, brand text, calendar icon), written by the
 * app's one date helper (IST). Used in page headers instead of a long subtitle sentence.
 * `date` is for tests and for showing a chosen day; it defaults to today.
 */
export function DatePill({ date = new Date(), className = "" }) {
  return (
    <time
      dateTime={new Date(date).toISOString()}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-brand-soft px-3 py-1 text-label text-brand-ink ${className}`}
    >
      <CalendarDays size={14} aria-hidden="true" />
      {dateText(date)}
    </time>
  );
}
