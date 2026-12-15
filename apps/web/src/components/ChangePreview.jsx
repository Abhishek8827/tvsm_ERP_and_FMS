import { paiseToRupeesString } from "@erp/shared";
import { Button, Card } from "./ui";

const rs = (p) => `₹${paiseToRupeesString(Math.abs(p))}`;
const HEADS = {
  tuition: "Tuition",
  transport: "Bus",
  admission: "Admission",
  form: "Form",
};
export const headName = (h) => HEADS[h] ?? "Extra fee";

/** Who is affected by a change of locked fees, before anything is saved. */
export function ChangePreview({ preview, onApply }) {
  const s = preview.summary;
  return (
    <Card title="What changes">
      <div className="flex flex-col gap-3 text-sm">
        <p role="status">
          {s.months === 0 ? (
            "No fee already charged changes. The new amounts apply to fees charged from now on."
          ) : (
            <>
              <strong>{s.students}</strong> student(s),{" "}
              <strong>{s.months}</strong> posted fee(s): {rs(s.upPaise)} more,{" "}
              {rs(s.downPaise)} less.
            </>
          )}
        </p>
        {preview.skippedCount > 0 && (
          <p className="text-danger">
            {preview.skippedCount} student(s) will not change, fix their class
            or village:{" "}
            {preview.skipped
              .slice(0, 5)
              .map((x) => `${x.name} (${x.reason})`)
              .join("; ")}
          </p>
        )}
        {s.months > 0 && (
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
        )}
        {s.months > preview.rowsShown && (
          <p className="text-ink-muted">
            Showing the first {preview.rowsShown}. The totals above cover all.
          </p>
        )}
        <div>
          <Button type="button" onClick={onApply}>
            Apply and lock
          </Button>
        </div>
      </div>
    </Card>
  );
}
