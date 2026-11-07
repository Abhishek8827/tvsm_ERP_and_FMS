import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CLASSES, formatINR } from "@erp/shared";
import { api, newIdempotencyKey } from "../api/client";
import {
  Button,
  Card,
  Input,
  Select,
  Spinner,
  useToast,
} from "../components/ui";
import { errorText, parseRupees } from "../lib/rupees";

const money = (n) => formatINR(n, { hideZeroPaise: true });
const CLASS_OPTIONS = [
  { value: "", label: "Choose class" },
  ...CLASSES.map((c) => ({ value: c.key, label: c.label })),
];
const rupees = (p) => (p > 0 ? String(p / 100) : "");

/**
 * Collect & Pay for a NEW child who is not in the system yet (no scholar number).
 * It uses the New Admissions form, so nothing is duplicated: step 1 saves the form (the system
 * gives the form number), step 2 takes the form / admission fee on it. The Admin is reminded
 * (bell + dashboard) until the child is admitted; admitting links the receipts to a student.
 * Two idempotency keys: a retry never makes a second form or a second receipt.
 */
export function WalkInCollect({ onBack }) {
  const { notify } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const formKey = useRef(newIdempotencyKey());
  const payKey = useRef(newIdempotencyKey());
  const [f, setF] = useState({
    name: "",
    classKey: "",
    fatherName: "",
    contactNo: "",
    address: "",
  });
  const [created, setCreated] = useState(null); // the saved admission form, once step 1 is done
  const [fields, setFields] = useState({});
  const [formFee, setFormFee] = useState("");
  const [admFee, setAdmFee] = useState("");
  const [useCash, setUseCash] = useState(true);
  const [useUpi, setUseUpi] = useState(false);
  const [cashAmt, setCashAmt] = useState("");
  const [bankId, setBankId] = useState("");
  const [reference, setReference] = useState("");
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const banks = useQuery({
    queryKey: ["banks", "options"],
    queryFn: () => api("/api/banks/options"),
    enabled: !!created,
  });
  const bankList = banks.data?.banks ?? [];
  const bank =
    bankId || bankList.find((b) => b.defaultForModes.includes("upi"))?.id || "";

  const detailsOk =
    f.name.trim().length >= 2 &&
    f.classKey &&
    f.contactNo.trim().length >= 10 &&
    f.address.trim().length >= 3;

  const makeForm = useMutation({
    mutationFn: () =>
      api("/api/admissions", {
        method: "POST",
        idempotencyKey: formKey.current,
        body: {
          name: f.name.trim(),
          classKey: f.classKey,
          contactNo: f.contactNo.trim(),
          address: f.address.trim(),
          ...(f.fatherName.trim() ? { fatherName: f.fatherName.trim() } : {}),
        },
      }),
    onSuccess: (a) => {
      setCreated(a);
      setFormFee(rupees(a.dues.form.leftPaise));
      setAdmFee(rupees(a.dues.admission.leftPaise));
      setFields({});
    },
    onError: (e) => {
      setFields(e.fields ?? {});
      if (e.status >= 400 && e.status < 500)
        formKey.current = newIdempotencyKey();
      notify(errorText(e), "error");
    },
  });

  const fp = parseRupees(formFee);
  const ap = parseRupees(admFee);
  const total = (fp.paise ?? 0) + (ap.paise ?? 0);
  const cp = parseRupees(cashAmt);
  // Cash only -> all cash. UPI only -> all UPI. Both -> the cashier types the cash, UPI is the rest.
  const cash = useCash ? (useUpi ? (cp.paise ?? 0) : total) : 0;
  const upi = useUpi ? total - cash : 0;
  const bothOk = !(useCash && useUpi) || (cash > 0 && upi > 0);
  const ready =
    !!created &&
    !fp.error &&
    !ap.error &&
    total > 0 &&
    (useCash || useUpi) &&
    bothOk &&
    (!useUpi || (reference.trim().length >= 4 && !!bank));

  const pay = useMutation({
    mutationFn: () =>
      api(`/api/admissions/${created.id}/receipts`, {
        method: "POST",
        idempotencyKey: payKey.current,
        body: {
          input: {
            formPaise: fp.paise || undefined,
            admissionPaise: ap.paise || undefined,
          },
          ...(useCash && !useUpi ? { mode: "cash" } : {}),
          ...(!useCash && useUpi
            ? { mode: "upi", bankId: bank, reference: reference.trim() }
            : {}),
          ...(useCash && useUpi
            ? {
                payments: [
                  { mode: "cash", amountPaise: cash },
                  {
                    mode: "upi",
                    amountPaise: upi,
                    bankId: bank,
                    reference: reference.trim(),
                  },
                ],
              }
            : {}),
        },
      }),
    onSuccess: async (out) => {
      await queryClient.invalidateQueries();
      notify(
        `Receipt ${out.receipt.number} made. The Admin will link this child.`,
        "success",
      );
      navigate(`/receipts/${out.receipt.id}`);
    },
    onError: (e) => {
      setFields(e.fields ?? {});
      if (e.status >= 400 && e.status < 500)
        payKey.current = newIdempotencyKey();
      notify(errorText(e), "error");
    },
  });

  const locked = !!created;
  return (
    <Card
      title="Collect & Pay"
      subtitle="New student, not in the system yet"
      actions={
        <Button
          variant="secondary"
          onClick={onBack}
          disabled={pay.isPending || makeForm.isPending}
        >
          Back to search
        </Button>
      }
    >
      <div className="mx-auto flex max-w-2xl flex-col gap-5">
        <section aria-label="Student details" className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-ink">Student Details</h3>
          <div className="grid grid-cols-1 items-start gap-3 min-[420px]:grid-cols-2">
            <Input
              label="Student name"
              value={f.name}
              disabled={locked}
              error={fields.name}
              onChange={set("name")}
            />
            <Input
              label="Form no."
              value={created?.formNo ?? "Auto generated"}
              disabled
              readOnly
              onChange={() => {}}
            />
            <Select
              label="Class"
              options={CLASS_OPTIONS}
              value={f.classKey}
              disabled={locked}
              error={fields.classKey}
              onChange={set("classKey")}
            />
            <Input
              label="Father's name"
              value={f.fatherName}
              disabled={locked}
              onChange={set("fatherName")}
            />
            <Input
              label="Contact no."
              inputMode="tel"
              value={f.contactNo}
              disabled={locked}
              error={fields.contactNo}
              onChange={set("contactNo")}
            />
            <Input
              label="Address"
              value={f.address}
              disabled={locked}
              error={fields.address}
              onChange={set("address")}
            />
          </div>
          <p className="text-sm text-ink-muted">
            The scholar number is given by the Admin when the child is admitted.
            Until then the receipt carries the form number.
          </p>
          {!locked && (
            <div>
              <Button
                disabled={!detailsOk}
                loading={makeForm.isPending}
                onClick={() => makeForm.mutate()}
              >
                Save details and continue
              </Button>
            </div>
          )}
        </section>

        {locked && (
          <>
            <section aria-label="Fee details" className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-ink">Fee Details</h3>
              <div className="grid grid-cols-1 items-start gap-3 min-[420px]:grid-cols-2">
                <Input
                  label="Form fee (₹)"
                  inputMode="decimal"
                  value={formFee}
                  error={fp.error ?? fields.formPaise}
                  onChange={(e) => setFormFee(e.target.value)}
                />
                <Input
                  label="Admission fee (₹)"
                  inputMode="decimal"
                  value={admFee}
                  error={ap.error ?? fields.admissionPaise}
                  onChange={(e) => setAdmFee(e.target.value)}
                />
              </div>
              <p className="rounded-xl bg-blue-200 px-4 py-3 text-2xl font-bold text-brand">
                Total to collect: {money(total)}
              </p>
            </section>
            <section aria-label="Payment mode" className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-ink">
                Payment Mode{" "}
                <span className="font-normal text-ink-muted">
                  (pick one, or both)
                </span>
              </h3>
              <div className="grid grid-cols-1 items-start gap-3 min-[420px]:grid-cols-2">
                <div className="flex flex-col gap-2 rounded-xl border border-line p-3">
                  <label className="flex items-center gap-2 text-sm font-semibold">
                    <input
                      type="checkbox"
                      checked={useCash}
                      onChange={(e) => setUseCash(e.target.checked)}
                    />
                    Cash
                  </label>
                  {useCash && useUpi && (
                    <Input
                      label="Cash amount (₹)"
                      inputMode="decimal"
                      value={cashAmt}
                      error={cp.error}
                      onChange={(e) => setCashAmt(e.target.value)}
                    />
                  )}
                </div>
                <div className="flex flex-col gap-2 rounded-xl border border-line p-3">
                  <label className="flex items-center gap-2 text-sm font-semibold">
                    <input
                      type="checkbox"
                      checked={useUpi}
                      onChange={(e) => setUseUpi(e.target.checked)}
                    />
                    UPI / QR
                  </label>
                  {useUpi && (
                    <>
                      {banks.isPending && <Spinner label="Loading banks" />}
                      <Select
                        label="Bank account"
                        options={[
                          { value: "", label: "Choose" },
                          ...bankList.map((b) => ({
                            value: b.id,
                            label: b.name,
                          })),
                        ]}
                        value={bank}
                        error={fields.bankId}
                        onChange={(e) => setBankId(e.target.value)}
                      />
                      <Input
                        label="UPI / QR reference"
                        value={reference}
                        error={fields.reference}
                        onChange={(e) => setReference(e.target.value)}
                      />
                      <p className="text-sm text-ink-muted">
                        Online amount: {money(upi)}
                      </p>
                    </>
                  )}
                </div>
              </div>
            </section>
            <Button
              disabled={!ready}
              loading={pay.isPending}
              onClick={() => pay.mutate()}
            >
              Collect {money(total)} and make receipt
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}
