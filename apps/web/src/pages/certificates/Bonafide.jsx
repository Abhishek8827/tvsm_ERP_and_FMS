import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { classLabel, dMonY, getFinancialYear } from "@erp/shared";
import { api, newIdempotencyKey } from "../../api/client";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  FilterBar,
  Input,
  Pagination,
  Table,
  useToast,
} from "../../components/ui";
import { CERT_CSS, bonafideHtml } from "../../lib/certificateHtml";
import { printHtml } from "../../lib/printHtml";
import { errorText, todayInput } from "../../lib/rupees";
import { PreviewDialog, askAndApprove, notifyIssued } from "./shared";

export function BonafideForm({ student, onSent, onBack }) {
  const { notify } = useToast();
  const keyRef = useRef(newIdempotencyKey());
  const [purpose, setPurpose] = useState("");
  const [academicYear, setAcademicYear] = useState(
    getFinancialYear(new Date()),
  );
  const [dateOfIssue, setDateOfIssue] = useState(todayInput());
  const [errors, setErrors] = useState({});
  const ask = useMutation({
    mutationFn: () =>
      askAndApprove(
        api("/api/certificate-requests/bonafide", {
          method: "POST",
          body: {
            studentId: student.id,
            purpose: purpose.trim(),
            academicYear,
            dateOfIssue,
          },
          idempotencyKey: keyRef.current,
        }),
      ),
    onSuccess: (r) => {
      notifyIssued(notify, r);
      onSent(r);
    },
    onError: (e) => {
      setErrors(e.fields ?? {});
      notify(errorText(e), "error");
      if (e.status >= 400 && e.status < 500)
        keyRef.current = newIdempotencyKey();
    },
  });
  const submit = (e) => {
    e.preventDefault();
    const local = {};
    if (purpose.trim().length < 2) local.purpose = "Write the purpose";
    if (!/^\d{4}-\d{2}$/.test(academicYear))
      local.academicYear = "Use a year like 2026-27";
    setErrors(local);
    if (Object.keys(local).length === 0) ask.mutate();
  };
  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex max-w-3xl flex-col gap-4"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-ink">
          Bonafide Certificate request
        </h2>
        <Button variant="secondary" onClick={onBack}>
          Choose another student
        </Button>
      </div>
      <Card title="Student">
        <p>
          <b>{student.name}</b>{" "}
          <span className="text-ink-muted">· Sch. {student.admissionNo}</span>
          <span className="text-ink-muted">
            {" "}
            · {classLabel(student.classKey)}
            {student.section ? ` - ${student.section}` : ""}
          </span>
        </p>
      </Card>
      <Card title="Details">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Purpose"
            required
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            error={errors.purpose}
            placeholder="Passport application"
          />
          <Input
            label="Academic year"
            value={academicYear}
            onChange={(e) => setAcademicYear(e.target.value)}
            error={errors.academicYear}
          />
          <Input
            label="Date of issue"
            type="date"
            value={dateOfIssue}
            onChange={(e) => setDateOfIssue(e.target.value)}
            error={errors.dateOfIssue}
          />
        </div>
        <p className="mt-3 text-sm text-ink-muted">
          Dues are not checked for a Bonafide. The number is given when you
          press the button.
        </p>
      </Card>
      <div>
        <Button type="submit" loading={ask.isPending}>
          Issue certificate
        </Button>
      </div>
    </form>
  );
}

/** Issued Bonafide certificates: look, print (original first, then duplicates). */
export function BonafideIssued({ isAdmin, initialQ = "" }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [q, setQ] = useState(initialQ);
  const [view, setView] = useState(null);
  const [printing, setPrinting] = useState(false);
  const [cancelFor, setCancelFor] = useState(null);
  const [cancelReason, setCancelReason] = useState("");
  const list = useQuery({
    queryKey: ["bonafide-list", page, pageSize, q],
    queryFn: () =>
      api(
        `/api/bonafide?page=${page}&pageSize=${pageSize}&q=${encodeURIComponent(q)}`,
      ),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["bonafide-list"] });
  const doPrint = async (b, copyNo) => {
    setPrinting(true);
    try {
      await printHtml({
        html: bonafideHtml(b, { copyNo }),
        css: CERT_CSS,
        title: `Bonafide ${b.number}`,
      });
    } catch (e) {
      notify(errorText(e), "error");
    } finally {
      setPrinting(false);
    }
  };
  const print = useMutation({
    mutationFn: (id) => api(`/api/bonafide/${id}/print`, { method: "POST" }),
    onSuccess: async (b) => {
      await refresh();
      await doPrint(b, b.copyNo);
    },
    onError: (e) => notify(errorText(e), "error"),
  });

  const cancel = useMutation({
    mutationFn: () =>
      api(`/api/bonafide/${cancelFor.id}/cancel`, {
        method: "POST",
        body: { reason: cancelReason.trim() },
      }),
    onSuccess: async () => {
      notify(
        "Bonafide certificate cancelled. Its number stays used.",
        "success",
      );
      setCancelFor(null);
      setCancelReason("");
      setView(null);
      await refresh();
    },
    onError: (e) => notify(errorText(e), "error"),
  });

  const columns = [
    { key: "no", header: "Number", render: (r) => <b>{r.number}</b> },
    {
      key: "student",
      header: "Student",
      render: (r) => (
        <span>
          {r.snapshot.name}{" "}
          <span className="text-ink-muted">
            · Sch. {r.snapshot.admissionNo}
          </span>
        </span>
      ),
    },
    { key: "purpose", header: "Purpose", render: (r) => r.purpose },
    { key: "date", header: "Issued", render: (r) => dMonY(r.dateOfIssue) },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <span className="flex flex-wrap gap-1">
          {r.status === "cancelled" && <Badge tone="danger">Cancelled</Badge>}
          {r.status === "issued" && !r.originalPrinted && (
            <Badge tone="info">Not printed yet</Badge>
          )}
          {r.duplicateCount > 0 && (
            <Badge>{r.duplicateCount} duplicate(s)</Badge>
          )}
        </span>
      ),
    },
    {
      key: "act",
      header: "",
      render: (r) => (
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={() => setView(r)}>
            View
          </Button>
          {isAdmin && r.status === "issued" && (
            <>
              <Button
                variant={r.originalPrinted ? "secondary" : "primary"}
                loading={print.isPending && print.variables === r.id}
                onClick={() => print.mutate(r.id)}
              >
                {r.originalPrinted ? "Print duplicate" : "Print original"}
              </Button>
              <Button variant="danger" onClick={() => setCancelFor(r)}>
                Cancel
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <FilterBar>
        <Input
          label="Search issued Bonafide"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Name or Sch. no."
        />
      </FilterBar>
      <Table
        columns={columns}
        rows={list.data?.rows}
        rowKey={(r) => r.id}
        loading={list.isLoading}
        error={list.isError ? errorText(list.error) : null}
        onRetry={() => list.refetch()}
        emptyTitle="No Bonafide certificates issued yet"
        emptyDescription="A certificate appears here after it is issued."
      />
      {list.data && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={list.data.total}
          onPageChange={setPage}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
        />
      )}
      <PreviewDialog
        open={Boolean(view)}
        title={view ? `Bonafide ${view.number}` : ""}
        html={view ? bonafideHtml(view) : ""}
        canPrint={isAdmin && view?.status === "issued"}
        printing={printing || print.isPending}
        onPrint={() => print.mutate(view.id)}
        onClose={() => setView(null)}
        extra={
          view?.status === "cancelled" ? (
            <Badge tone="danger">Cancelled: {view.cancelReason}</Badge>
          ) : null
        }
      />
      <ConfirmDialog
        open={Boolean(cancelFor)}
        title={cancelFor ? `Cancel Bonafide ${cancelFor.number}?` : ""}
        description="The number stays used (it is never given again). A cancelled Bonafide cannot be printed."
        confirmLabel="Cancel this Bonafide"
        tone="danger"
        requireReason
        onReasonChange={setCancelReason}
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate()}
        onCancel={() => setCancelFor(null)}
      />
    </div>
  );
}
