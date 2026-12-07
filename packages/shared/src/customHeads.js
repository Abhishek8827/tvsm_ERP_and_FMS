/**
 * Extra monthly fee heads that a school adds itself (Lab fee, Computer fee, Activity fee...).
 *
 * Rules (confirmed by the school):
 *  - billed every billing month, like tuition; the amount is set per class;
 *  - each head goes on ONE receipt: the school receipt or the transport receipt;
 *  - the four built-in heads (tuition, transport, admission, form) are not touched by this.
 *
 * A head is stored on the fee chart: { key, label, receipt, active, fromPeriod, classAmounts: [{ classKey, monthlyPaise }] }
 * (`fromPeriod` = "YYYY-MM": the first month it is billed. A head added mid-year is never back-dated.).
 * `key` is made once from the first name ("x_labfee") and NEVER changes, because posted charges and
 * receipts keep it. Renaming only changes the label. A head is switched off (active:false), never
 * deleted, so old charges and receipts stay readable.
 */
export const CUSTOM_HEAD_PREFIX = "x_";
export const CUSTOM_HEAD_KEY = /^x_[a-z0-9]{1,24}$/;
export const MAX_CUSTOM_HEADS = 12;
const RECEIPTS = ["school", "transport"];
export const CUSTOM_HEAD_RECEIPTS = RECEIPTS;

export const isCustomHead = (head) =>
  typeof head === "string" && CUSTOM_HEAD_KEY.test(head);

/** All custom heads of a chart (switched-off ones too: they still own old charges). */
export function customHeadsOf(config) {
  return Array.isArray(config?.customHeads) ? config.customHeads : [];
}

/** The custom heads that go on this receipt kind ("school" | "transport"). */
export function customHeadsFor(config, kind, { activeOnly = false } = {}) {
  return customHeadsOf(config).filter(
    (h) => h.receipt === kind && (!activeOnly || h.active !== false),
  );
}

/** Label of a custom head, or the key itself when the head is unknown. */
export function customHeadLabel(head, config) {
  return customHeadsOf(config).find((h) => h.key === head)?.label ?? head;
}

/** "Lab Fee" -> "x_labfee". Adds a number when the key is taken. Returns "" for a name with no letters/digits. */
export function makeHeadKey(label, takenKeys = []) {
  const base = String(label ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 20);
  if (!base) return "";
  const taken = new Set(takenKeys);
  let key = CUSTOM_HEAD_PREFIX + base;
  for (let n = 2; taken.has(key); n++)
    key = `${CUSTOM_HEAD_PREFIX}${base.slice(0, 20 - String(n).length)}${n}`;
  return key;
}

/** The monthly amount (paise) of a head for a class; 0 when the class has none. */
export function customAmountForClass(head, classKey) {
  return (
    head.classAmounts?.find((c) => c.classKey === classKey)?.monthlyPaise ?? 0
  );
}
