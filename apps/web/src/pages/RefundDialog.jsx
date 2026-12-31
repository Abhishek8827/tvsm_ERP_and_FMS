import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { formatINR } from "@erp/shared";
import { api, newIdempotencyKey } from "../api/client";
import { errorText, parseRupees, todayInput } from "../lib/rupees";
import { Button, Dialog, Input, Select, useToast } from "../components/ui";

const money = (p) => formatINR(p ?? 0, { hideZeroPaise: true });

/** "Refund received": the payee gave back money from one payment. Replaces reversing a payment. */
export function RefundDialog({ voucher, payment, open, onClose }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const banks = useQuery({
    queryKey: ["banks", "options"],
    queryFn: () => api("/api/banks/options"),
    enabled: open,
  });
  const key = useRef(newIdempotencyKey());
  const left = payment.amountPaise - (payment.refundedPaise ?? 0);
  const [f, setF] = useState({
    date: todayInput(),
    amount: "",
    mode: payment.mode,
    bankId: "",
    reason: "",
    returnedBy: "",
  });
  const [errors, setErrors] = useState({});
  const set = (patch) => setF((p) => ({ ...p, ...patch }));
  const amount = parseRupees(f.amount);
  const list = banks.data?.banks ?? [];
  const save = useMutation({
    mutationFn: () =>
      api(`/api/vouchers/${voucher.id}/payments/${payment.id}/refunds`, {
        method: "POST",
        idempotencyKey: key.current,
        body: {
          date: f.date,
          amountPaise: amount.paise,
          mode: f.mode,
          bankId: f.mode === "bank" ? f.bankId : undefined,
          reason: f.reason.trim(),
          returnedBy: f.returnedBy.trim() || undefined,
        },
      }),
    onSuccess: async () => {
      key.current = newIdempotencyKey();
      await queryClient.invalidateQueries({
        queryKey: ["voucher", voucher.id],
      });
      await queryClient.invalidateQueries({ queryKey: ["vouchers"] });
      await queryClient.invalidateQueries({ queryKey: ["expense-payments"] });
      await queryClient.invalidateQueries({ queryKey: ["money"] });
      notify("Refund recorded.", "success");
      onClose();
    },
    onError: (e) => {
      setErrors(e.fields ?? {});
      if (e.status >= 400 && e.status < 500) key.current = newIdempotencyKey();
      notify(errorText(e), "error");
    },
  });
  const ready =
    amount.paise > 0 &&
    !amount.error &&
    f.reason.trim().length >= 3 &&
    (f.mode === "cash" || f.bankId);
  return (
    <Dialog
      fullOnPhone
      open={open}
      title={`Refund received on ${voucher.number}`}
      onClose={onClose}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={save.isPending}
          >
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            disabled={!ready}
            onClick={() => save.mutate()}
          >
            Record refund
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-ink-muted">
          Payment of <b>{money(payment.amountPaise)}</b> on {payment.date}. Can
          still be refunded: <b>{money(left)}</b>. The money comes back into the
          account you choose below.
        </p>
        <Input
          label="Refund date"
          type="date"
          min={payment.date}
          max={todayInput()}
          value={f.date}
          error={errors.date}
          onChange={(e) => set({ date: e.target.value })}
        />
        <Input
          label="Amount (₹)"
          inputMode="decimal"
          value={f.amount}
          error={amount.error ?? errors.amountPaise}
          onChange={(e) => set({ amount: e.target.value })}
        />
        <Select
          label="Money received into"
          value={f.mode}
          onChange={(e) => set({ mode: e.target.value })}
          options={[
            { value: "bank", label: "Bank account (online)" },
            { value: "cash", label: "Cash in hand" },
          ]}
        />
        {f.mode === "bank" && (
          <Select
            label="Bank account"
            value={f.bankId}
            error={errors.bankId}
            onChange={(e) => set({ bankId: e.target.value })}
            options={[
              {
                value: "",
                label: list.length ? "Choose a bank" : "No bank account yet",
              },
              ...list.map((b) => ({
                value: b.id,
                label: `${b.name}${b.last4 ? ` ••••${b.last4}` : ""}`,
              })),
            ]}
          />
        )}
        <Input
          label="Why did the money come back?"
          value={f.reason}
          error={errors.reason}
          onChange={(e) => set({ reason: e.target.value })}
        />
        <Input
          label="Returned by (optional)"
          value={f.returnedBy}
          onChange={(e) => set({ returnedBy: e.target.value })}
        />
      </div>
    </Dialog>
  );
}
