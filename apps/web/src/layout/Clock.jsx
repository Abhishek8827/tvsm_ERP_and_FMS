import { CalendarDays, Clock3 } from "lucide-react";
import { useEffect, useState } from "react";

const dateFmt = new Intl.DateTimeFormat("en-IN", {
  weekday: "short",
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});
const timeFmt = new Intl.DateTimeFormat("en-IN", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
  timeZone: "Asia/Kolkata",
});

/** Live date and time in IST (the school's time), in a soft blue pill: "Tue, 03 Nov 2026 | 05:12 PM". */
export function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <time
      dateTime={now.toISOString()}
      className="inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-brand-soft px-3 py-1.5 text-xs lg:text-sm"
    >
      <CalendarDays size={16} className="text-brand-ink" aria-hidden="true" />
      <span className="font-medium text-ink">{dateFmt.format(now)}</span>
      <span aria-hidden="true" className="h-4 w-px bg-brand/30" />
      <Clock3 size={16} className="text-brand-ink" aria-hidden="true" />
      <span className="font-semibold tabular-nums text-brand-ink">
        {timeFmt.format(now).toUpperCase()}
      </span>
    </time>
  );
}
