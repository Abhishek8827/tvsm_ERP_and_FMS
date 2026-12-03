import { useSyncExternalStore } from "react";

/**
 * The school's identity as every screen and every printout should show it. Starts BLANK (a school's own
 * details come from the server, so a slow or failed load can never show another school's name) and is replaced by the saved School Profile as soon as it arrives. The print builders
 * (letterhead, certificates, reports) read it with getSchool() at print time; React screens use useSchool().
 */
const BUILT_IN = {
  name: "",
  shortName: "",
  addressLine: "",
  streetLine: "",
  societyLine: "",
  registrationNo: "",
  affiliationNo: "",
  schoolCode: "",
  email: "",
  mobiles: [],
  principalName: "",
};
const FALLBACK_LOGO = "/logo.jpg";

let profile = BUILT_IN;
let builtInLogo = false; // set from the server: only the first school (TVSM) ever has the built-in picture
let logo = null; // a data URL, or null = the built-in picture
let signature = null;
let snapshot = build();
const listeners = new Set();

/** A plain letter badge for a school that has not uploaded a logo yet. */
function letterBadge(name) {
  const letter = (String(name ?? "").trim()[0] ?? "S")
    .toUpperCase()
    .replace(/[<>&"']/g, "S");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#2563eb"/><text x="50" y="50" dy=".35em" text-anchor="middle" font-family="Arial,sans-serif" font-size="56" font-weight="700" fill="#fff">${letter}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function build() {
  return {
    ...profile,
    logoSrc: logo || (builtInLogo ? FALLBACK_LOGO : letterBadge(profile.name)),
    signatureSrc: signature,
  };
}
function changed() {
  snapshot = build();
  listeners.forEach((l) => l());
}

export const getSchool = () => snapshot;
export const subscribeSchool = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const useSchool = () =>
  useSyncExternalStore(subscribeSchool, getSchool, getSchool);

/** Called with the text fields from GET /api/school. */
export function setSchoolProfile(p) {
  const next = { ...BUILT_IN };
  for (const k of Object.keys(BUILT_IN))
    if (p?.[k] !== undefined && p?.[k] !== null) next[k] = p[k];
  profile = next;
  builtInLogo = p?.builtInLogo !== false;
  changed();
}
/** kind: 'logo' | 'signature'; dataUrl null = none. */
export function setSchoolImage(kind, dataUrl) {
  if (kind === "logo") logo = dataUrl || null;
  else signature = dataUrl || null;
  changed();
}
/** Back to the built-in details (sign-out, tests). */
export function resetSchool() {
  profile = BUILT_IN;
  builtInLogo = false;
  logo = null;
  signature = null;
  changed();
}
