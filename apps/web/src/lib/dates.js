/**
 * The one way every screen writes a date. Always India time, always with the year:
 *   dateText("2026-11-03")              -> "03 Nov 2026"      (a plain calendar day)
 *   dateText("2026-11-03T09:05:00Z")    -> "03 Nov 2026"      (a moment, shown as its IST day)
 *   dateTimeText("2026-11-03T09:05:00Z") -> "03 Nov 2026, 02:35 pm"
 * Empty or invalid input gives `fallback` ("-" by default), never "Invalid Date".
 */
const TZ = "Asia/Kolkata";
const DAY = { day: "2-digit", month: "short", year: "numeric", timeZone: TZ };
const TIME = { ...DAY, hour: "2-digit", minute: "2-digit", hour12: true };
const dayFmt = new Intl.DateTimeFormat("en-IN", DAY);
const timeFmt = new Intl.DateTimeFormat("en-IN", TIME);

const toDate = (v) => {
  if (v === null || v === undefined || v === "") return null;
  // "2026-11-03" is a calendar day: read it as that day in India, not as midnight UTC.
  const d = new Date(
    typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)
      ? `${v}T00:00:00+05:30`
      : v,
  );
  return Number.isNaN(d.getTime()) ? null : d;
};

export const dateText = (v, fallback = "-") => {
  const d = toDate(v);
  return d ? dayFmt.format(d).replace(/,/g, "") : fallback;
};

export const dateTimeText = (v, fallback = "-") => {
  const d = toDate(v);
  return d
    ? timeFmt
        .format(d)
        .replace(/,/g, "")
        .replace(/(\d{4}) /, "$1, ")
    : fallback;
};
