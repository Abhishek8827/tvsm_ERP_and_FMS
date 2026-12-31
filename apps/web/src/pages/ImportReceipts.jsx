import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { formatINR } from "@erp/shared";
import { api } from "../api/client";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  StatCard,
  useToast,
} from "../components/ui";
import { errorText } from "../lib/rupees";

const KINDS = {
  school: {
    title: "Import School Receipts",
    columns:
      "RECEIPT NO, DATE, SCH. NO., FORM NO., FORM FEES, ADMISSION FEES, SCHOOL FEES, OLD FEES, T.C. / OTHER, MODE, TOTAL RECEIVED",
  },
  transport: {
    title: "Import Transport Receipts",
    columns:
      "RECEIPT NO, DATE, SCH. NO., FORM NO., NEW FEES, OLD FEES, PAYMENT MODE, TOTAL RECEIVED",
  },
};

/**
 * Admin: bring in OLD receipts (paper / Excel, before this system) for the current session.
 * "Check file" saves nothing and lists every problem row. "Import" saves the good receipts; a
 * receipt that was imported before is skipped, so the same file can be sent again safely.
 */
export function ImportReceipts() {
  const { kind: kindParam } = useParams();
  const kind = KINDS[kindParam] ? kindParam : "school";
  const info = KINDS[kind];
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [file, setFile] = useState(null);
  const [result, setResult] = useState(null);
  const [ask, setAsk] = useState(false);
  const inputRef = useRef(null);

  const send = useMutation({
    mutationFn: ({ commit }) =>
      api(`/api/receipt-import?kind=${kind}&commit=${commit}`, {
        method: "POST",
        file,
      }),
    onSuccess: async (res) => {
      setResult(res);
      setAsk(false);
      if (res.committed) {
        await queryClient.invalidateQueries();
        notify(`${res.created} receipt(s) imported.`, "success");
      }
    },
    onError: (e) => {
      setAsk(false);
      notify(errorText(e), "error");
    },
  });

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-ink">{info.title}</h1>
        <Link
          className="text-sm text-brand-ink hover:underline"
          to="/data-import"
        >
          ← Data import
        </Link>
      </div>

      <Card title="1. What the file needs">
        <p className="text-sm text-ink-muted">
          Your own receipt sheet works as it is (if the Excel holds both school
          and transport sheets, the right one is picked). Columns used:{" "}
          {info.columns}. The student is found by SCH. NO. only; names are not
          read. Each receipt keeps its old number (shown as IMP-
          {kind === "school" ? "S" : "T"}-number) and its money is taken from
          the student&apos;s oldest unpaid months. ONLINE money goes to the IDFC
          bank account; to use another bank, write that bank&apos;s name (as in
          Bank &amp; Cash) in MODE. A receipt dated before 1 April with MODE
          left empty only credits the student; it is not counted as cash or bank
          money again. Cancelled (CN) receipts are listed, not imported.
        </p>
      </Card>

      <Card title="2. Choose your file">
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx"
            aria-label="Excel file"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setResult(null);
              send.reset();
            }}
            className="text-sm"
          />
          <Button
            loading={send.isPending && send.variables?.commit === "false"}
            disabled={!file || send.isPending}
            onClick={() => send.mutate({ commit: "false" })}
          >
            Check file
          </Button>
        </div>
      </Card>

      {result && (
        <Card
          title={
            result.committed
              ? "Import finished"
              : "Check result (nothing saved yet)"
          }
        >
          <div className="grid gap-3 sm:grid-cols-4">
            <StatCard label="Receipts in file" value={result.receiptsInFile} />
            <StatCard
              label={result.committed ? "Imported" : "Ready to import"}
              value={result.committed ? result.created : result.ready}
              caption={formatINR(result.totalPaise, { hideZeroPaise: true })}
            />
            <StatCard label="Already imported" value={result.alreadyImported} />
            <StatCard label="Problems" value={result.errorCount} />
          </div>

          {result.notices.map((n) => (
            <p key={n} role="alert" className="mt-3 text-sm text-danger">
              {n}
            </p>
          ))}
          {result.cancelled.length > 0 && (
            <p className="mt-3 text-sm text-ink-muted">
              Cancelled receipts, not imported: {result.cancelled.join(", ")}.
            </p>
          )}

          {result.errors.length > 0 && (
            <div className="mt-4 overflow-x-auto rounded-card border border-line">
              <table className="w-full text-left text-sm">
                <thead className="bg-app text-xs text-ink-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">Excel row</th>
                    <th className="px-4 py-3 font-medium">Problem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {result.errors.map((e) => (
                    <tr key={`${e.row}-${e.message}`}>
                      <td className="px-4 py-3">{e.row}</td>
                      <td className="px-4 py-3">{e.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {result.errorCount > result.errors.length && (
            <p className="mt-2 text-xs text-ink-muted">
              Showing the first {result.errors.length} problems.
            </p>
          )}

          {!result.committed && result.ready === 0 && (
            <div className="mt-4">
              <EmptyState
                title="Nothing to import"
                description={
                  result.alreadyImported > 0
                    ? "These receipts are already imported."
                    : "Fix the rows above in Excel and choose the file again."
                }
              />
            </div>
          )}
          {!result.committed && result.ready > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button disabled={send.isPending} onClick={() => setAsk(true)}>
                Import {result.ready} receipts
              </Button>
              {result.errorCount > 0 && (
                <Badge tone="warning">
                  {result.errorCount} problems will be left out
                </Badge>
              )}
            </div>
          )}
          {result.committed && result.errorCount > 0 && (
            <p className="mt-3 text-sm text-ink-muted">
              The receipts with a problem were not saved. Fix them in Excel and
              send the same file again: receipts already imported are skipped.
            </p>
          )}
        </Card>
      )}

      <ConfirmDialog
        open={ask}
        title={`Import ${result?.ready ?? 0} receipts?`}
        description={`Totalling ${formatINR(result?.totalPaise ?? 0, { hideZeroPaise: true })}. Receipts cannot be edited after this; a mistake can be fixed only by cancelling the receipt on the day it was issued.`}
        confirmLabel="Import receipts"
        loading={send.isPending}
        onConfirm={() => send.mutate({ commit: "true" })}
        onCancel={() => setAsk(false)}
      />
    </div>
  );
}
