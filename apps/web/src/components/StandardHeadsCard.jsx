import { Card, Input } from "./ui";

const HEADS = [
  { key: "tuition", standard: "Tuition Fees" },
  { key: "transport", standard: "Transport Fees" },
  { key: "admission", standard: "Admission Fees" },
  { key: "form", standard: "Form Fees" },
];

/**
 * Fee Structure: the four standard fee heads. The Admin may change the NAME shown on screens and new
 * receipts, or switch a head off so it is not billed any more. Amounts are set in the cards above.
 * Receipts already issued keep the name they were printed with. Charges already posted stay.
 */
export function StandardHeadsCard({ settings, setSettings, errors, readOnly }) {
  const change = (key, patch) =>
    setSettings({ ...settings, [key]: { ...settings[key], ...patch } });
  return (
    <Card title="Standard fee heads (name and on/off)">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-ink-muted">
          You can change the name of a standard fee, or switch it off so it is
          not charged to anyone from now on. Fees already posted and receipts
          already issued are not changed.
        </p>
        {errors.headSettings && (
          <p role="alert" className="text-sm text-danger">
            {errors.headSettings}
          </p>
        )}
        {HEADS.map((h) => {
          const s = settings[h.key];
          return (
            <div
              key={h.key}
              className="grid items-end gap-3 sm:grid-cols-[1fr_auto]"
            >
              <Input
                label={`${h.standard} - name`}
                value={s.label}
                maxLength={30}
                disabled={readOnly}
                error={errors[`s_${h.key}`]}
                onChange={(e) => change(h.key, { label: e.target.value })}
              />
              <label className="flex items-center gap-2 pb-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={s.active}
                  disabled={readOnly}
                  onChange={(e) => change(h.key, { active: e.target.checked })}
                />
                {`${h.standard} is on`}
              </label>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
