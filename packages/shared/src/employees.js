// Employee Management: values and rules shared by the server and the web page.

export const EMPLOYEE_GROUPS = [
  "principal",
  "teaching",
  "admin",
  "non_teaching",
  "part_time",
];
export const EMPLOYEE_GROUP_LABEL = {
  principal: "Principal",
  teaching: "Teachers",
  admin: "Admin",
  non_teaching: "Non-teaching",
  part_time: "Part-time",
};

// Why an employee left. Left staff stay on record (never deleted) and drop out of payroll.
export const LEFT_REASONS = ["resigned", "terminated", "retired", "other"];
export const LEFT_REASON_LABEL = {
  resigned: "Resigned",
  terminated: "Terminated",
  retired: "Retired",
  other: "Other",
};

// Papers the Admin ticks off when received. Only a checklist: no files are stored.
export const EMPLOYEE_DOCUMENTS = [
  { key: "photo", label: "Photo" },
  { key: "aadhaar_copy", label: "Aadhaar copy" },
  { key: "pan_copy", label: "PAN copy" },
  { key: "qualification", label: "Qualification certificates" },
  { key: "experience", label: "Experience certificate" },
  { key: "appointment", label: "Appointment letter" },
  { key: "bank_proof", label: "Bank passbook / cancelled cheque" },
];
export const EMPLOYEE_DOCUMENT_KEYS = EMPLOYEE_DOCUMENTS.map((d) => d.key);

export const isAadhaar = (v) => /^\d{12}$/.test(String(v ?? ""));
// 10 characters: 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F).
export const isPan = (v) => /^[A-Z]{5}\d{4}[A-Z]$/.test(String(v ?? ""));

/** "123456789012" -> "XXXXXXXX9012" (last 4 only). */
export const maskAadhaar = (v) => (v ? `XXXXXXXX${String(v).slice(-4)}` : null);
/** "ABCDE1234F" -> "XXXXXX234F" (last 4 only). */
export const maskPan = (v) => (v ? `XXXXXX${String(v).slice(-4)}` : null);

/**
 * The gross salary for a payroll month. Each salary row says "from this month on"
 * (`fromMonth`, 'YYYY-MM'); the month's gross is the row with the latest fromMonth that is not
 * after the month asked for. No row yet (month before the first one) = null, never a guess.
 */
export function grossForMonth(history, month) {
  let best = null;
  for (const row of history ?? [])
    if (row.fromMonth <= month && (!best || row.fromMonth > best.fromMonth))
      best = row;
  return best ? best.grossPaise : null;
}
