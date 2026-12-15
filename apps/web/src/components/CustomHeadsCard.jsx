import { classLabel, monthYearLabel } from "@erp/shared";
import { Button, Card, Input, Select } from "./ui";

const RECEIPTS = [
  { value: "school", label: "School fee receipt" },
  { value: "transport", label: "Bus (transport) receipt" },
];
const MAX_HEADS = 12;

/**
 * Fee Structure: the school's own monthly fee heads (Lab fee, Computer fee...).
 * The Admin names the head, picks the receipt it goes on, and sets the monthly amount per class.
 * A saved head is never deleted (old receipts keep its name); it is switched off instead.
 * The list lives in the page's form state (`heads`); the page saves it with the rest of the chart.
 */
export function CustomHeadsCard({
  heads,
  setHeads,
  classKeys,
  periods,
  errors,
  readOnly,
}) {
  const change = (i, patch) =>
    setHeads(heads.map((h, n) => (n === i ? { ...h, ...patch } : h)));
  const setAmount = (i, classKey, value) =>
    change(i, { amounts: { ...heads[i].amounts, [classKey]: value } });
  const sameForAll = (i) => {
    const v = heads[i].allAmount ?? "";
    change(i, {
      amounts: Object.fromEntries(classKeys.map((k) => [k, v])),
    });
  };
  const add = () =>
    setHeads([
      ...heads,
      {
        label: "",
        receipt: "school",
        active: true,
        amounts: {},
        months: [],
        startFrom: "",
        allAmount: "",
      },
    ]);

  return (
    <Card title="Extra fee heads (monthly)">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink-muted">
          Add your own monthly fees, for example Lab fee or Computer fee. A head
          is billed in every fee month from the month it is added (past months
          are never charged). The amount is set class by class; a class left
          empty pays nothing for this head. Choose the receipt it is collected
          on. A saved head cannot be deleted: switch it off and old receipts
          keep its name.
        </p>
        {errors.customHeads && (
          <p role="alert" className="text-sm text-danger">
            {errors.customHeads}
          </p>
        )}
        {heads.length === 0 && (
          <p className="text-sm text-ink-muted">No extra fee heads yet.</p>
        )}
        {heads.map((h, i) => {
          const saved = Boolean(h.key);
          const name = h.label.trim() || `Head ${i + 1}`;
          return (
            <fieldset
              key={h.key ?? `new-${i}`}
              className="flex flex-col gap-3 rounded-md border border-line p-3"
            >
              <legend className="px-1 text-sm font-medium text-ink">
                {name}
                {!h.active && " (switched off)"}
              </legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Name"
                  value={h.label}
                  maxLength={30}
                  error={errors[`h${i}`]}
                  onChange={(e) => change(i, { label: e.target.value })}
                />
                <Select
                  label="Collected on"
                  value={h.receipt}
                  disabled={readOnly}
                  onChange={(e) => change(i, { receipt: e.target.value })}
                  options={RECEIPTS}
                />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium text-ink">
                  Billed in these months
                </span>
                <div className="flex flex-wrap gap-3">
                  {periods.map((p) => {
                    const ticked = h.months.length ? h.months : periods;
                    return (
                      <label
                        key={p}
                        className="flex items-center gap-1 text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={ticked.includes(p)}
                          disabled={readOnly}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...ticked, p]
                              : ticked.filter((x) => x !== p);
                            // keep at least one month ticked
                            if (next.length)
                              change(i, {
                                months: periods.filter((x) => next.includes(x)),
                              });
                          }}
                        />
                        {monthYearLabel(p)}
                      </label>
                    );
                  })}
                </div>
              </div>
              {(!saved || (h.wasActive === false && h.active)) && (
                <Select
                  label="Start billing from"
                  value={h.startFrom ?? ""}
                  disabled={readOnly}
                  onChange={(e) => change(i, { startFrom: e.target.value })}
                  options={[
                    {
                      value: "",
                      label: saved ? "Choose a month" : "This month (default)",
                    },
                    ...periods.map((p) => ({
                      value: p,
                      label: monthYearLabel(p),
                    })),
                  ]}
                />
              )}
              {saved && h.fromPeriod && (
                <p className="text-sm text-ink-muted">
                  Billed from {monthYearLabel(h.fromPeriod)}.
                  {h.receipt === "transport" &&
                    " Only students who use the bus pay it."}
                </p>
              )}
              {!saved && h.receipt === "transport" && (
                <p className="text-sm text-ink-muted">
                  Only students who use the bus will pay this head.
                </p>
              )}
              <div className="flex flex-wrap items-end gap-2">
                <Input
                  label="Same amount for every class (₹)"
                  inputMode="decimal"
                  value={h.allAmount ?? ""}
                  onChange={(e) => change(i, { allAmount: e.target.value })}
                />
                <Button
                  type="button"
                  variant="secondary"
                  disabled={readOnly || !(h.allAmount ?? "").trim()}
                  onClick={() => sameForAll(i)}
                >
                  Fill all classes
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {classKeys.map((k) => (
                  <Input
                    key={k}
                    label={classLabel(k)}
                    aria-label={`${name} amount for ${classLabel(k)}`}
                    inputMode="decimal"
                    value={h.amounts[k] ?? ""}
                    error={errors[`h${i}c${k}`]}
                    onChange={(e) => setAmount(i, k, e.target.value)}
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-4">
                {saved ? (
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={h.active}
                      disabled={readOnly}
                      onChange={(e) => change(i, { active: e.target.checked })}
                    />
                    Billing is on (untick to stop billing new months)
                  </label>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={readOnly}
                    onClick={() => setHeads(heads.filter((_, n) => n !== i))}
                  >
                    Remove this new head
                  </Button>
                )}
              </div>
            </fieldset>
          );
        })}
        {!readOnly && (
          <div>
            <Button
              type="button"
              variant="secondary"
              disabled={heads.length >= MAX_HEADS}
              onClick={add}
            >
              Add a fee head
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
