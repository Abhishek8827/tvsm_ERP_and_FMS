import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  classLabel,
  formatINR,
  isCustomHead,
  rupeesInWords,
} from "@erp/shared";
import { useSchool } from "../lib/school";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { printHtml } from "../lib/printHtml";
import { receiptMessage, waLink } from "../lib/whatsapp";
import {
  Badge,
  Button,
  ConfirmDialog,
  ErrorState,
  Spinner,
  useToast,
} from "../components/ui";
import { dateTimeText } from "../lib/dates";

const AUTO_PRINT_KEY = "erp.autoPrintReceipt";

// Rows printed on the receipt, in the order of the school's paper receipt book.
const ROWS = {
  school: [
    ["admission_form", "Form Fees", ["form"]],
    ["admission", "Admission Fees", ["admission"]],
    ["tuition", "Tuition Fees", ["tuition"]],
    ["old", "Old Fees", ["old_fees"]],
    ["tc", "T.C.", ["tc"]],
    ["other", "Other", ["other"]],
  ],
  transport: [
    ["transport", "Transport Fees (New)", ["transport"]],
    ["old", "Old Fees", ["transport_old"]],
  ],
};
const when = (iso) => dateTimeText(iso);

const PAY_LABEL = { cash: "Cash", upi: "Online (UPI)" };
const plain = (paise) =>
  formatINR(paise, { hideZeroPaise: true }).replace("₹", "");

/**
 * One copy (Student copy or Office copy) of the receipt. Look follows the school's approved
 * "School Fees Receipt" design; the size (half of an A4 sheet, two copies side by side) and the
 * school's own logo are unchanged. Every fee row of the receipt book is printed, with a dash when
 * nothing was paid under it.
 */
function Copy({ r, copyName, duplicate, cancelled }) {
  const school = useSchool();
  // Old receipts made before late fees were removed still show their Late Fees row (the paper copy is a legal record).
  const base = r.lines.some((l) => l.head === "late")
    ? [...ROWS[r.kind], ["late", "Late Fees", ["late"]]]
    : ROWS[r.kind];
  // The school's own fee heads: a row for each one on THIS receipt, named as when it was issued,
  // right after the tuition / transport row.
  const ownRows = [
    ...new Map(
      r.lines
        .filter((l) => isCustomHead(l.head))
        .map((l) => [l.head, [l.head, l.label, [l.head]]]),
    ).values(),
  ];
  const after = r.kind === "school" ? "tuition" : "transport";
  const at = base.findIndex(([key]) => key === after) + 1;
  // A standard head the school renamed prints under the name it had when this receipt was issued.
  const named = (row) => {
    const l = r.lines.find((x) => row[2].includes(x.head) && x.renamed);
    return l ? [row[0], l.label, row[2]] : row;
  };
  const rows = [...base.slice(0, at), ...ownRows, ...base.slice(at)].map(named);
  const amountOf = (heads) => {
    const lines = r.lines.filter((l) => heads.includes(l.head));
    return lines.length ? lines.reduce((s, l) => s + l.amountPaise, 0) : null;
  };
  const otherLabel = r.lines.find((l) => l.head === "other")?.label;
  const s = r.student;
  const periodRows = new Set(["tuition", "transport"]);
  // Old receipts may carry no payments[]: then the one mode covers the whole total.
  const pays = r.payments?.length
    ? r.payments
    : [{ mode: r.mode, amountPaise: r.totalPaise, reference: r.reference }];
  return (
    <div className="copy">
      {duplicate && (
        <div className="wm" aria-hidden="true">
          DUPLICATE
        </div>
      )}
      <div className="rh">
        <img src={school.logoSrc} alt="" />
        <div>
          <div className="rh-name">{school.name}</div>
          <div className="rh-addr">{school.addressLine}</div>
          <div className="rh-addr">Affiliation No. {school.affiliationNo}</div>
        </div>
      </div>
      <div className="title">
        <span>
          {r.kind === "transport"
            ? "TRANSPORT FEES RECEIPT"
            : "SCHOOL FEES RECEIPT"}
        </span>
      </div>
      <div className="tags">
        <span className="pill">{copyName}</span>
        {cancelled && <span className="dup">CANCELLED</span>}
        {duplicate && <span className="dup">DUPLICATE</span>}
        <span className="pill no">
          Receipt No. <b>{r.number}</b>
        </span>
      </div>
      <div className="info">
        <div>
          <p>
            <i>Session</i>
            <span>{r.fy}</span>
          </p>
          <p>
            <i>Sch. No.</i>
            <b>{s.admissionNo}</b>
          </p>
          <p>
            <i>Student</i>
            <b>{s.name}</b>
          </p>
          <p>
            <i>Father</i>
            <span>{s.fatherName || "-"}</span>
          </p>
          <p>
            <i>Address</i>
            <span>{s.address || "-"}</span>
          </p>
        </div>
        <div>
          <p>
            <i>Date</i>
            <span>{when(r.issuedAt)}</span>
          </p>
          <p>
            <i>Class</i>
            <span>
              {classLabel(s.classKey)}
              {s.section ? `-${s.section}` : ""}
            </span>
          </p>
          <p>
            <i>Mobile</i>
            <span>{s.contactNo || "-"}</span>
          </p>
          <p>
            <i>Month</i>
            <span>{r.monthLabel || "-"}</span>
          </p>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th style={{ width: "9mm" }}>S.No.</th>
            <th>Particulars</th>
            <th style={{ width: "24mm" }}>Amount (₹)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([key, label, heads], i) => {
            const amount = amountOf(heads);
            return (
              <tr key={key}>
                <td className="c">{i + 1}</td>
                <td>
                  {key === "other" && otherLabel
                    ? `Other: ${otherLabel}`
                    : label}
                  {amount !== null && periodRows.has(key) && r.monthLabel ? (
                    <small> ({r.monthLabel})</small>
                  ) : null}
                </td>
                <td className="num">{amount === null ? "–" : plain(amount)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="pay">
        <b className="pay-h">Payment Details</b>
        <table>
          <thead>
            <tr>
              <th>Mode of Payment</th>
              <th style={{ width: "16mm" }}>Amount (₹)</th>
              <th>Reference No. / Details</th>
            </tr>
          </thead>
          <tbody>
            {pays.map((p, i) => (
              <tr key={`${p.mode}-${i}`}>
                <td>{PAY_LABEL[p.mode] ?? p.mode}</td>
                <td className="num">
                  <b>{plain(p.amountPaise)}</b>
                </td>
                <td className="c">
                  {p.reference ? `Ref: ${p.reference}` : "–"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="total">
        <span>Total Fees Paid</span>
        <b>{formatINR(r.totalPaise, { hideZeroPaise: true })}</b>
      </div>
      <div className="words">{rupeesInWords(r.totalPaise)}</div>
      <div className="dues">
        <span className="old">
          Old Dues:{" "}
          <b>{formatINR(r.dueAfterOldPaise ?? 0, { hideZeroPaise: true })}</b>
        </span>
        <span className="new">
          New Dues:{" "}
          <b>{formatINR(r.dueAfterNewPaise ?? 0, { hideZeroPaise: true })}</b>
        </span>
      </div>
      {(r.advanceAdjustedPaise ?? 0) > 0 && (
        <div className="dues">
          <span className="old">
            Advance adjusted:{" "}
            <b>{formatINR(r.advanceAdjustedPaise, { hideZeroPaise: true })}</b>
          </span>
        </div>
      )}
      <div className="note">
        Balance due after this receipt{" "}
        <b>{formatINR(r.dueAfterPaise ?? 0, { hideZeroPaise: true })}</b>. Fees
        once paid are non-refundable except as per school policy.
      </div>
      <div className="sign">
        <span>Depositor&apos;s Sign</span>
        <span>
          Authorised Sign
          {r.cashierName ? <small> (Cashier: {r.cashierName})</small> : null}
        </span>
      </div>
    </div>
  );
}

// Layout of the receipt, used on screen AND inside the clean print page.
// The sheet size (A4 half, two copies of 105 x 148.5 mm) is the school's existing size.
const SHEET_CSS = `
.sheet{display:flex;width:210mm;height:148.5mm;background:#fff;color:#111;font-size:7.6pt;line-height:1.2;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.copy{width:105mm;height:148.5mm;padding:4mm;box-sizing:border-box;border-right:1px dashed #666;display:flex;flex-direction:column;gap:1.3mm;overflow:hidden}
.copy:last-child{border-right:0}
.copy{position:relative}
.copy>*:not(.wm){position:relative;z-index:1}
.wm{position:absolute;inset:0;z-index:0;display:flex;align-items:center;justify-content:center;font-size:15mm;font-weight:800;letter-spacing:1mm;color:rgba(0,0,0,.08);transform:rotate(-35deg);pointer-events:none;user-select:none}
.rh{display:flex;align-items:center;gap:2mm}
.rh img{width:11mm;height:11mm;object-fit:contain;flex:none}
.rh-name{font-weight:800;font-size:8.6pt;color:#12306b;line-height:1.12}
.rh-addr{font-size:6.4pt;color:#222;line-height:1.25}
.title{display:flex;align-items:center;gap:2mm}
.title:before,.title:after{content:"";flex:1;border-top:1.2px solid #1d4ed8}
.title span{background:#0b3d91;color:#fff;font-weight:800;font-size:9pt;letter-spacing:.4px;padding:.8mm 4mm;border-radius:2.4mm}
.tags{display:flex;justify-content:space-between;align-items:center;gap:2mm;font-size:7pt}
.pill{background:#cfe3fb;color:#12306b;font-weight:800;padding:.5mm 2.4mm;border-radius:2mm}
.pill.no{background:#fff;border:1px solid #b6c4d8;color:#111;font-weight:500}
.dup{border:1.5px solid #b00;color:#b00;font-weight:700;padding:0 2mm;transform:rotate(-4deg)}
.info{display:grid;grid-template-columns:1.2fr 1fr;gap:0 2mm;border:1px solid #b6c4d8;border-radius:2mm;padding:1.2mm 2mm}
.info p{display:flex;gap:1mm;margin:.2mm 0;min-width:0}
.info i{font-style:normal;flex:none;width:12mm}
.info span,.info b{min-width:0;overflow-wrap:anywhere}
table{width:100%;border-collapse:collapse;font-size:7.4pt}
th,td{border:1px solid #333;padding:.45mm 1.2mm}
th{text-align:left;background:#bcd7f5;color:#0b1f4a}
td.c{text-align:center}
.num{text-align:right}
small{font-size:6.2pt;color:#333}
.pay{display:flex;border:1px solid #b6c4d8;background:#d6e6fa}
.pay-h{flex:none;width:15mm;display:flex;align-items:center;justify-content:center;text-align:center;font-size:7.2pt;padding:0 1mm;color:#12306b}
.pay table{flex:1;background:#fff}
.total{display:flex;justify-content:space-between;align-items:center;border:1px solid #0b3d91;background:#bcd7f5;font-size:9pt;font-weight:800;border-radius:1mm;overflow:hidden}
.total span{padding:.9mm 2mm}
.total b{background:#0b3d91;color:#fff;padding:.9mm 3mm;font-size:10.5pt}
.words{font-size:7pt;font-style:italic}
.dues{display:grid;grid-template-columns:1fr 1fr;gap:1mm;font-size:8pt;text-align:center}
.dues span{padding:1mm;border-radius:1.4mm}
.dues .old{background:#e3f4e1}
.dues .new{background:#fbe4e6}
.note{font-size:6.2pt;color:#333}
.sign{margin-top:auto;display:flex;justify-content:space-between;gap:6mm;font-size:7pt;text-align:center}
.sign span{flex:1;border-top:1px solid #333;padding-top:.8mm}
`;
// Only for the clean print page: A4 sheet with no margins, nothing else.
const PAGE_CSS = `@page{size:A4 portrait;margin:0}html,body{margin:0;background:#fff}`;

/**
 * Shows one receipt and prints it on the TOP HALF of an A4 sheet: Student copy on the left,
 * Office copy on the right. The first print right after collecting is the original; every later
 * print is stamped DUPLICATE (same number) and is written to the audit log.
 */
export function ReceiptView() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { role, canDo } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [printedOnce, setPrintedOnce] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const [printing, setPrinting] = useState(false);
  const sheetRef = useRef(null);
  const fresh = Boolean(location.state?.fresh);
  // "Print automatically after collecting": a choice this browser remembers (a conveniences only).
  const [autoPrint, setAutoPrint] = useState(() => {
    try {
      return localStorage.getItem(AUTO_PRINT_KEY) === "1";
    } catch {
      return false;
    }
  });
  const autoDone = useRef(false);

  const receipt = useQuery({
    queryKey: ["receipt", id],
    queryFn: () => api(`/api/receipts/${id}`),
  });
  async function printNow() {
    setPrinting(true);
    try {
      await printHtml({
        html: sheetRef.current.outerHTML,
        css: SHEET_CSS + PAGE_CSS,
        title: `Receipt ${receipt.data.number}`,
      });
    } catch (e) {
      notify(`Could not open the print window. ${e.message}`, "error");
    } finally {
      setPrinting(false);
    }
  }
  // The first print of a new receipt can start by itself (the ORIGINAL copy); it runs once only.
  const ready = receipt.isSuccess && receipt.data.status !== "cancelled";
  useEffect(() => {
    if (!fresh || !autoPrint || !ready || printedOnce || autoDone.current)
      return;
    autoDone.current = true;
    setPrintedOnce(true);
    void printNow();
    // printNow only reads the receipt and the sheet, both ready here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh, autoPrint, ready, printedOnce]);
  const reprint = useMutation({
    mutationFn: () => api(`/api/receipts/${id}/reprint`, { method: "POST" }),
    onSuccess: () => {
      // The DUPLICATE stamp must be in the page BEFORE it is copied for printing.
      flushSync(() => setDuplicate(true));
      void printNow();
    },
    onError: (e) =>
      notify(
        `${e.message}${e.requestId ? ` (ref ${e.requestId})` : ""}`,
        "error",
      ),
  });

  const cancelMutation = useMutation({
    mutationFn: () =>
      api(
        role === "admin"
          ? `/api/receipts/${id}/cancel`
          : `/api/receipts/${id}/cancel-request`,
        {
          method: "POST",
          body: { reason },
        },
      ),
    onSuccess: async () => {
      setCancelOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["receipt", id] });
      await queryClient.invalidateQueries({ queryKey: ["receipts"] });
      await queryClient.invalidateQueries({ queryKey: ["fees-database"] });
      await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      notify(
        role === "admin"
          ? "Receipt cancelled."
          : "Cancellation request sent for approval.",
        "success",
      );
    },
    onError: (e) =>
      notify(
        `${e.message}${e.requestId ? ` (ref ${e.requestId})` : ""}`,
        "error",
      ),
  });

  if (receipt.isPending) return <Spinner label="Loading receipt" />;
  if (receipt.isError)
    return (
      <ErrorState
        message={receipt.error.message}
        onRetry={() => receipt.refetch()}
      />
    );
  const r = receipt.data;

  const cancelled = r.status === "cancelled";
  const original = fresh && !printedOnce && !cancelled;
  const canReprint = role === "cashier" || role === "admin";
  const waHref = waLink(
    r.student.contactNo,
    receiptMessage(r, when(r.issuedAt)),
  );

  return (
    <div className="flex flex-col gap-4">
      <style>{SHEET_CSS}</style>
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            onClick={() => (fresh ? navigate("/collect-fee") : navigate(-1))}
          >
            {fresh ? "← Back to Collect Fee" : "← Back"}
          </Button>
          <h1 className="text-2xl font-semibold text-ink">
            Receipt {r.number}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {original && (
            <label className="flex min-h-10 items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                checked={autoPrint}
                onChange={(e) => {
                  setAutoPrint(e.target.checked);
                  try {
                    localStorage.setItem(
                      AUTO_PRINT_KEY,
                      e.target.checked ? "1" : "0",
                    );
                  } catch {
                    /* not remembered */
                  }
                }}
              />
              Print automatically after collecting
            </label>
          )}
          {original ? (
            <Button
              loading={printing}
              onClick={() => {
                setPrintedOnce(true);
                void printNow();
              }}
            >
              Print receipt
            </Button>
          ) : (
            canReprint && (
              <Button
                loading={reprint.isPending || printing}
                onClick={() => reprint.mutate()}
              >
                Print duplicate
              </Button>
            )
          )}
          {waHref ? (
            <a
              className="inline-flex min-h-10 items-center rounded-lg border border-line bg-surface px-4 text-sm font-medium text-ink hover:bg-app"
              href={waHref}
              target="_blank"
              rel="noreferrer"
            >
              Send on WhatsApp
            </a>
          ) : (
            <Button
              variant="secondary"
              disabled
              title="No valid mobile number saved for this student"
            >
              Send on WhatsApp
            </Button>
          )}
          {r.status === "valid" &&
            (role === "admin" || canDo("receipt.cancel.request")) && (
              <Button variant="danger" onClick={() => setCancelOpen(true)}>
                {role === "admin" ? "Cancel receipt" : "Request cancellation"}
              </Button>
            )}
          {role === "cashier" && (
            <Link
              to="/collect-fee"
              className="inline-flex min-h-10 items-center rounded-lg border border-line bg-surface px-4 text-sm font-medium text-ink hover:bg-app"
            >
              New collection
            </Link>
          )}
        </div>
      </div>
      {cancelled && (
        <div className="no-print flex items-center gap-2">
          <Badge tone="danger">Cancelled</Badge>
          <span className="text-sm text-ink-muted">
            {r.cancellation?.reason}
            {r.cancellation?.decidedByName
              ? ` (by ${r.cancellation.decidedByName})`
              : ""}
          </span>
        </div>
      )}
      {r.status === "valid" && r.rejection && (
        <div
          role="status"
          className="no-print rounded-card border border-line bg-surface p-3 text-sm"
        >
          <Badge tone="danger">Cancellation rejected</Badge>
          <p className="mt-2 text-ink">
            {r.rejection.decidedByName ? `${r.rejection.decidedByName}: ` : ""}
            {r.rejection.reason || "No reason was written."}
          </p>
          <p className="text-ink-muted">
            Your request was: {r.rejection.requestedReason}
          </p>
        </div>
      )}
      {r.status === "cancel_requested" && (
        <div className="no-print flex items-center gap-2">
          <Badge tone="warning">Cancellation requested</Badge>
          <span className="text-sm text-ink-muted">
            Waiting for approval: {r.cancellation?.reason}
          </span>
        </div>
      )}
      <p className="no-print text-sm text-ink-muted">
        {original
          ? "Print once now: this is the original receipt. Any later print is marked DUPLICATE."
          : "This receipt has been issued. Printing again marks it DUPLICATE and is recorded."}{" "}
        Choose A4 paper, margins None, scale 100%.
      </p>
      <div className="overflow-x-auto">
        <div ref={sheetRef} className="sheet border border-line">
          <Copy
            r={r}
            copyName="STUDENT COPY"
            duplicate={duplicate}
            cancelled={cancelled}
          />
          <Copy
            r={r}
            copyName="OFFICE COPY"
            duplicate={duplicate}
            cancelled={cancelled}
          />
        </div>
      </div>
      <ConfirmDialog
        open={cancelOpen}
        tone="danger"
        title={
          role === "admin" ? "Cancel this receipt?" : "Request cancellation?"
        }
        description={
          role === "admin"
            ? "The receipt stays on record, marked CANCELLED, and its payments stop counting, so those fees become payable again. This is written to the audit log."
            : "The receipt stays valid until it is approved. The reason is written to the audit log."
        }
        confirmLabel={role === "admin" ? "Cancel receipt" : "Send request"}
        requireReason
        onReasonChange={setReason}
        loading={cancelMutation.isPending}
        onConfirm={() => cancelMutation.mutate()}
        onCancel={() => setCancelOpen(false)}
      />
    </div>
  );
}
