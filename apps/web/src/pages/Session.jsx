import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { formatINR } from "@erp/shared";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { YearConfirmDialog } from "../components/YearConfirmDialog";
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Spinner,
  StatCard,
  useToast,
} from "../components/ui";
import { errorText } from "../lib/rupees";
import { dateTimeText } from "../lib/dates";

const money = (p) => formatINR(p ?? 0, { hideZeroPaise: true });
const when = (d) => dateTimeText(d, "");

const STATE = {
  open: { tone: "success", label: "Open" },
  closing: { tone: "warning", label: "Closing: frozen" },
  closed: { tone: "neutral", label: "Closed" },
};
export const stateOf = (s) =>
  s.status === "closed" ? "closed" : s.closing ? "closing" : "open";

function Summary({ s }) {
  const sum = s.summary;
  if (!sum)
    return (
      <p className="text-sm text-ink-muted">
        No summary was saved for this year.
      </p>
    );
  const b = sum.balances ?? {};
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-ink-muted">
        Closed on {when(s.closedAt)} by {s.closedByName ?? "Admin"}. This year
        is read-only.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Students carried" value={String(sum.students ?? 0)} />
        <StatCard
          label="School Old Fees carried"
          value={money(sum.schoolCarryPaise)}
        />
        <StatCard
          label="Bus Old Fees carried"
          value={money(sum.transportCarryPaise)}
        />
        <StatCard
          label="Advance carried (unused)"
          value={money(sum.advanceCarryPaise ?? 0)}
        />
      </div>
      <Card>
        <h3 className="text-sm font-semibold text-ink">Balances on 31 March</h3>
        <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div className="flex justify-between">
            <dt>Cash</dt>
            <dd>{money(b.cashPaise)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>Petty cash</dt>
            <dd>{money(b.pettyPaise)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>Transport</dt>
            <dd>{money(b.transportPaise)}</dd>
          </div>
          {(b.banks ?? []).map((k) => (
            <div key={k.bankId} className="flex justify-between">
              <dt>{k.name}</dt>
              <dd>{money(k.paise)}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}

function ClosePanel({ s, canClose }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [askClose, setAskClose] = useState(false);
  const [error, setError] = useState("");
  const preview = useQuery({
    queryKey: ["session", "preview", s.fy],
    queryFn: () => api(`/api/session/preview?fy=${s.fy}`),
  });
  const close = useMutation({
    mutationFn: (v) =>
      api("/api/session/close", { method: "POST", body: { fy: s.fy, ...v } }),
    onSuccess: async () => {
      setAskClose(false);
      notify(
        `Session ${s.fy} is closed. Old Fees carried to the next year.`,
        "success",
      );
      await queryClient.invalidateQueries({ queryKey: ["session"] });
    },
    onError: async (e) => {
      setError(errorText(e));
      // A failed close leaves the year frozen: show the new state, keep the dialog for a retry.
      await queryClient.invalidateQueries({ queryKey: ["session"] });
    },
  });

  if (preview.isPending) return <Spinner />;
  if (preview.isError)
    return (
      <ErrorState
        message={preview.error.message}
        onRetry={() => void preview.refetch()}
      />
    );
  const p = preview.data;
  const failing = p.checks.filter((c) => !c.ok);
  const c = p.carry ?? {};
  return (
    <div className="flex flex-col gap-4">
      {s.closing && (
        <Card>
          <p role="alert" className="text-sm text-danger">
            The last close attempt did not finish
            {s.closing.error ? `: ${s.closing.error}` : "."} This year stays
            frozen until the close is run again.
          </p>
        </Card>
      )}
      <Card>
        <h3 className="text-sm font-semibold text-ink">
          Before closing {p.fy}
        </h3>
        <ul className="mt-2 flex flex-col gap-2">
          {p.checks.map((k) => (
            <li key={k.key} className="flex items-start gap-2 text-sm">
              <Badge tone={k.ok ? "success" : "danger"}>
                {k.ok ? "OK" : "Fix"}
              </Badge>
              <span>
                {k.label}
                {!k.ok && k.detail ? (
                  <span className="block text-xs text-ink-muted">
                    {k.detail}
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Students with dues" value={String(c.students ?? 0)} />
        <StatCard
          label="School Old Fees to carry"
          value={money(c.schoolCarryPaise)}
        />
        <StatCard
          label="Bus Old Fees to carry"
          value={money(c.transportCarryPaise)}
        />
        <StatCard
          label="Unused advance to carry"
          value={money(c.advancePaise ?? 0)}
        />
      </div>
      {canClose ? (
        <div className="flex flex-col items-start gap-2">
          <Button
            variant="danger"
            disabled={!p.ready || failing.length > 0}
            onClick={() => {
              setError("");
              setAskClose(true);
            }}
          >
            {s.closing ? "Run the close again" : `Close ${p.fy}`}
          </Button>
          {failing.length > 0 && (
            <p className="text-xs text-ink-muted">
              Fix the {failing.length} item(s) marked above to enable closing.
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm text-ink-muted">
          Only the Admin can close a session.
        </p>
      )}
      <YearConfirmDialog
        open={askClose}
        title={`Close session ${p.fy}?`}
        year={p.fy}
        confirmLabel="Close this year"
        busy={close.isPending}
        error={error}
        onConfirm={(v) => close.mutate(v)}
        onClose={() => setAskClose(false)}
      >
        <p>
          After closing, <strong>{p.fy}</strong> becomes read-only forever. It
          cannot be opened again. Unpaid amounts move to {p.toFy} as Old Fees.
        </p>
      </YearConfirmDialog>
    </div>
  );
}

export function Session() {
  const { role } = useAuth();
  const q = useQuery({
    queryKey: ["session"],
    queryFn: () => api("/api/session"),
  });
  const [picked, setPicked] = useState(null);
  const sessions = q.data?.sessions ?? [];
  const list = [...sessions].sort((a, b) => (a.fy < b.fy ? 1 : -1));
  const oldestOpen = [...sessions]
    .filter((s) => s.status !== "closed")
    .sort((a, b) => (a.fy < b.fy ? -1 : 1))[0];
  const current = list.find((s) => s.fy === picked) ?? oldestOpen ?? list[0];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold text-ink">Session</h1>
        <p className="text-sm text-ink-muted">
          Each financial year (April to March) is a session. Closing one locks
          it and carries unpaid fees to the next year.
        </p>
      </div>
      {q.isPending ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState
          message={q.error.message}
          onRetry={() => void q.refetch()}
        />
      ) : list.length === 0 ? (
        <Card>
          <p className="text-sm text-ink-muted">
            No session has been set up yet.
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
          <Card>
            <ul className="flex flex-col gap-1" aria-label="Sessions">
              {list.map((s) => {
                const st = STATE[stateOf(s)];
                return (
                  <li key={s.fy}>
                    <button
                      type="button"
                      onClick={() => setPicked(s.fy)}
                      aria-current={current?.fy === s.fy ? "true" : undefined}
                      className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm hover:bg-app ${current?.fy === s.fy ? "bg-app font-semibold" : ""}`}
                    >
                      <span>{s.fy}</span>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
          <div>
            <h2 className="mb-2 text-base font-semibold text-ink">
              Session {current.fy}
            </h2>
            {current.status === "closed" ? (
              <Summary s={current} />
            ) : (
              <ClosePanel
                key={current.fy}
                s={current}
                canClose={role === "admin"}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
