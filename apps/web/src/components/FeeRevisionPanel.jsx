import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { monthYearLabel, paiseToRupeesString, todayIst } from "@erp/shared";
import { api } from "../api/client";
import { Button, Card, ConfirmDialog, Select, useToast } from "./ui";
import { headName } from "./ChangePreview";
import { errorText } from "../lib/rupees";

const rs = (p) => `₹${paiseToRupeesString(Math.abs(p))}`;
const signed = (p) => `${p < 0 ? "−" : "+"}${rs(p)}`;

/**
 * Admin: after the chart is saved, push the new fee onto months that are already posted.
 * Always preview first. The server recomputes and refuses if anything changed since the preview.
 */
export function FeeRevisionPanel({ fy, periods }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [preview, setPreview] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const reason = useRef("");
  const [startMonth, setStartMonth] = useState("");
  const fromPeriod =
    startMonth ||
    (periods.find((p) => p >= todayIst().slice(0, 7)) ?? periods.at(-1));
  // One id per preview: a double click or retry of "Apply" can never apply twice.
  const batchId = useRef("");

  const load = useMutation({
    mutationFn: () =>
      api(`/api/fee-structure/${fy}/revision/preview`, {
        method: "POST",
        body: { fromPeriod },
      }),
    onSuccess: (data) => {
      batchId.current = crypto.randomUUID();
      setPreview({ ...data, fromPeriod });
    },
    onError: (e) => notify(errorText(e), "error"),
  });

  const apply = useMutation({
    mutationFn: () =>
      api(`/api/fee-structure/${fy}/revision/apply`, {
        method: "POST",
        body: {
          fromPeriod: preview.fromPeriod,
          reason: reason.current.trim(),
          batchId: batchId.current,
          expect: {
            months: preview.summary.months,
            upPaise: preview.summary.upPaise,
            downPaise: preview.summary.downPaise,
          },
        },
      }),
    onSuccess: async (r) => {
      setConfirming(false);
      setPreview(null);
      await queryClient.invalidateQueries();
      notify(`Fee change applied to ${r.applied} month(s).`, "success");
    },
    onError: (e) => {
      setConfirming(false);
      if (e.code === "REVISION_CHANGED" || e.code === "NOTHING_TO_CHANGE")
        setPreview(null);
      notify(errorText(e), "error");
    },
  });

  const s = preview?.summary;
  return (
    <Card
      title="Apply fee change to posted fees"
      subtitle="Use this if posted fees do not match the locked chart (for example, an Apply that stopped half way). Receipts already issued are never touched."
    >
      <div className="flex flex-col gap-3 text-sm">
        <Select
          label="From month"
          value={fromPeriod}
          onChange={(e) => {
            setPreview(null);
            setStartMonth(e.target.value);
          }}
          options={periods.map((p) => ({
            value: p,
            label: monthYearLabel(p),
          }))}
        />
        <div>
          <Button
            variant="secondary"
            onClick={() => load.mutate()}
            loading={load.isPending}
          >
            Preview changes
          </Button>
        </div>
        {preview && s.months === 0 && (
          <p role="status" className="text-ink-muted">
            Nothing to change: every posted month from this month on already
            matches the fee chart.
          </p>
        )}
        {preview && s.months > 0 && (
          <>
            <p role="status">
              <strong>{s.students}</strong> student(s),{" "}
              <strong>{s.months}</strong> month(s):{" "}
              <span>{signed(s.upPaise)} higher</span>,{" "}
              <span>{signed(-s.downPaise)} lower</span>.
            </p>
            {preview.skippedCount > 0 && (
              <p className="text-ink-muted">
                {preview.skippedCount} student(s) skipped, fix their class or
                village first:{" "}
                {preview.skipped
                  .slice(0, 5)
                  .map((x) => `${x.name} (${x.reason})`)
                  .join("; ")}
              </p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="text-ink-muted">
                    <th className="py-1 pr-3">Student</th>
                    <th className="pr-3">Fee</th>
                    <th className="pr-3">Month</th>
                    <th className="pr-3 text-right">Was</th>
                    <th className="pr-3 text-right">Now</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((r, i) => (
                    <tr key={i} className="border-t border-line">
                      <td className="py-1 pr-3">
                        {r.name} ({r.admissionNo})
                      </td>
                      <td className="pr-3">{headName(r.head)}</td>
                      <td className="pr-3">
                        {r.period === "once" ? "One time" : r.period}
                      </td>
                      <td className="pr-3 text-right">{rs(r.previousPaise)}</td>
                      <td className="pr-3 text-right">{rs(r.newPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {s.months > preview.rowsShown && (
              <p className="text-ink-muted">
                Showing the first {preview.rowsShown} of {s.months} months. The
                totals above cover all.
              </p>
            )}
            <div>
              <Button onClick={() => setConfirming(true)}>
                Apply to {s.months} month(s)
              </Button>
            </div>
          </>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        title="Apply this fee change?"
        description="Students' dues will change as shown. This cannot be edited later; a mistake is fixed by another recorded change."
        confirmLabel="Apply change"
        requireReason
        onReasonChange={(v) => (reason.current = v)}
        loading={apply.isPending}
        onConfirm={() => apply.mutate()}
        onCancel={() => setConfirming(false)}
      />
    </Card>
  );
}
