import {
  STREAM_CLASSES,
  activeClasses,
  activeStreams,
  classLabel,
} from "@erp/shared";
import { Card, Input } from "./ui";

/**
 * Fee Structure: amounts that differ by stream in the stream classes (11th and 12th). Empty = the
 * stream pays the class amount. Once the year's fees are posted the server refuses a change.
 * `values` is a map "class|stream|head" -> rupees text, kept in the page's form state.
 */
export function StreamFeesCard({
  values,
  setValues,
  heads,
  classKeys,
  errors,
  readOnly,
}) {
  // Only classes that run streams, that the school runs and that have a class fee row above.
  const classes = activeClasses().filter(
    (c) => STREAM_CLASSES.includes(c.key) && classKeys.includes(c.key),
  );
  const streams = activeStreams();
  if (classes.length === 0 || streams.length === 0) return null;
  const columns = [
    { key: "tuition", label: "Monthly tuition (₹)" },
    { key: "admission", label: "Admission fee (₹)" },
    // Only saved heads have a key to attach an amount to.
    ...heads
      .filter((h) => h.key)
      .map((h) => ({ key: h.key, label: `${h.label} (₹)` })),
  ];
  const set = (id, v) => setValues({ ...values, [id]: v });
  return (
    <Card title="Fees by stream (11th and 12th)">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink-muted">
          Fill an amount only where a stream pays something different from the
          class fee above; leave it empty to use the class fee. These amounts
          cannot be changed after this year's fees are posted.
        </p>
        {errors.streamFees && (
          <p role="alert" className="text-sm text-danger">
            {errors.streamFees}
          </p>
        )}
        {classes.map((c) =>
          streams.map((s) => (
            <div key={`${c.key}|${s.key}`} className="flex flex-col gap-2">
              <span className="text-sm font-medium text-ink">
                {`${classLabel(c.key)} - ${s.label}`}
              </span>
              <div className="grid gap-3 sm:grid-cols-3">
                {columns.map((col) => {
                  const id = `${c.key}|${s.key}|${col.key}`;
                  return (
                    <Input
                      key={id}
                      label={`${classLabel(c.key)} ${s.label} ${col.label}`}
                      inputMode="decimal"
                      disabled={readOnly}
                      value={values[id] ?? ""}
                      error={errors[`sf_${id}`]}
                      onChange={(e) => set(id, e.target.value)}
                    />
                  );
                })}
              </div>
            </div>
          )),
        )}
      </div>
    </Card>
  );
}
