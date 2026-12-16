import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import {
  classLabel,
  activeClasses,
  instalmentSchedule,
  monthYearLabel,
  todayIst,
  getFinancialYear,
  nextFy,
  prevFy,
  sessionMonths,
  paiseToRupeesString,
  rupeesToPaise,
} from "@erp/shared";
import { api } from "../api/client";
import { CustomHeadsCard } from "../components/CustomHeadsCard";
import { ChangePreview } from "../components/ChangePreview";
import { StandardHeadsCard } from "../components/StandardHeadsCard";
import { StreamFeesCard } from "../components/StreamFeesCard";
import { FeeRevisionPanel } from "../components/FeeRevisionPanel";
import { useAuth } from "../auth/AuthContext";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  Select,
  Spinner,
  useToast,
} from "../components/ui";
import { errorText } from "../lib/rupees";

/**
 * The fee chart of this year and of next year.
 * A new chart is a DRAFT (copied from last year or started blank): it bills nobody and can be
 * edited freely. Finalize locks it. A locked chart is changed only through "Change fees", which
 * shows who is affected and needs a reason.
 * Amounts are typed in rupees and sent as integer paise (rule 1).
 */
export function FeeStructure() {
  const current = getFinancialYear(new Date());
  const years = [current, nextFy(current)];
  const [fy, setFy] = useState(current);
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div role="group" aria-label="Year" className="flex gap-2">
        {years.map((y) => (
          <Button
            key={y}
            type="button"
            variant={y === fy ? "primary" : "secondary"}
            aria-pressed={y === fy}
            onClick={() => setFy(y)}
          >
            {y === current ? `This year ${y}` : `Next year ${y}`}
          </Button>
        ))}
      </div>
      <FeeYear key={fy} fy={fy} />
    </div>
  );
}

function FeeYear({ fy }) {
  const isAdmin = useAuth().role === "admin";
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [blank, setBlank] = useState(false);
  const chart = useQuery({
    queryKey: ["fee-structure", fy],
    // 404 only means "not set up yet": that is a normal state, not an error.
    queryFn: async () => {
      try {
        return await api(`/api/fee-structure/${fy}`);
      } catch (e) {
        if (e.status === 404) return null;
        throw e;
      }
    },
    retry: false,
  });
  const copy = useMutation({
    mutationFn: () =>
      api(`/api/fee-structure/${fy}/copy`, { method: "POST", body: {} }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["fee-structure"] });
      notify("Copied. Check the amounts, then finalize.", "success");
    },
    onError: (e) => notify(errorText(e), "error"),
  });

  if (chart.isPending) return <Spinner label="Loading fee structure" />;
  if (chart.isError) {
    return (
      <ErrorState
        message={chart.error.message}
        onRetry={() => chart.refetch()}
      />
    );
  }
  if (chart.data === null && !blank) {
    return (
      <EmptyState
        title={`No fee structure for ${fy} yet`}
        description={
          isAdmin
            ? `Copy the ${prevFy(fy)} fees and change what you need, or start with an empty chart.`
            : "The Admin has not finalized the fees for this year."
        }
        action={
          isAdmin && (
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => copy.mutate()} loading={copy.isPending}>
                Copy from {prevFy(fy)}
              </Button>
              <Button variant="secondary" onClick={() => setBlank(true)}>
                Start blank
              </Button>
            </div>
          )
        }
      />
    );
  }

  const data = chart.data ?? emptyChart();
  return (
    <>
      <FeeForm
        // a different saved chart = a fresh form
        key={JSON.stringify(chart.data)}
        fy={fy}
        initial={data}
        saved={!!chart.data}
      />
      {isAdmin && chart.data && !chart.data.draft && (
        <FeeRevisionPanel
          fy={fy}
          periods={instalmentSchedule(fy, data.dueDay, data.billingMonths).map(
            (i) => i.period,
          )}
        />
      )}
    </>
  );
}

const emptyChart = () => ({
  draft: true,
  classFees: activeClasses().map((c) => ({
    classKey: c.key,
    monthlyTuitionPaise: 0,
    admissionPaise: 0,
  })),
  formFeePaise: 0,
  lateFeeSchoolPaise: 0,
  lateFeeTransportPaise: 0,
  villages: [],
  dueDay: 10,
  graceDays: 10,
});

// Session order: April first, March last.
const MONTH_CHOICES = [
  [4, "Apr"],
  [5, "May"],
  [6, "Jun"],
  [7, "Jul"],
  [8, "Aug"],
  [9, "Sep"],
  [10, "Oct"],
  [11, "Nov"],
  [12, "Dec"],
  [1, "Jan"],
  [2, "Feb"],
  [3, "Mar"],
];
// Unlike sessionMonths, an empty list stays empty so the form can say "choose at least one month".
const inSessionOrder = (list) =>
  [...list].sort((a, b) => (a >= 4 ? a - 4 : a + 8) - (b >= 4 ? b - 4 : b + 8));

const STANDARD_NAMES = {
  tuition: "Tuition Fees",
  transport: "Transport Fees",
  admission: "Admission Fees",
  form: "Form Fees",
};

function toForm(d) {
  return {
    classFees: d.classFees.map((c) => ({
      classKey: c.classKey,
      tuition: paiseToRupeesString(c.monthlyTuitionPaise),
      admission: paiseToRupeesString(c.admissionPaise),
    })),
    formFee: paiseToRupeesString(d.formFeePaise),
    lateSchool: paiseToRupeesString(d.lateFeeSchoolPaise ?? 0),
    lateBus: paiseToRupeesString(d.lateFeeTransportPaise ?? 0),
    dueDay: String(d.dueDay),
    graceDays: String(d.graceDays),
    billingMonths: sessionMonths(d.billingMonths),
    villages: d.villages.map((v) => ({
      name: v.name,
      amount: paiseToRupeesString(v.monthlyPaise),
    })),
    headSettings: Object.fromEntries(
      Object.entries(STANDARD_NAMES).map(([k, name]) => [
        k,
        {
          label: d.headSettings?.[k]?.label ?? name,
          active: d.headSettings?.[k]?.active !== false,
        },
      ]),
    ),
    streamFees: Object.fromEntries(
      (d.streamFees ?? []).map((f) => [
        `${f.classKey}|${f.stream}|${f.head}`,
        paiseToRupeesString(f.paise),
      ]),
    ),
    customHeads: (d.customHeads ?? []).map((h) => ({
      key: h.key,
      label: h.label,
      receipt: h.receipt,
      active: h.active,
      fromPeriod: h.fromPeriod,
      months: h.months ?? [],
      wasActive: h.active,
      startFrom: "", // the month the Admin picks for a new head, or when switching a head on again
      allAmount: "",
      amounts: Object.fromEntries(
        h.classAmounts.map((c) => [
          c.classKey,
          paiseToRupeesString(c.monthlyPaise),
        ]),
      ),
    })),
  };
}

function FeeForm({ fy, initial, saved }) {
  // Cashier and Principal only look (the server also refuses: Admin only).
  const isAdmin = useAuth().role === "admin";
  const draft = !saved || !!initial.draft;
  const [changing, setChanging] = useState(false); // editing a locked chart
  const [preview, setPreview] = useState(null); // { body, batchId, ...server preview }
  const [confirm, setConfirm] = useState(null); // "finalize" | "apply"
  const reason = useRef("");
  const readOnly = !isAdmin || (!draft && !changing);
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [errors, setErrors] = useState({});
  const [form, setFormState] = useState(() => toForm(initial));
  const [dirty, setDirty] = useState(false);
  // The month a fee change starts from: this month unless the Admin picks another.
  const periods = instalmentSchedule(fy, form.dueDay, form.billingMonths).map(
    (i) => i.period,
  );
  const [startMonth, setStartMonth] = useState("");
  const fromPeriod =
    startMonth ||
    (periods.find((p) => p >= todayIst().slice(0, 7)) ?? periods.at(-1));
  // Any edit makes the preview stale.
  const setForm = (next) => {
    setDirty(true);
    setPreview(null);
    setFormState(next);
  };
  // Only the classes this school runs (a switched-off class that still has a fee stays visible).
  const runs = new Set(activeClasses().map((c) => c.key));
  const save = useMutation({
    mutationFn: (body) =>
      api(`/api/fee-structure/${fy}`, { method: "PUT", body }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["fee-structure"] });
      setDirty(false);
      notify("Draft saved.", "success");
    },
    onError: (e) => notify(errorText(e), "error"),
  });
  const finalize = useMutation({
    mutationFn: () =>
      api(`/api/fee-structure/${fy}/finalize`, { method: "POST", body: {} }),
    onSuccess: async () => {
      setConfirm(null);
      await queryClient.invalidateQueries();
      notify(`Fees of ${fy} are final and locked.`, "success");
    },
    onError: (e) => {
      setConfirm(null);
      notify(errorText(e), "error");
    },
  });
  const look = useMutation({
    mutationFn: (body) =>
      api(`/api/fee-structure/${fy}/change/preview`, {
        method: "POST",
        body: { chart: body, fromPeriod },
      }),
    // one id per preview: a double click or retry of Apply can never apply twice
    onSuccess: (data, body) =>
      setPreview({ ...data, body, fromPeriod, batchId: crypto.randomUUID() }),
    onError: (e) => notify(errorText(e), "error"),
  });
  const apply = useMutation({
    mutationFn: () =>
      api(`/api/fee-structure/${fy}/change/apply`, {
        method: "POST",
        body: {
          chart: preview.body,
          fromPeriod: preview.fromPeriod,
          reason: reason.current.trim(),
          batchId: preview.batchId,
          expect: {
            months: preview.summary.months,
            upPaise: preview.summary.upPaise,
            downPaise: preview.summary.downPaise,
          },
        },
      }),
    onSuccess: async (r) => {
      setConfirm(null);
      setPreview(null);
      setChanging(false);
      await queryClient.invalidateQueries();
      notify(`Fees changed. ${r.applied} posted fee(s) updated.`, "success");
    },
    onError: (e) => {
      setConfirm(null);
      if (e.code === "REVISION_CHANGED") setPreview(null);
      notify(errorText(e), "error");
    },
  });
  const cancelChange = () => {
    setFormState(toForm(initial));
    setErrors({});
    setPreview(null);
    setChanging(false);
  };

  function setRow(list, i, patch) {
    setForm((f) => ({
      ...f,
      [list]: f[list].map((r, n) => (n === i ? { ...r, ...patch } : r)),
    }));
  }

  function onSubmit(e) {
    e.preventDefault();
    const bad = {};
    const money = (key, value) => {
      try {
        return rupeesToPaise(value);
      } catch {
        bad[key] = "Enter a valid amount";
        return 0;
      }
    };
    const body = {
      classFees: form.classFees.map((c, i) => ({
        classKey: c.classKey,
        monthlyTuitionPaise: money(`t${i}`, c.tuition),
        admissionPaise: money(`a${i}`, c.admission),
      })),
      formFeePaise: money("form", form.formFee),
      lateFeeSchoolPaise: money("lateSchool", form.lateSchool),
      lateFeeTransportPaise: money("lateBus", form.lateBus),
      dueDay: Number(form.dueDay),
      graceDays: Number(form.graceDays),
      billingMonths: form.billingMonths,
      headSettings: Object.fromEntries(
        Object.entries(form.headSettings).map(([k, s]) => [
          k,
          { label: s.label.trim(), active: s.active },
        ]),
      ),
      streamFees: Object.entries(form.streamFees)
        .filter(([, text]) => text.trim() !== "")
        .map(([id, text]) => {
          const [classKey, stream, head] = id.split("|");
          return { classKey, stream, head, paise: money(`sf_${id}`, text) };
        }),
      customHeads: form.customHeads.map((h, i) => ({
        ...(h.key ? { key: h.key } : {}),
        label: h.label.trim(),
        receipt: h.receipt,
        active: h.active,
        ...(h.startFrom ? { fromPeriod: h.startFrom } : {}),
        months: h.months,
        classAmounts: form.classFees.flatMap((c) => {
          const text = (h.amounts[c.classKey] ?? "").trim();
          if (!text) return [];
          const paise = money(`h${i}c${c.classKey}`, text);
          return paise > 0
            ? [{ classKey: c.classKey, monthlyPaise: paise }]
            : [];
        }),
      })),
      villages: form.villages
        .filter((v) => v.name.trim())
        .map((v, i) => ({
          name: v.name.trim(),
          monthlyPaise: money(`v${i}`, v.amount),
        })),
    };
    if (!(body.dueDay >= 1 && body.dueDay <= 28)) bad.dueDay = "Use 1 to 28";
    if (!(body.graceDays >= 0 && body.graceDays <= 60))
      bad.graceDays = "Use 0 to 60";
    if (form.billingMonths.length === 0)
      bad.months = "Choose at least one month";
    Object.entries(form.headSettings).forEach(([k, s]) => {
      if (s.label.trim().length < 2)
        bad[`s_${k}`] = "Write a name (2 letters or more)";
    });
    form.customHeads.forEach((h, i) => {
      if (h.label.trim().length < 2)
        bad[`h${i}`] = "Write a name (2 letters or more)";
      if (h.key && h.wasActive === false && h.active && !h.startFrom)
        bad[`h${i}`] = "Choose the month this head starts from";
    });
    setErrors(bad);
    if (Object.keys(bad).length === 0) (draft ? save : look).mutate(body);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-ink">
          Fee structure {fy}{" "}
          <Badge tone={draft ? "warning" : "success"}>
            {draft ? "Draft" : "Final, locked"}
          </Badge>
        </h1>
        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            {draft && (
              <>
                <Button
                  type="submit"
                  variant="secondary"
                  loading={save.isPending}
                >
                  Save draft
                </Button>
                <Button
                  type="button"
                  disabled={!saved || dirty}
                  onClick={() => setConfirm("finalize")}
                >
                  Finalize
                </Button>
              </>
            )}
            {!draft && !changing && (
              <Button type="button" onClick={() => setChanging(true)}>
                Change fees
              </Button>
            )}
            {changing && (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={cancelChange}
                >
                  Cancel
                </Button>
                <Button type="submit" loading={look.isPending}>
                  See what changes
                </Button>
              </>
            )}
          </div>
        )}
      </div>
      <p className="text-sm text-ink-muted">
        {!isAdmin && "View only. Only the Admin can change the fee structure. "}
        {draft
          ? "A draft charges nobody. Save it, check it, then Finalize. Set next year's fees before closing this year."
          : "These fees are locked. A change starts from the month you choose; earlier months stay as billed and paid. It is recorded in the audit log."}
      </p>
      {changing && (
        <p
          role="note"
          className="rounded-card border border-line bg-surface p-3 text-sm"
        >
          A fee set to 0 or switched off does not remove amounts already charged
          (use a rebate for those). Months before the start month are not
          changed.
        </p>
      )}
      {changing && (
        <Select
          label="Apply the change from"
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
      )}
      {preview && (
        <ChangePreview preview={preview} onApply={() => setConfirm("apply")} />
      )}

      <fieldset disabled={readOnly} className="flex flex-col gap-4">
        <Card title="Class fees">
          <div className="grid grid-cols-[1fr_1fr_1fr] items-end gap-3">
            <span className="text-xs font-medium uppercase text-ink-muted">
              Class
            </span>
            <span className="text-xs font-medium uppercase text-ink-muted">
              Monthly tuition (₹)
            </span>
            <span className="text-xs font-medium uppercase text-ink-muted">
              Admission fee (₹)
            </span>
            {form.classFees.map((c, i) =>
              !runs.has(c.classKey) && !c.tuition && !c.admission ? null : (
                <FragmentRow key={c.classKey}>
                  <span className="self-center text-sm text-ink">
                    {classLabel(c.classKey)}
                  </span>
                  <Input
                    aria-label={`${classLabel(c.classKey)} monthly tuition`}
                    inputMode="decimal"
                    value={c.tuition}
                    error={errors[`t${i}`]}
                    onChange={(e) =>
                      setRow("classFees", i, { tuition: e.target.value })
                    }
                  />
                  <Input
                    aria-label={`${classLabel(c.classKey)} admission fee`}
                    inputMode="decimal"
                    value={c.admission}
                    error={errors[`a${i}`]}
                    onChange={(e) =>
                      setRow("classFees", i, { admission: e.target.value })
                    }
                  />
                </FragmentRow>
              ),
            )}
          </div>
        </Card>

        <Card title="Other fees and rules">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Form fee (₹, once)"
              inputMode="decimal"
              value={form.formFee}
              error={errors.form}
              onChange={(e) => setForm({ ...form, formFee: e.target.value })}
            />
            <Input
              label="Late fee, school (₹ per unpaid month)"
              inputMode="decimal"
              value={form.lateSchool}
              error={errors.lateSchool}
              hint="Charged for each month still unpaid after its due day. 0 = no late fee."
              onChange={(e) => setForm({ ...form, lateSchool: e.target.value })}
            />
            <Input
              label="Late fee, bus (₹ per unpaid month)"
              inputMode="decimal"
              value={form.lateBus}
              error={errors.lateBus}
              hint="Bus and school late fees are separate. On locked fees the new amount starts from the month you choose when you apply the change."
              onChange={(e) => setForm({ ...form, lateBus: e.target.value })}
            />
            <Input
              label="Due day of month"
              inputMode="numeric"
              value={form.dueDay}
              disabled
              hint="Change it in System Settings > Fee due date."
              readOnly
            />
            <Input
              label="Grace days"
              inputMode="numeric"
              value={form.graceDays}
              error={errors.graceDays}
              onChange={(e) => setForm({ ...form, graceDays: e.target.value })}
            />
          </div>
        </Card>

        <Card title="Months this school collects fees">
          <fieldset
            className="flex flex-wrap gap-2"
            aria-describedby="months-help"
          >
            <legend className="sr-only">Fee months</legend>
            {MONTH_CHOICES.map(([m, name]) => (
              <label
                key={m}
                className="flex cursor-pointer items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-sm"
              >
                <input
                  type="checkbox"
                  checked={form.billingMonths.includes(m)}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      billingMonths: inSessionOrder(
                        e.target.checked
                          ? [...f.billingMonths, m]
                          : f.billingMonths.filter((x) => x !== m),
                      ),
                    }))
                  }
                />
                {name}
              </label>
            ))}
          </fieldset>
          <p id="months-help" className="mt-2 text-sm text-ink-muted">
            Monthly fees are posted for these months only. Once fees of this
            year are posted, the months cannot be changed.
          </p>
          {errors.months && (
            <p role="alert" className="mt-1 text-sm text-danger">
              {errors.months}
            </p>
          )}
        </Card>

        <StandardHeadsCard
          settings={form.headSettings}
          setSettings={(headSettings) =>
            setForm((f) => ({ ...f, headSettings }))
          }
          errors={errors}
          readOnly={readOnly}
        />

        <StreamFeesCard
          values={form.streamFees}
          setValues={(streamFees) => setForm((f) => ({ ...f, streamFees }))}
          heads={form.customHeads}
          classKeys={form.classFees.map((c) => c.classKey)}
          errors={errors}
          readOnly={readOnly}
        />

        <CustomHeadsCard
          heads={form.customHeads}
          setHeads={(customHeads) => setForm((f) => ({ ...f, customHeads }))}
          periods={instalmentSchedule(fy, form.dueDay, form.billingMonths).map(
            (i) => i.period,
          )}
          classKeys={form.classFees.map((c) => c.classKey)}
          errors={errors}
          readOnly={readOnly}
        />

        <Card title="Bus fee by village (monthly)">
          <div className="flex flex-col gap-2">
            {form.villages.length === 0 && (
              <p className="text-sm text-ink-muted">
                No villages yet. Add one below.
              </p>
            )}
            {form.villages.map((v, i) => (
              <div
                key={i}
                className="grid grid-cols-[1fr_9rem_auto] items-start gap-2"
              >
                <Input
                  aria-label={`Village ${i + 1} name`}
                  value={v.name}
                  onChange={(e) =>
                    setRow("villages", i, { name: e.target.value })
                  }
                />
                <Input
                  aria-label={`${v.name || "Village"} monthly bus fee`}
                  inputMode="decimal"
                  value={v.amount}
                  error={errors[`v${i}`]}
                  onChange={(e) =>
                    setRow("villages", i, { amount: e.target.value })
                  }
                />
                {!readOnly && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      setForm({
                        ...form,
                        villages: form.villages.filter((_, n) => n !== i),
                      })
                    }
                  >
                    Remove
                  </Button>
                )}
              </div>
            ))}
            {!readOnly && (
              <div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    setForm({
                      ...form,
                      villages: [...form.villages, { name: "", amount: "0" }],
                    })
                  }
                >
                  Add village
                </Button>
              </div>
            )}
          </div>
        </Card>
      </fieldset>
      <ConfirmDialog
        open={confirm === "finalize"}
        title={`Finalize the ${fy} fees?`}
        description="Fees will be charged from this chart and it will be locked. Later changes need Change fees and a reason."
        confirmLabel="Finalize fees"
        loading={finalize.isPending}
        onConfirm={() => finalize.mutate()}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "apply"}
        title="Apply this fee change?"
        description="Students' dues will change as shown, from the chosen month on. Earlier months are not changed. Write at least 5 letters as the reason."
        confirmLabel="Apply and lock"
        requireReason
        onReasonChange={(v) => (reason.current = v)}
        loading={apply.isPending}
        onConfirm={() => apply.mutate()}
        onCancel={() => setConfirm(null)}
      />
    </form>
  );
}

// Lets a row of grid cells be returned from map() without an extra wrapper box.
function FragmentRow({ children }) {
  return <>{children}</>;
}
