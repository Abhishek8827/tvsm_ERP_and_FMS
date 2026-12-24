import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { classLabel, formatINR, getFinancialYear } from "@erp/shared";
import { api } from "../api/client";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Spinner,
  StatCard,
  useToast,
} from "../components/ui";
import { errorText } from "../lib/rupees";

const FIELDS = [
  ["name", "Student name"],
  ["fatherName", "Father's name"],
  ["motherName", "Mother's name"],
  ["contactNo", "Mobile (10 digits)"],
  ["address", "Address"],
];
const HEAD_LABEL = {
  tuition: "Tuition",
  transport: "Bus",
  admission: "Admission",
  form: "Form",
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]; // prettier-ignore
const periodLabel = (p) => {
  if (p === "once") return "One time";
  const [y, m] = p.split("-");
  return `${MONTHS[Number(m) - 1]} ${y}`;
};

/** The five editable details. Starts from the saved student; the Save button needs a real change. */
function DetailsForm({ id, student }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() =>
    Object.fromEntries(FIELDS.map(([k]) => [k, student[k] ?? ""])),
  );
  const [fieldErrors, setFieldErrors] = useState({});
  const changed = Object.fromEntries(
    FIELDS.filter(([k]) => form[k].trim() !== (student[k] ?? "")).map(([k]) => [
      k,
      form[k].trim(),
    ]),
  );
  const save = useMutation({
    mutationFn: () =>
      api(`/api/teacher/students/${id}`, { method: "PATCH", body: changed }),
    onSuccess: async () => {
      setFieldErrors({});
      await queryClient.invalidateQueries({
        queryKey: ["teacher-student", id],
      });
      await queryClient.invalidateQueries({ queryKey: ["teacher-students"] });
      notify("Details saved.", "success");
    },
    onError: (e) => {
      setFieldErrors(e.fields ?? {});
      notify(errorText(e), "error");
    },
  });

  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      {FIELDS.map(([k, label]) => (
        <Input
          key={k}
          label={label}
          value={form[k]}
          error={fieldErrors[k]}
          onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))}
        />
      ))}
      <div className="sm:col-span-2">
        <Button
          type="submit"
          loading={save.isPending}
          disabled={Object.keys(changed).length === 0}
        >
          Save details
        </Button>
      </div>
    </form>
  );
}

/** Teacher: one student of my class. Five details can be corrected; fees are read-only. */
export function MyClassStudent() {
  const { id } = useParams();
  const fy = getFinancialYear(new Date());

  const student = useQuery({
    queryKey: ["teacher-student", id],
    queryFn: () => api(`/api/teacher/students/${id}`),
    retry: false,
  });
  const fees = useQuery({
    queryKey: ["teacher-fees", id, fy],
    queryFn: () => api(`/api/teacher/students/${id}/fees?fy=${fy}`),
    enabled: student.isSuccess,
  });

  if (student.isPending) return <Spinner label="Loading student" />;
  if (student.isError)
    return (
      <div className="flex flex-col gap-3">
        <Link to="/my-class" className="text-sm text-brand hover:underline">
          Back to my class
        </Link>
        <ErrorState
          message={
            student.error.status === 404
              ? "This student is not in your class."
              : student.error.message
          }
          onRetry={() => void student.refetch()}
        />
      </div>
    );

  const s = student.data;
  const t = fees.data?.totals;
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div>
        <Link to="/my-class" className="text-sm text-brand hover:underline">
          Back to my class
        </Link>
        <h1 className="text-2xl font-semibold text-ink">{s.name}</h1>
        <p className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
          Adm. no {s.admissionNo} | {classLabel(s.classKey)}
          {s.section ? ` - ${s.section}` : ""}
          {s.status === "active" ? (
            <Badge tone="success">Active</Badge>
          ) : (
            <Badge tone="danger">Inactive</Badge>
          )}
        </p>
      </div>

      <Card
        title="Student details"
        subtitle="You can correct these five details. Class, section, fees and status are changed by the Admin."
      >
        <DetailsForm id={id} student={s} />
      </Card>

      <Card title={`Fees ${fy} (view only)`}>
        {fees.isPending && <Spinner label="Loading fees" />}
        {fees.isError && (
          <ErrorState
            message={fees.error.message}
            onRetry={() => void fees.refetch()}
          />
        )}
        {fees.data && fees.data.instalments.length === 0 && (
          <EmptyState
            title="No fee plan yet"
            description={`The ${fy} fee plan has not been posted for this student yet.`}
          />
        )}
        {fees.data && fees.data.instalments.length > 0 && (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <StatCard label="Total billed" value={formatINR(t.billed)} />
              <StatCard label="Paid" value={formatINR(t.paid)} />
              <StatCard label="Due now" value={formatINR(t.dueNow)} />
              <StatCard label="Overdue" value={formatINR(t.overdue)} />
            </div>
            <div className="overflow-x-auto rounded-card border border-line">
              <table className="w-full text-left text-sm">
                <thead className="bg-app text-xs uppercase text-ink-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">Month</th>
                    <th className="px-4 py-3 font-medium">Charges</th>
                    <th className="px-4 py-3 text-right font-medium">Due</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {fees.data.instalments.map((i) => (
                    <tr key={`${i.dueDate}${i.period}`}>
                      <td className="px-4 py-3">{periodLabel(i.period)}</td>
                      <td className="px-4 py-3">
                        {i.items
                          .map(
                            (x) =>
                              `${fees.data.headLabels?.[x.head] ?? HEAD_LABEL[x.head] ?? x.head} ${formatINR(x.amount)}`,
                          )
                          .join(", ")}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatINR(i.due)}
                      </td>
                      <td className="px-4 py-3">
                        {i.due === 0 ? (
                          <Badge tone="success">Paid</Badge>
                        ) : i.isOverdue ? (
                          <Badge tone="danger">Overdue</Badge>
                        ) : i.isDue ? (
                          <Badge tone="warning">Due</Badge>
                        ) : (
                          <Badge>Upcoming</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
