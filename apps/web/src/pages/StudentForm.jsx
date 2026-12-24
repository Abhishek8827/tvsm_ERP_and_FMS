import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  CLASSES,
  STREAM_CLASSES,
  STUDENT_CLEARABLE,
  activeClasses,
  activeStreams,
  getFinancialYear,
  nextFy,
  sectionsFor,
  streamLabel,
} from "@erp/shared";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import {
  Button,
  Card,
  ErrorState,
  Input,
  Select,
  Spinner,
  useToast,
} from "../components/ui";

const EMPTY = {
  admissionNo: "",
  name: "",
  fatherName: "",
  motherName: "",
  classKey: "NURSERY",
  stream: "",
  section: "",
  gender: "",
  dateOfBirth: "",
  contactNo: "",
  address: "",
  category: "",
  caste: "",
  samagraId: "",
  aadhaar: "",
  bankAccount: "",
  ifsc: "",
  formNo: "",
  nationality: "",
  firstAdmissionDate: "",
  firstAdmissionClass: "",
  pen: "",
  aparId: "",
  isNewAdmission: false,
  isRTE: false,
  feeStartSession: "",
  status: "active",
  inactiveReason: "",
};
// The school's streams, plus the student's own when it was switched off later (his form never blanks it).
const streamChoices = (current) => {
  const own = activeStreams().map((s) => ({ value: s.key, label: s.label }));
  return current && !own.some((s) => s.value === current)
    ? [...own, { value: current, label: streamLabel(current) }]
    : own;
};

// Every standard class: used for "class at first admission", which may be a class the school no longer runs.
const ALL_CLASS_OPTIONS = CLASSES.map((c) => ({
  value: c.key,
  label: c.label,
}));
const blank = (label) => [{ value: "", label }];

/** Turns the form into what the API accepts: empty boxes are left out. */
function toPayload(form, editing, isAdmin = true) {
  const out = {};
  for (const [k, v] of Object.entries(form)) {
    if (v === "" || v === null) {
      // Editing: an emptied box must really erase the saved value, so it is sent as null.
      if (editing && STUDENT_CLEARABLE.includes(k)) out[k] = null;
      continue;
    }
    out[k] = v;
  }
  // Editing: fields cleared by the Admin must be sent as empty so they are really cleared.
  if (editing && !form.stream) out.stream = null;
  if (editing && !form.feeStartSession) out.feeStartSession = null;
  // Status and fee start belong to the Admin (the server refuses a Cashier who changes them).
  if (editing && !isAdmin) {
    delete out.status;
    delete out.inactiveReason;
    delete out.feeStartSession;
  }
  return out;
}

/** Add / edit one student: the Admin, or a Cashier when the Admin switched it on (the API enforces it). */
export function StudentForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const isAdmin = useAuth().role === "admin";
  const showAdminOnly = isAdmin || !editing; // status and fee start: Admin only when editing
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  const student = useQuery({
    queryKey: ["student", id],
    enabled: editing,
    queryFn: () => api(`/api/students/${id}`),
  });
  // Start with the loaded student (edit) or a blank form (new).
  if (form === null) {
    if (!editing) {
      // New student: Nursery as before, or the school's first class when it does not run Nursery.
      const own = activeClasses().map((c) => c.key);
      setForm({
        ...EMPTY,
        classKey: own.includes(EMPTY.classKey)
          ? EMPTY.classKey
          : (own[0] ?? ""),
      });
    } else if (student.data) {
      const s = student.data;
      setForm({
        ...EMPTY,
        ...Object.fromEntries(Object.entries(s).filter(([, v]) => v !== null)),
        dateOfBirth: s.dateOfBirth ? s.dateOfBirth.slice(0, 10) : "",
        firstAdmissionDate: s.firstAdmissionDate
          ? s.firstAdmissionDate.slice(0, 10)
          : "",
        // A start that has already arrived is the same as "this session".
        feeStartSession:
          s.feeStartSession > getFinancialYear(new Date())
            ? s.feeStartSession
            : "",
      });
    }
  }

  if (editing && student.isPending) return <Spinner label="Loading student" />;
  if (editing && student.isError)
    return (
      <ErrorState
        message={student.error.message}
        onRetry={() => void student.refetch()}
      />
    );
  if (form === null) return <Spinner />;

  const set = (key) => (e) => {
    const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [key]: v }));
  };
  const err = (k) => errors[k];
  const fy = getFinancialYear(new Date());
  // The school's own classes. A student already in a class the school no longer runs keeps it in the
  // list, so opening his form never blanks his class.
  const own = activeClasses().map((c) => ({ value: c.key, label: c.label }));
  const classChoices =
    form.classKey && !own.some((c) => c.value === form.classKey)
      ? [
          ...own,
          {
            value: form.classKey,
            label:
              CLASSES.find((c) => c.key === form.classKey)?.label ??
              form.classKey,
          },
        ]
      : own;
  // Sections of the chosen class (empty = the school did not list any: free text, as before).
  const listed = sectionsFor(form.classKey);
  const sectionChoices =
    listed.length > 0 && form.section && !listed.includes(form.section)
      ? [...listed, form.section]
      : listed;

  async function onSubmit(e) {
    e.preventDefault();
    const missing = {};
    if (!form.admissionNo.trim())
      missing.admissionNo = "Admission number is required";
    if (!form.name.trim()) missing.name = "Student name is required";
    if (!form.classKey) missing.classKey = "Choose a class";
    if (Object.keys(missing).length) {
      setErrors(missing);
      setFormError("Please fill the fields marked with *.");
      return;
    }
    setBusy(true);
    setErrors({});
    setFormError("");
    try {
      await api(editing ? `/api/students/${id}` : "/api/students", {
        method: editing ? "PATCH" : "POST",
        body: toPayload(form, editing, isAdmin),
      });
      await queryClient.invalidateQueries({ queryKey: ["students"] });
      // The saved copy used to fill this form must be dropped, or the next Edit shows old values.
      queryClient.removeQueries({ queryKey: ["student", id] });
      notify(editing ? "Student updated." : "Student added.", "success");
      navigate("/students");
    } catch (e2) {
      setErrors(e2.fields ?? {});
      setFormError(e2.message);
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      className="flex max-w-4xl flex-col gap-4"
      noValidate
    >
      <h1 className="text-2xl font-semibold text-ink">
        {editing ? "Edit student" : "Add student"}
      </h1>

      <Card title="Basic details">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            required
            label="Admission no (SCH.)"
            value={form.admissionNo}
            onChange={set("admissionNo")}
            error={err("admissionNo")}
          />
          <Input
            required
            label="Student name"
            value={form.name}
            onChange={set("name")}
            error={err("name")}
          />
          <Input
            label="Father's name"
            value={form.fatherName}
            onChange={set("fatherName")}
            error={err("fatherName")}
          />
          <Input
            label="Mother's name"
            value={form.motherName}
            onChange={set("motherName")}
            error={err("motherName")}
          />
          <Select
            required
            label="Class"
            options={classChoices}
            value={form.classKey}
            onChange={set("classKey")}
            error={err("classKey")}
          />
          {sectionChoices.length > 0 ? (
            <Select
              label="Section"
              options={blank("Choose").concat(
                sectionChoices.map((s) => ({ value: s, label: s })),
              )}
              value={form.section}
              onChange={set("section")}
              error={err("section")}
            />
          ) : (
            <Input
              label="Section"
              value={form.section}
              onChange={set("section")}
              error={err("section")}
            />
          )}
          {STREAM_CLASSES.includes(form.classKey) && (
            <Select
              label="Stream"
              options={blank("Choose stream").concat(
                streamChoices(form.stream),
              )}
              value={form.stream}
              onChange={set("stream")}
              error={err("stream")}
            />
          )}
          <Select
            label="Gender"
            options={blank("Choose").concat(
              ["MALE", "FEMALE", "OTHER"].map((g) => ({ value: g, label: g })),
            )}
            value={form.gender}
            onChange={set("gender")}
            error={err("gender")}
          />
          <Input
            label="Date of birth"
            type="date"
            value={form.dateOfBirth}
            onChange={set("dateOfBirth")}
            error={err("dateOfBirth")}
          />
          <Input
            label="Contact no"
            inputMode="numeric"
            maxLength={10}
            value={form.contactNo}
            onChange={set("contactNo")}
            error={err("contactNo")}
          />
          <Input
            label="Address"
            value={form.address}
            onChange={set("address")}
            error={err("address")}
          />
        </div>
      </Card>

      <Card title="Category and IDs">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Category (GEN / OBC / SC / ST)"
            value={form.category}
            onChange={set("category")}
            error={err("category")}
          />
          <Input
            label="Caste"
            value={form.caste}
            onChange={set("caste")}
            error={err("caste")}
          />
          <Input
            label="Samagra ID"
            value={form.samagraId}
            onChange={set("samagraId")}
            error={err("samagraId")}
          />
          <Input
            label="Nationality (printed on the TC)"
            placeholder="Indian"
            value={form.nationality}
            onChange={set("nationality")}
            error={err("nationality")}
          />
          <Input
            label="Date of first admission"
            type="date"
            value={form.firstAdmissionDate}
            onChange={set("firstAdmissionDate")}
            error={err("firstAdmissionDate")}
          />
          <Select
            label="Class at first admission"
            options={blank("Choose").concat(ALL_CLASS_OPTIONS)}
            value={form.firstAdmissionClass}
            onChange={set("firstAdmissionClass")}
            error={err("firstAdmissionClass")}
          />
          <Input
            label="PEN"
            value={form.pen}
            onChange={set("pen")}
            error={err("pen")}
          />
          <Input
            label="APAAR ID"
            value={form.aparId}
            onChange={set("aparId")}
            error={err("aparId")}
          />
          <Input
            label="Form no"
            value={form.formNo}
            onChange={set("formNo")}
            error={err("formNo")}
          />
          <Input
            label="Aadhaar (12 digits)"
            inputMode="numeric"
            maxLength={12}
            value={form.aadhaar}
            onChange={set("aadhaar")}
            error={err("aadhaar")}
          />
          <Input
            label="Bank account"
            value={form.bankAccount}
            onChange={set("bankAccount")}
            error={err("bankAccount")}
          />
          <Input
            label="IFSC"
            value={form.ifsc}
            onChange={set("ifsc")}
            error={err("ifsc")}
          />
        </div>
      </Card>

      <Card title="Fees">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.isRTE}
              onChange={set("isRTE")}
            />
            RTE student
          </label>
          {showAdminOnly && (
            <Select
              label="Fees start from"
              options={[
                { value: "", label: `This session (${fy})` },
                { value: nextFy(fy), label: `Next session (${nextFy(fy)})` },
              ]}
              value={form.feeStartSession}
              onChange={set("feeStartSession")}
              error={err("feeStartSession")}
            />
          )}
          <p className="text-xs text-ink-muted sm:col-span-2">
            School bus: enter the student in the Transport module (village comes
            from the address).
          </p>
        </div>
      </Card>

      {showAdminOnly && (
        <Card title="Status">
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Status"
              options={[
                { value: "active", label: "Active" },
                { value: "inactive", label: "Inactive" },
              ]}
              value={form.status}
              onChange={set("status")}
            />
            {form.status === "inactive" && (
              <Select
                label="Why inactive?"
                options={blank("Choose").concat([
                  { value: "left_with_tc", label: "Left with TC" },
                  { value: "left_without_tc", label: "Left without TC" },
                ])}
                value={form.inactiveReason}
                onChange={set("inactiveReason")}
                error={err("inactiveReason")}
              />
            )}
          </div>
        </Card>
      )}

      {formError && (
        <p role="alert" className="text-sm text-danger">
          {formError}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" loading={busy}>
          {editing ? "Save changes" : "Add student"}
        </Button>
        <Link
          to="/students"
          className="inline-flex min-h-10 items-center rounded-lg border border-line px-4 text-sm"
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}
