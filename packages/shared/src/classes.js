/**
 * Class list (Nursery to 12). Classes 11 and 12 will get streams (Arts, Commerce, Science) when
 * those students are added. `key` is what the database stores; `label` is what people read.
 */
export const CLASSES = [
  { key: "PG", label: "Play Group" },
  { key: "NURSERY", label: "Nursery" },
  { key: "LKG", label: "LKG" },
  { key: "UKG", label: "UKG" },
  ...Array.from({ length: 12 }, (_, i) => {
    const n = i + 1;
    const suffix = n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th";
    return { key: String(n), label: `${n}${suffix}` };
  }),
];

export const CLASS_KEYS = CLASSES.map((c) => c.key);
export const STREAMS = ["ARTS", "COMMERCE", "SCIENCE"];
export const STREAM_CLASSES = ["11", "12"];

// ---- Each school's own class setup (which classes exist, their names, their sections) ----
// The database always stores the class KEY (PG ... 12). A school may switch classes off, give them
// its own names and list the sections of each class. A school with no setup saved has every class on
// with the standard names and no section list (sections stay free text), so nothing changes for it.

export const MAX_SECTIONS = 12;
export const SECTION_PATTERN = /^[A-Z0-9]{1,5}$/;
export const CLASS_LABEL_MAX = 20;

/** The saved setup (or nothing) as one entry for EVERY master class, in master order. */
export function resolveClassSetup(doc) {
  const saved = new Map((doc?.classes ?? []).map((c) => [c.key, c]));
  return CLASSES.map((m) => {
    const c = saved.get(m.key);
    const label = String(c?.label ?? "").trim();
    return {
      key: m.key,
      label: label || m.label,
      standardLabel: m.label,
      enabled: c ? c.enabled !== false : true,
      sections: [...(c?.sections ?? [])],
    };
  });
}

/** Only the classes the school runs: [{ key, label, sections }] in master order. */
export function enabledClasses(doc) {
  return resolveClassSetup(doc)
    .filter((c) => c.enabled)
    .map(({ key, label, sections }) => ({ key, label, sections }));
}

/**
 * Checks what the Admin typed and returns the tidy list to save (all master classes, in order), or
 * throws Error(message) in plain words. At least one class must stay on; names must differ; a
 * section is 1-5 letters/digits, written once per class.
 */
export function checkClassSetup(input) {
  const list = Array.isArray(input) ? input : [];
  const byKey = new Map();
  for (const c of list) {
    if (!CLASS_KEYS.includes(c?.key)) throw new Error("Unknown class.");
    if (byKey.has(c.key)) throw new Error("A class is listed twice.");
    byKey.set(c.key, c);
  }
  const out = [];
  const names = new Set();
  for (const m of CLASSES) {
    const c = byKey.get(m.key) ?? {};
    const enabled = c.enabled !== false;
    const typed = String(c.label ?? "")
      .trim()
      .replace(/\s+/g, " ");
    if (typed.length > CLASS_LABEL_MAX)
      throw new Error(
        `"${typed}" is too long (up to ${CLASS_LABEL_MAX} letters).`,
      );
    const label = typed || m.label;
    if (enabled) {
      const low = label.toLowerCase();
      if (names.has(low)) throw new Error(`Two classes are named "${label}".`);
      names.add(low);
    }
    const sections = [];
    for (const raw of c.sections ?? []) {
      const sec = String(raw).trim().toUpperCase();
      if (!SECTION_PATTERN.test(sec))
        throw new Error(
          `Section "${raw}" is not valid. Use 1 to 5 letters or digits.`,
        );
      if (sections.includes(sec))
        throw new Error(`Section ${sec} is listed twice in ${label}.`);
      sections.push(sec);
    }
    if (sections.length > MAX_SECTIONS)
      throw new Error(`${label} can have at most ${MAX_SECTIONS} sections.`);
    out.push({
      key: m.key,
      ...(typed && typed !== m.label ? { label: typed } : {}),
      enabled,
      sections,
    });
  }
  if (!out.some((c) => c.enabled))
    throw new Error("At least one class must stay on.");
  return out;
}

// ---- Streams (11th and 12th) ----
// Like classes: the keys stay Arts / Commerce / Science, each school switches them on or off and may
// give its own name (e.g. "Science (Maths)"). A school with nothing saved runs all three.

export const STREAM_LABEL_MAX = 20;
const STREAM_NAME = { ARTS: "Arts", COMMERCE: "Commerce", SCIENCE: "Science" };

/** The saved stream setup as one entry for EVERY stream key. */
export function resolveStreamSetup(doc) {
  const saved = new Map((doc?.streams ?? []).map((s) => [s.key, s]));
  return STREAMS.map((key) => {
    const s = saved.get(key);
    const label = String(s?.label ?? "").trim();
    return {
      key,
      label: label || STREAM_NAME[key],
      standardLabel: STREAM_NAME[key],
      enabled: s ? s.enabled !== false : true,
    };
  });
}

/** Only the streams the school runs: [{ key, label }]. */
export function enabledStreams(doc) {
  return resolveStreamSetup(doc)
    .filter((s) => s.enabled)
    .map(({ key, label }) => ({ key, label }));
}

/** Tidies what the Admin typed (all streams, in order) or throws Error(message) in plain words. */
export function checkStreamSetup(input) {
  const list = Array.isArray(input) ? input : [];
  const byKey = new Map();
  for (const s of list) {
    if (!STREAMS.includes(s?.key)) throw new Error("Unknown stream.");
    if (byKey.has(s.key)) throw new Error("A stream is listed twice.");
    byKey.set(s.key, s);
  }
  const names = new Set();
  return STREAMS.map((key) => {
    const s = byKey.get(key) ?? {};
    const enabled = s.enabled !== false;
    const typed = String(s.label ?? "")
      .trim()
      .replace(/\s+/g, " ");
    if (typed.length > STREAM_LABEL_MAX)
      throw new Error(
        `"${typed}" is too long (up to ${STREAM_LABEL_MAX} letters).`,
      );
    const label = typed || STREAM_NAME[key];
    if (enabled) {
      if (names.has(label.toLowerCase()))
        throw new Error(`Two streams are named "${label}".`);
      names.add(label.toLowerCase());
    }
    return {
      key,
      ...(typed && typed !== STREAM_NAME[key] ? { label: typed } : {}),
      enabled,
    };
  });
}

/**
 * The amount (paise) a stream pays for a head in a class, or undefined when the school set none
 * (then the class amount applies). `config` = the fee chart; head = tuition | admission | x_key.
 */
export function streamAmount(config, classKey, stream, head) {
  if (!stream) return undefined;
  return config?.streamFees?.find(
    (f) => f.classKey === classKey && f.stream === stream && f.head === head,
  )?.paise;
}

// ---- Browser only: the signed-in school's setup, loaded once after sign-in ----
// WHY a module-level value: the web app serves ONE school per browser session, and ~20 screens print
// class names. The server NEVER uses this (it reads each school's setup per request).
let current = null;
export function applyClassSetup(doc) {
  current = doc ?? null;
}
export function resetClassSetup() {
  current = null;
}
/** The classes of this school (browser). */
export function activeClasses() {
  return enabledClasses(current);
}
/**
 * The next class the school runs after `key` (skipping classes it switched off), or null when `key`
 * is its last class. `doc` = the school's saved setup; in the browser it defaults to the signed-in
 * school's.
 */
export function nextEnabledClassKey(key, doc = current) {
  const on = new Set(enabledClasses(doc).map((c) => c.key));
  const i = CLASS_KEYS.indexOf(key);
  if (i < 0) return null;
  return CLASS_KEYS.slice(i + 1).find((k) => on.has(k)) ?? null;
}
/** The last class the school runs (its students are "passed out" rather than promoted). */
export function lastEnabledClassKey(doc = current) {
  return enabledClasses(doc).at(-1)?.key ?? null;
}
/** The streams of this school (browser). */
export function activeStreams() {
  return enabledStreams(current);
}
export function streamLabel(key) {
  return (
    resolveStreamSetup(current).find((s) => s.key === key)?.label ?? key ?? ""
  );
}
/** The sections listed for a class, [] = not listed (free text). */
export function sectionsFor(key) {
  return resolveClassSetup(current).find((c) => c.key === key)?.sections ?? [];
}

export function classLabel(key) {
  const own = current
    ? resolveClassSetup(current).find((c) => c.key === key)?.label
    : undefined;
  return own ?? CLASSES.find((c) => c.key === key)?.label ?? key;
}

/**
 * Turns whatever the Excel sheet says ("1st", "5TH", "Class 9", "play group", "Nur") into a class
 * key, or null when it is not recognised (the import then reports that row instead of guessing).
 */
export function normalizeClass(raw) {
  const text = String(raw ?? "")
    .toUpperCase()
    .replace(/CLASS|STD|STANDARD/g, "")
    .replace(/[^A-Z0-9]/g, "");
  if (!text) return null;
  if (["PG", "PLAYGROUP", "PLAY"].includes(text)) return "PG";
  if (["NURSERY", "NUR"].includes(text)) return "NURSERY";
  if (text === "LKG") return "LKG";
  if (text === "UKG") return "UKG";
  const digits = /^(\d{1,2})(ST|ND|RD|TH)?$/.exec(text);
  if (digits) {
    const n = Number(digits[1]);
    if (n >= 1 && n <= 12) return String(n);
  }
  return null;
}
