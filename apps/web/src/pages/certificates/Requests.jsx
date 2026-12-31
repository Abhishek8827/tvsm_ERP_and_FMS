import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { dmy } from "@erp/shared";
import { api } from "../../api/client";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  FilterBar,
  Input,
  Pagination,
  Select,
  Table,
  useToast,
} from "../../components/ui";
import { bonafideHtml, tcHtml } from "../../lib/certificateHtml";
import { errorText } from "../../lib/rupees";
import { useDebouncedValue } from "../../lib/useDebouncedValue";
import { PreviewDialog, StudentPicker, money } from "./shared";

const REQUEST_STATUS = {
  pending: ["warning", "Waiting"],
  approved: ["success", "Approved"],
  rejected: ["danger", "Rejected"],
};

export function RequestsPanel({ kind, isAdmin, onPick, onGoIssued }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [view, setView] = useState(null);
  const [rejectFor, setRejectFor] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const dq = useDebouncedValue(q);
  const label = kind === "tc" ? "Transfer Certificate" : "Bonafide";

  const list = useQuery({
    queryKey: ["cert-requests", kind, page, pageSize, dq, status],
    queryFn: () =>
      api(
        `/api/certificate-requests?kind=${kind}&page=${page}&pageSize=${pageSize}&q=${encodeURIComponent(dq)}${status ? `&status=${status}` : ""}`,
      ),
    refetchInterval: (query) =>
      query.state.status === "error" ? false : 30_000,
  });
  const refreshAll = async () => {
    await qc.invalidateQueries({ queryKey: ["cert-requests"] });
    await qc.invalidateQueries({ queryKey: ["tc-list"] });
    await qc.invalidateQueries({ queryKey: ["bonafide-list"] });
    await qc.invalidateQueries({ queryKey: ["students"] });
  };
  const approve = useMutation({
    mutationFn: (id) =>
      api(`/api/certificate-requests/${id}/approve`, { method: "POST" }),
    onSuccess: async (r) => {
      notify(
        `Approved. ${kind === "tc" ? `Sl. No. ${r.certificateNumber}` : r.certificateNumber} is ready for the Admin to print.`,
        "success",
      );
      setView(null);
      await refreshAll();
    },
    onError: (e) => notify(errorText(e), "error"),
  });
  const reject = useMutation({
    mutationFn: () =>
      api(`/api/certificate-requests/${rejectFor.id}/reject`, {
        method: "POST",
        body: { reason: rejectReason.trim() },
      }),
    onSuccess: async () => {
      notify("Request rejected. No number was used.", "success");
      setRejectFor(null);
      setView(null);
      await refreshAll();
    },
    onError: (e) => notify(errorText(e), "error"),
  });

  const columns = [
    {
      key: "student",
      header: "Student",
      render: (r) => (
        <span>
          {r.studentName}{" "}
          <span className="text-ink-muted">· Sch. {r.admissionNo}</span>
        </span>
      ),
    },
    {
      key: "what",
      header: kind === "tc" ? "Reason" : "Purpose",
      render: (r) =>
        kind === "tc" ? r.preview.entered.reason : r.preview.purpose,
    },
    {
      key: "asked",
      header: "Asked by",
      render: (r) => (
        <span>
          {r.requestedByName ?? "-"}{" "}
          <span className="text-ink-muted">
            · {dmy(String(r.createdAt).slice(0, 10))}
          </span>
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <div className="flex flex-col gap-1">
          <span className="flex flex-wrap gap-1">
            <Badge tone={REQUEST_STATUS[r.status][0]}>
              {REQUEST_STATUS[r.status][1]}
              {r.status === "approved" && r.certificateNumber
                ? ` · ${r.certificateNumber}`
                : ""}
            </Badge>
            {r.duesOverride && <Badge tone="warning">Dues pending</Badge>}
          </span>
          {r.status === "rejected" && (
            <span className="text-xs text-ink-muted">
              Reason: {r.rejectReason}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "act",
      header: "",
      render: (r) => (
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant={
              isAdmin && r.status === "pending" ? "primary" : "secondary"
            }
            onClick={() => setView(r)}
          >
            {isAdmin && r.status === "pending" ? "Review" : "View"}
          </Button>
          {isAdmin && r.status === "approved" && (
            <Button onClick={() => onGoIssued(r.admissionNo)}>Print</Button>
          )}
        </div>
      ),
    },
  ];

  const html = view
    ? kind === "tc"
      ? tcHtml({ ...view.preview, slNo: null, status: "issued" })
      : bonafideHtml({ ...view.preview, number: null })
    : "";
  const canDecide = isAdmin && view?.status === "pending";

  return (
    <div className="flex flex-col gap-4">
      {isAdmin && (
        <Card title={`Ask for a new ${label}`}>
          <StudentPicker onPick={onPick} onlyActive={kind === "bonafide"} />
        </Card>
      )}
      <FilterBar>
        <Input
          label="Search requests"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Name or Sch. no."
        />
        <Select
          label="Status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          options={[
            { value: "", label: "All" },
            { value: "pending", label: "Waiting" },
            { value: "approved", label: "Approved" },
            { value: "rejected", label: "Rejected" },
          ]}
        />
      </FilterBar>
      <Table
        columns={columns}
        rows={list.data?.rows}
        rowKey={(r) => r.id}
        loading={list.isLoading}
        error={list.isError ? errorText(list.error) : null}
        onRetry={() => list.refetch()}
        emptyTitle={`No ${label} requests yet`}
        emptyDescription={
          isAdmin
            ? "Search for a student above to make the first request."
            : undefined
        }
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
        title={view ? `${label} request: ${view.studentName}` : ""}
        html={html}
        canPrint={false}
        footer={null}
        onClose={() => setView(null)}
        notice={
          view?.duesOverride ? (
            <div
              role="alert"
              className="rounded-card border border-danger/30 bg-danger-soft p-3 text-sm"
            >
              <b className="text-danger">
                Fees are pending: {money(view.duesOverride.duePaise)}.
              </b>{" "}
              Admin's reason: {view.duesOverride.reason}
            </div>
          ) : view?.status === "rejected" ? (
            <div
              role="alert"
              className="rounded-card border border-danger/30 bg-danger-soft p-3 text-sm text-danger"
            >
              Rejected by {view.decidedByName}: {view.rejectReason}
            </div>
          ) : null
        }
        extra={
          canDecide ? (
            <>
              <Button
                loading={approve.isPending}
                disabled={reject.isPending}
                onClick={() => approve.mutate(view.id)}
              >
                Approve
              </Button>
              <Button
                variant="danger"
                disabled={approve.isPending}
                onClick={() => {
                  setRejectReason("");
                  setRejectFor(view);
                }}
              >
                Reject
              </Button>
            </>
          ) : view ? (
            <Badge tone={REQUEST_STATUS[view.status][0]}>
              {REQUEST_STATUS[view.status][1]}
            </Badge>
          ) : null
        }
      />
      <ConfirmDialog
        open={Boolean(rejectFor)}
        title={
          rejectFor
            ? `Reject the ${label} request for ${rejectFor.studentName}?`
            : ""
        }
        description="No number is used. The Admin sees your reason and can send a new request."
        confirmLabel="Reject request"
        tone="danger"
        requireReason
        onReasonChange={setRejectReason}
        loading={reject.isPending}
        onConfirm={() => reject.mutate()}
        onCancel={() => setRejectFor(null)}
      />
    </div>
  );
}
