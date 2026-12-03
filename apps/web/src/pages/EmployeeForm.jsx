import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  EMPLOYEE_CLEARABLE,
  EMPLOYEE_DOCUMENTS,
  EMPLOYEE_GROUPS,
  EMPLOYEE_GROUP_LABEL,
  isAadhaar,
  isPan,
} from "@erp/shared";
import { api } from "../api/client";
import { parseRupees, todayInput } from "../lib/rupees";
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
  empCode: "", name: "", fatherName: "", gender: "", dateOfBirth: "", phone: "", address: "",
  joiningDate: "", designation: "", group: "teaching", esicApplies: false,
  aadhaar: "", pan: "", bankAccount: "", ifsc: "", documents: [],
  gross: "", fromMonth: "",
}; // prettier-ignore
const GROUP_OPTIONS = EMPLOYEE_GROUPS.map((g) => ({
  value: g,
  label: EMPLOYEE_GROUP_LABEL[g],
}));
const GENDER_OPTIONS = [
  { value: "", label: "Choose" },
  { value: "MALE", label: "Male" },
  { value: "FEMALE", label: "Female" },
  { value: "OTHER", label: "Other" },
];
const day = (d) => (d ? String(d).slice(0, 10) : "");

/** Checks the form before it is sent. The server checks everything again. */
export function checkEmployee(f, editing) {
  const e = {};
  if (!f.empCode.trim()) e.empCode = "e-Time employee code is required";
  if (!f.name.trim()) e.name = "Name is required";
  if (!f.designation.trim()) e.designation = "Designation is required";
  if (!f.joiningDate) e.joiningDate = "Joining date is required";
  if (f.phone.trim() && !/^\d{10}$/.test(f.phone.trim()))
    e.phone = "Phone must be 10 digits";
  if (f.aadhaar.trim() && !isAadhaar(f.aadhaar.trim()))
    e.aadhaar = "Aadhaar must be 12 digits";
  if (f.pan.trim() && !isPan(f.pan.trim().toUpperCase()))
    e.pan = "PAN must look like ABCDE1234F";
  if (!editing) {
    const g = parseRupees(f.gross);
    if (g.error || !g.paise)
      e.gross = g.error ?? "Enter the monthly gross salary";
    if (!f.fromMonth) e.fromMonth = "Choose the month this salary starts";
  }
  return e;
}

/** Add / edit one employee. Admin only (the API enforces it too). */
export function EmployeeForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  const employee = useQuery({
    queryKey: ["employee", id],
    enabled: editing,
    queryFn: () => api(`/api/employees/${id}`),
  });
  if (form === null) {
    if (!editing)
      setForm({
        ...EMPTY,
        joiningDate: todayInput(),
        fromMonth: todayInput().slice(0, 7),
      });
    else if (employee.data) {
      const e = employee.data;
      setForm({
        ...EMPTY,
        ...Object.fromEntries(Object.entries(e).filter(([, v]) => v !== null)),
        dateOfBirth: day(e.dateOfBirth),
        joiningDate: day(e.joiningDate),
      });
    }
  }
  if (editing && employee.isPending)
    return <Spinner label="Loading employee" />;
  if (editing && employee.isError)
    return (
      <ErrorState
        message={employee.error.message}
        onRetry={() => void employee.refetch()}
      />
    );
  if (form === null) return <Spinner />;

  const set = (key) => (e) => {
    const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [key]: v }));
  };
  const toggleDoc = (key) =>
    setForm((f) => ({
      ...f,
      documents: f.documents.includes(key)
        ? f.documents.filter((k) => k !== key)
        : [...f.documents, key],
    }));
  const err = (k) => errors[k];

  async function onSubmit(ev) {
    ev.preventDefault();
    if (busy) return;
    const bad = checkEmployee(form, editing);
    if (Object.keys(bad).length) {
      setErrors(bad);
      setFormError("Please fix the fields marked in red.");
      return;
    }
    const { gross, fromMonth, ...rest } = form;
    const body = {};
    for (const [k, v] of Object.entries(rest)) {
      if (editing && v === "" && EMPLOYEE_CLEARABLE.includes(k)) {
        body[k] = null; // an emptied box really erases the saved value
        continue;
      }
      if (v === "" || v === null || k === "id" || k === "status" || k === "leftAt" || k === "leftReason" || k === "salary") continue; // prettier-ignore
      body[k] = typeof v === "string" ? v.trim() : v;
    }
    if (body.pan) body.pan = body.pan.toUpperCase();
    if (!editing) {
      body.grossPaise = parseRupees(gross).paise;
      body.fromMonth = fromMonth;
    }
    setBusy(true);
    setErrors({});
    setFormError("");
    try {
      const saved = await api(
        editing ? `/api/employees/${id}` : "/api/employees",
        {
          method: editing ? "PATCH" : "POST",
          body,
        },
      );
      await queryClient.invalidateQueries({ queryKey: ["employees"] });
      await queryClient.invalidateQueries({ queryKey: ["employee", saved.id] });
      notify(editing ? "Employee updated." : "Employee added.", "success");
      navigate(`/employees/${saved.id}`);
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
        {editing ? "Edit employee" : "Add employee"}
      </h1>

      <Card title="Personal details">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            required
            label="Name"
            value={form.name}
            onChange={set("name")}
            error={err("name")}
          />
          <Input
            label="Father / husband name"
            value={form.fatherName}
            onChange={set("fatherName")}
            error={err("fatherName")}
          />
          <Select
            label="Gender"
            options={GENDER_OPTIONS}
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
            label="Phone"
            inputMode="numeric"
            maxLength={10}
            value={form.phone}
            onChange={set("phone")}
            error={err("phone")}
          />
          <Input
            label="Address"
            value={form.address}
            onChange={set("address")}
            error={err("address")}
          />
        </div>
      </Card>

      <Card title="Job">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            required
            label="e-Time employee code"
            hint="Links the monthly attendance PDF to this person"
            value={form.empCode}
            onChange={set("empCode")}
            error={err("empCode")}
          />
          <Input
            required
            label="Designation"
            value={form.designation}
            onChange={set("designation")}
            error={err("designation")}
          />
          <Select
            required
            label="Group"
            options={GROUP_OPTIONS}
            value={form.group}
            onChange={set("group")}
            error={err("group")}
          />
          <Input
            required
            label="Joining date"
            type="date"
            value={form.joiningDate}
            onChange={set("joiningDate")}
            error={err("joiningDate")}
          />
          <label className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={form.esicApplies}
              onChange={set("esicApplies")}
            />
            ESIC applies to this employee
          </label>
        </div>
      </Card>

      {!editing && (
        <Card title="Joining salary">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              required
              label="Monthly gross salary (₹)"
              inputMode="decimal"
              value={form.gross}
              onChange={set("gross")}
              error={err("gross") ?? err("grossPaise")}
            />
            <Input
              required
              label="Starts from month"
              type="month"
              value={form.fromMonth}
              onChange={set("fromMonth")}
              error={err("fromMonth")}
            />
          </div>
          <p className="mt-2 text-xs text-ink-muted">
            Later raises are added on the employee&apos;s page as new lines; old
            lines are never changed.
          </p>
        </Card>
      )}

      <Card title="ID and bank (only the Admin sees these in full)">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Aadhaar number"
            inputMode="numeric"
            maxLength={12}
            value={form.aadhaar}
            onChange={set("aadhaar")}
            error={err("aadhaar")}
          />
          <Input
            label="PAN"
            maxLength={10}
            value={form.pan}
            onChange={set("pan")}
            error={err("pan")}
          />
          <Input
            label="Bank account number"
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

      <Card title="Documents received">
        <div className="grid gap-2 sm:grid-cols-2">
          {EMPLOYEE_DOCUMENTS.map((d) => (
            <label
              key={d.key}
              className="flex items-center gap-2 text-sm text-ink"
            >
              <input
                type="checkbox"
                checked={form.documents.includes(d.key)}
                onChange={() => toggleDoc(d.key)}
              />
              {d.label}
            </label>
          ))}
        </div>
      </Card>

      {formError && (
        <p role="alert" className="text-sm text-danger">
          {formError}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" loading={busy}>
          {editing ? "Save changes" : "Add employee"}
        </Button>
        <Link
          to={editing ? `/employees/${id}` : "/employees"}
          className="inline-flex min-h-10 items-center rounded-lg px-4 text-sm text-ink hover:bg-app"
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}
