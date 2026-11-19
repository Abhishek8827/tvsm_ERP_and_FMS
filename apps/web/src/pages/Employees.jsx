import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  EMPLOYEE_GROUPS,
  EMPLOYEE_GROUP_LABEL,
  LEFT_REASON_LABEL,
} from "@erp/shared";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { useDebouncedValue } from "../lib/useDebouncedValue";
import {
  Badge,
  FilterBar,
  Input,
  Pagination,
  Select,
  Table,
} from "../components/ui";

const GROUP_OPTIONS = [{ value: "", label: "All groups" }].concat(
  EMPLOYEE_GROUPS.map((g) => ({ value: g, label: EMPLOYEE_GROUP_LABEL[g] })),
);
const STATUS_OPTIONS = [
  { value: "", label: "All" },
  { value: "active", label: "Active" },
  { value: "left", label: "Left" },
];
export const dateText = (d) =>
  d ? new Date(d).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" }) : "-"; // prettier-ignore

/** Employee list: search, filters and pages on the server. Admin adds and edits; Principal only looks. */
export function Employees() {
  const { role } = useAuth();
  const isAdmin = role === "admin";
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [status, setStatus] = useState("active");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  // Wait until typing pauses so the server is not called on every key.
  const q = useDebouncedValue(search.trim(), 300);

  const query = useQuery({
    queryKey: ["employees", { q, group, status, page, pageSize }],
    queryFn: () => {
      const p = new URLSearchParams({ page, pageSize });
      if (q) p.set("q", q);
      if (group) p.set("group", group);
      if (status) p.set("status", status);
      return api(`/api/employees?${p}`);
    },
    placeholderData: keepPreviousData,
  });
  const data = query.data;

  const columns = [
    { key: "code", header: "e-Time code", render: (e) => e.empCode },
    {
      key: "name",
      header: "Name",
      render: (e) => (
        <div>
          <Link
            className="font-medium text-brand hover:underline"
            to={`/employees/${e.id}`}
          >
            {e.name}
          </Link>
          {e.fatherName && (
            <p className="text-xs text-ink-muted">{e.fatherName}</p>
          )}
        </div>
      ),
    },
    { key: "desg", header: "Designation", render: (e) => e.designation },
    {
      key: "group",
      header: "Group",
      render: (e) => EMPLOYEE_GROUP_LABEL[e.group],
    },
    { key: "join", header: "Joined", render: (e) => dateText(e.joiningDate) },
    { key: "phone", header: "Phone", render: (e) => e.phone ?? "-" },
    {
      key: "status",
      header: "Status",
      render: (e) =>
        e.status === "active" ? (
          <Badge tone="success">Active</Badge>
        ) : (
          <Badge tone="danger">
            Left · {LEFT_REASON_LABEL[e.leftReason] ?? ""} ·{" "}
            {dateText(e.leftAt)}
          </Badge>
        ),
    },
  ];
  if (isAdmin)
    columns.push({
      key: "edit",
      header: "",
      render: (e) => (
        <Link
          className="text-brand hover:underline"
          to={`/employees/${e.id}/edit`}
        >
          Edit
        </Link>
      ),
    });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink">
            Employee Management
          </h1>
          {data && (
            <p className="text-sm text-ink-muted">
              {data.counts.active} active · {data.counts.left} left
            </p>
          )}
        </div>
        {isAdmin && (
          <Link
            to="/employees/new"
            className="inline-flex min-h-10 items-center rounded-lg bg-brand px-4 text-sm font-medium text-white hover:bg-brand-dark"
          >
            Add employee
          </Link>
        )}
      </div>

      <FilterBar>
        <Input
          label="Search"
          placeholder="Name, e-Time code, phone, designation"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <Select
          label="Group"
          options={GROUP_OPTIONS}
          value={group}
          onChange={(e) => {
            setGroup(e.target.value);
            setPage(1);
          }}
        />
        <Select
          label="Status"
          options={STATUS_OPTIONS}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        />
      </FilterBar>

      <Table
        columns={columns}
        rows={data?.rows ?? []}
        rowKey={(e) => e.id}
        loading={query.isPending}
        error={query.isError ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="No employees found"
        emptyDescription={
          q || group || status !== "active"
            ? "Try a different search or filter."
            : isAdmin
              ? "Add the first employee to get started."
              : "Employees will appear here once the Admin adds them."
        }
      />
      {data && data.total > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={data.total}
          onPageChange={setPage}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
        />
      )}
    </div>
  );
}
