import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { CLASSES, TC_CONDUCT, TC_REASONS, classLabel, dmy } from "@erp/shared";
import { api, newIdempotencyKey } from "../../api/client";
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
import { CERT_CSS, tcHtml } from "../../lib/certificateHtml";
import { printHtml } from "../../lib/printHtml";
import { tcMessage, waLink } from "../../lib/whatsapp";
import { errorText } from "../../lib/rupees";
import { useDebouncedValue } from "../../lib/useDebouncedValue";
import {
  PreviewDialog,
  askAndApprove,
  money,
  notifyIssued,
  slText,
} from "./shared";

const TC_STATUS = {
  issued: ["success", "Issued"],
  cancelled: ["danger", "Cancelled"],
};

export function TcForm({ draft, student, onSent, onBack }) {
  const { notify } = useToast();
  const keyRef = useRef(newIdempotencyKey());
  const d = draft.defaults;
  const missingKeys = draft.missing.map((m) => m.key);
  const [f, setF] = useState({
    nationality: draft.snapshot.nationality || "Indian",
    firstAdmissionDate: draft.snapshot.firstAdmissionDate ?? "",
    firstAdmissionClass: "",
    pen: draft.pen,
    aparId: draft.aparId,
    fatherName: "",
    motherName: "",
    category: "",
    dateOfBirth: "",
    bookNo: draft.bookNo,
    lastExam: "",
    failedInSameClass: "No",
    subjects: "",
    qualifiedForPromotion: d.qualifiedForPromotion,
    workingDays: "",
    daysPresent: "",
    ncc: d.ncc,
    games: d.games,
    conduct: "Good",
    dateOfApplication: d.dateOfApplication,
    dateOfIssue: d.dateOfIssue,
    reason: "Parent Request",
    reasonNote: "",
    remarks: d.remarks,
    duesOverrideReason: "",
  });
  const [errors, setErrors] = useState({});
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  const due = draft.pendingPaise;

  const issue = useMutation({
    mutationFn: () => {
      const body = {
        studentId: student.id,
        bookNo: f.bookNo.trim(),
        lastExam: f.lastExam.trim(),
        failedInSameClass: f.failedInSameClass.trim(),
        subjects: f.subjects.trim(),
        qualifiedForPromotion: f.qualifiedForPromotion.trim(),
        workingDays: Number(f.workingDays),
        daysPresent: Number(f.daysPresent),
        ncc: f.ncc.trim() || "Not applicable",
        games: f.games.trim() || "Not applicable",
        conduct: f.conduct,
        dateOfApplication: f.dateOfApplication,
        dateOfIssue: f.dateOfIssue,
        reason: f.reason,
        remarks: f.remarks.trim() || "None",
      };
      if (f.reasonNote.trim()) body.reasonNote = f.reasonNote.trim();
      if (due > 0) body.duesOverrideReason = f.duesOverrideReason.trim();
      for (const k of [
        "fatherName",
        "motherName",
        "category",
        "dateOfBirth",
        "nationality",
        "firstAdmissionDate",
        "firstAdmissionClass",
        "pen",
        "aparId",
      ])
        if (String(f[k] ?? "").trim()) body[k] = String(f[k]).trim();
      return askAndApprove(
        api("/api/certificate-requests/tc", {
          method: "POST",
          body,
          idempotencyKey: keyRef.current,
        }),
      );
    },
    onSuccess: (r) => {
      notifyIssued(notify, r);
      onSent(r);
    },
    onError: (e) => {
      setErrors(e.fields ?? {});
      notify(errorText(e), "error");
      // A refusal (4xx) needs a fresh key after the Admin fixes it; a network failure keeps it.
      if (e.status >= 400 && e.status < 500)
        keyRef.current = newIdempotencyKey();
    },
  });

  const submit = (e) => {
    e.preventDefault();
    const local = {};
    const need = (k, label) =>
      !String(f[k] ?? "").trim() && (local[k] = `${label} is required`);
    need("lastExam", "Last exam and result");
    need("failedInSameClass", "This answer");
    need("subjects", "Subjects studied");
    need("qualifiedForPromotion", "Promotion");
    need("workingDays", "Working days");
    need("daysPresent", "Days present");
    need("bookNo", "Book No.");
    for (const m of draft.missing) need(m.key, m.label);
    if (due > 0 && f.duesOverrideReason.trim().length < 3)
      local.duesOverrideReason = "Write the reason (at least 3 letters)";
    if (Number(f.daysPresent) > Number(f.workingDays))
      local.daysPresent = "Days present cannot be more than working days";
    setErrors(local);
    if (Object.keys(local).length === 0) issue.mutate();
  };
  const err = (k) => errors[k];
  const s = draft.snapshot;
  const cls = `${classLabel(student.classKey)}${student.section ? ` - ${student.section}` : ""}`;

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Card title="From the school records (fields 1-8, 13, 14)">
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {[
            ["Name", s.name],
            ["Mother's name", s.motherName || "—"],
            ["Father's name", s.fatherName || "—"],
            ["Date of birth", s.dob ? `${dmy(s.dob)} · ${s.dobInWords}` : "—"],
            ["Category", s.category || "—"],
            [
              "Last class",
              `${s.lastClassInWords}${s.section ? ` - ${s.section}` : ""} (${cls})`,
            ],
            ["Dues paid up to", s.duesPaidUpto],
            ["Fee concession", s.feeConcession],
          ].map(([k, v]) => (
            <div key={k} className="flex gap-2">
              <dt className="w-36 shrink-0 text-ink-muted">{k}</dt>
              <dd className="text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>

      {due > 0 ? (
        <div
          role="alert"
          className="rounded-card border border-red-200 bg-red-50 p-4 text-sm"
        >
          <p className="font-medium text-danger">
            Fees are still due: {money(due)} (late fee included).
          </p>
          {draft.unpaid?.length > 0 && (
            <table className="mb-3 w-full text-left" aria-label="Unpaid months">
              <thead className="text-xs uppercase text-ink-muted">
                <tr>
                  <th className="py-1 pr-3 font-medium">Month</th>
                  <th className="py-1 pr-3 font-medium">Unpaid</th>
                  <th className="py-1 text-right font-medium">Late fee</th>
                </tr>
              </thead>
              <tbody>
                {draft.unpaid.map((u) => (
                  <tr key={u.period}>
                    <td className="py-1 pr-3">{u.period}</td>
                    <td className="py-1 pr-3">
                      {u.items
                        .map((x) => `${x.head} ${money(x.duePaise)}`)
                        .join(", ") || "-"}
                    </td>
                    <td className="py-1 text-right">
                      {u.lateFeePaise > 0 ? money(u.lateFeePaise) : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mb-3 text-ink-muted">
            A TC is normally given only after all dues are paid. To ask for it
            anyway, write the reason. The Principal sees it, and it is saved on
            the TC and in the audit log.
          </p>
          <Input
            label="Reason to ask for the TC with dues pending"
            value={f.duesOverrideReason}
            onChange={set("duesOverrideReason")}
            error={err("duesOverrideReason")}
          />
        </div>
      ) : (
        <div className="rounded-card border border-success/40 bg-success/5 p-3 text-sm text-success">
          No fee dues pending. This request can be sent.
        </div>
      )}

      <Card title="Student details">
        <div className="grid gap-3 sm:grid-cols-2">
          {missingKeys.includes("fatherName") && (
            <Input
              label="Father's name"
              required
              value={f.fatherName}
              onChange={set("fatherName")}
              error={err("fatherName")}
            />
          )}
          {missingKeys.includes("motherName") && (
            <Input
              label="Mother's name"
              required
              value={f.motherName}
              onChange={set("motherName")}
              error={err("motherName")}
            />
          )}
          {missingKeys.includes("dateOfBirth") && (
            <Input
              label="Date of birth"
              type="date"
              required
              value={f.dateOfBirth}
              onChange={set("dateOfBirth")}
              error={err("dateOfBirth")}
            />
          )}
          {missingKeys.includes("category") && (
            <Input
              label="Category (SC / ST / OBC / General)"
              required
              value={f.category}
              onChange={set("category")}
              error={err("category")}
            />
          )}
          <Input
            label="Nationality"
            value={f.nationality}
            onChange={set("nationality")}
            error={err("nationality")}
          />
          <Input
            label="Date of first admission"
            type="date"
            required={missingKeys.includes("firstAdmissionDate")}
            value={f.firstAdmissionDate}
            onChange={set("firstAdmissionDate")}
            error={err("firstAdmissionDate")}
          />
          <Select
            label="Class at first admission"
            required={missingKeys.includes("firstAdmissionClass")}
            value={f.firstAdmissionClass}
            onChange={set("firstAdmissionClass")}
            error={err("firstAdmissionClass")}
            options={[
              {
                value: "",
                label: s.firstAdmissionClass
                  ? `${s.firstAdmissionClass} (saved)`
                  : "Select",
              },
              ...CLASSES.map((c) => ({ value: c.key, label: c.label })),
            ]}
          />
          <Input label="PEN (optional)" value={f.pen} onChange={set("pen")} />
          <Input
            label="APAAR ID (optional)"
            value={f.aparId}
            onChange={set("aparId")}
          />
        </div>
      </Card>

      <Card title="To be entered (fields 9-12, 15-23)">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Book No."
            required
            value={f.bookNo}
            onChange={set("bookNo")}
            error={err("bookNo")}
          />
          <Input
            label="9. Annual exam last taken, with result"
            required
            value={f.lastExam}
            onChange={set("lastExam")}
            error={err("lastExam")}
            placeholder="Annual Examination 2025-26, Passed"
          />
          <Input
            label="10. Failed? once or twice in same class"
            required
            value={f.failedInSameClass}
            onChange={set("failedInSameClass")}
            error={err("failedInSameClass")}
          />
          <Input
            label="11. Subjects studied"
            required
            value={f.subjects}
            onChange={set("subjects")}
            error={err("subjects")}
          />
          <Input
            label="12. Qualified for promotion to higher class"
            required
            value={f.qualifiedForPromotion}
            onChange={set("qualifiedForPromotion")}
            error={err("qualifiedForPromotion")}
          />
          <Input
            label="15. Working days in the session"
            type="number"
            min="0"
            required
            value={f.workingDays}
            onChange={set("workingDays")}
            error={err("workingDays")}
          />
          <Input
            label="16. Days present"
            type="number"
            min="0"
            required
            value={f.daysPresent}
            onChange={set("daysPresent")}
            error={err("daysPresent")}
          />
          <Input
            label="17. NCC / Scout / Guide"
            value={f.ncc}
            onChange={set("ncc")}
          />
          <Input
            label="18. Games / activities"
            value={f.games}
            onChange={set("games")}
          />
          <Select
            label="19. General conduct"
            value={f.conduct}
            onChange={set("conduct")}
            options={TC_CONDUCT.map((c) => ({ value: c, label: c }))}
          />
          <Input
            label="20. Date of application"
            type="date"
            value={f.dateOfApplication}
            onChange={set("dateOfApplication")}
            error={err("dateOfApplication")}
          />
          <Input
            label="21. Date of issue"
            type="date"
            value={f.dateOfIssue}
            onChange={set("dateOfIssue")}
            error={err("dateOfIssue")}
          />
          <Select
            label="22. Reason for leaving"
            value={f.reason}
            onChange={set("reason")}
            options={TC_REASONS.map((c) => ({ value: c, label: c }))}
          />
          <Input
            label="22. More detail (optional)"
            value={f.reasonNote}
            onChange={set("reasonNote")}
          />
          <Input
            label="23. Any other remarks"
            value={f.remarks}
            onChange={set("remarks")}
          />
        </div>
      </Card>

      <p className="text-sm text-ink-muted">
        The Sl. No. is given when you press the button (next free number:{" "}
        <b>{slText(draft.nextSl)}</b> or later). After that the student becomes
        inactive, no more fees are posted, and you can print the certificate.
      </p>
      <div className="flex gap-2">
        <Button type="submit" loading={issue.isPending}>
          Issue certificate
        </Button>
        <Button variant="secondary" onClick={onBack} disabled={issue.isPending}>
          Back
        </Button>
      </div>
    </form>
  );
}

export function TcRequestForm({ student, onSent, onBack }) {
  const draft = useQuery({
    queryKey: ["tc-draft", student.id],
    queryFn: () => api(`/api/tc/draft/${student.id}`),
    gcTime: 0,
  });
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-ink">
          Transfer Certificate request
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
      {draft.isLoading && (
        <p className="text-sm text-ink-muted">Loading details...</p>
      )}
      {draft.isError && (
        <p role="alert" className="text-sm text-danger">
          {errorText(draft.error)}
        </p>
      )}
      {draft.data?.existingTc && (
        <div
          role="alert"
          className="rounded-card border border-red-200 bg-red-50 p-4 text-sm"
        >
          A Transfer Certificate (Sl. No. {slText(draft.data.existingTc.slNo)})
          is already issued for this student. Cancel it from the Issued list
          first if it was a mistake.
        </div>
      )}
      {draft.data && !draft.data.existingTc && (
        <TcForm
          key={student.id}
          draft={draft.data}
          student={student}
          onSent={onSent}
          onBack={onBack}
        />
      )}
    </div>
  );
}

/** Issued Transfer Certificates: look, print (original first, then duplicates), cancel. */
export function TcIssued({ isAdmin, initialQ = "" }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [q, setQ] = useState(initialQ);
  const [status, setStatus] = useState("");
  const [view, setView] = useState(null); // the TC being looked at
  const [cancelFor, setCancelFor] = useState(null);
  const [cancelReason, setCancelReason] = useState("");
  const [printing, setPrinting] = useState(false);
  const dq = useDebouncedValue(q);

  const list = useQuery({
    queryKey: ["tc-list", page, pageSize, dq, status],
    queryFn: () =>
      api(
        `/api/tc?page=${page}&pageSize=${pageSize}&q=${encodeURIComponent(dq)}${status ? `&status=${status}` : ""}`,
      ),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["tc-list"] });
  const doPrint = async (tc, copyNo) => {
    setPrinting(true);
    try {
      await printHtml({
        html: tcHtml(tc, { copyNo }),
        css: CERT_CSS,
        title: `TC ${slText(tc.slNo)}`,
      });
    } catch (e) {
      notify(errorText(e), "error");
    } finally {
      setPrinting(false);
    }
  };
  // The first print is the original; the server counts every later one as a duplicate copy.
  const print = useMutation({
    mutationFn: (id) => api(`/api/tc/${id}/print`, { method: "POST" }),
    onSuccess: async (tc) => {
      await refresh();
      await doPrint(tc, tc.copyNo);
    },
    onError: (e) => notify(errorText(e), "error"),
  });
  const cancel = useMutation({
    mutationFn: () =>
      api(`/api/tc/${cancelFor.id}/cancel`, {
        method: "POST",
        body: { reason: cancelReason.trim() },
      }),
    onSuccess: async () => {
      notify(
        "Transfer Certificate cancelled. The student is active again.",
        "success",
      );
      setCancelFor(null);
      setView(null);
      await refresh();
      await qc.invalidateQueries({ queryKey: ["students"] });
    },
    onError: (e) => notify(errorText(e), "error"),
  });

  const columns = [
    { key: "sl", header: "Sl. No.", render: (r) => <b>{slText(r.slNo)}</b> },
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
    {
      key: "class",
      header: "Last class",
      render: (r) => classLabel(r.snapshot.lastClass),
    },
    {
      key: "date",
      header: "Issued",
      render: (r) => dmy(r.entered.dateOfIssue),
    },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <span className="flex flex-wrap gap-1">
          <Badge tone={TC_STATUS[r.status][0]}>{TC_STATUS[r.status][1]}</Badge>
          {r.status === "issued" && !r.originalPrinted && (
            <Badge tone="info">Not printed yet</Badge>
          )}
          {r.duesOverride && <Badge tone="warning">Dues pending</Badge>}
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
                loading={print.isPending && print.variables === r.id}
                variant={r.originalPrinted ? "secondary" : "primary"}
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
          label="Search issued TCs"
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
            { value: "issued", label: "Issued" },
            { value: "cancelled", label: "Cancelled" },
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
        emptyTitle="No Transfer Certificates issued yet"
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
        title={view ? `Transfer Certificate ${slText(view.slNo)}` : ""}
        html={view ? tcHtml(view) : ""}
        canPrint={isAdmin && view?.status === "issued"}
        printing={printing || print.isPending}
        onPrint={() => print.mutate(view.id)}
        onClose={() => setView(null)}
        extra={
          view?.status === "cancelled" ? (
            <Badge tone="danger">Cancelled: {view.cancelReason}</Badge>
          ) : view?.status === "issued" ? (
            <TcWhatsappButton tc={view} />
          ) : null
        }
      />
      <ConfirmDialog
        open={Boolean(cancelFor)}
        title={
          cancelFor
            ? `Cancel Transfer Certificate ${slText(cancelFor.slNo)}?`
            : ""
        }
        description="The number stays used (it is never given again). The student becomes active again."
        confirmLabel="Cancel this TC"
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

/** wa.me button for an issued TC: looks up the parent's mobile on the student record. */
function TcWhatsappButton({ tc }) {
  const st = useQuery({
    queryKey: ["student", tc.studentId],
    queryFn: () => api(`/api/students/${tc.studentId}`),
  });
  const href = waLink(st.data?.contactNo, tcMessage(tc));
  if (href)
    return (
      <a
        className="inline-flex min-h-10 items-center rounded-lg border border-line bg-surface px-4 text-sm font-medium text-ink hover:bg-app"
        href={href}
        target="_blank"
        rel="noreferrer"
      >
        Send on WhatsApp
      </a>
    );
  return (
    <Button
      variant="secondary"
      disabled
      title="No valid mobile number saved for this student"
    >
      {st.isLoading ? "Loading..." : "Send on WhatsApp"}
    </Button>
  );
}
