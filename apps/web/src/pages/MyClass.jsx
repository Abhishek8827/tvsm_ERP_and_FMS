import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { classLabel, formatINR } from "@erp/shared";
import { api } from "../api/client";
import { useDebouncedValue } from "../lib/useDebouncedValue";
import {
  Badge,
  EmptyState,
  ErrorState,
  FilterBar,
  Input,
  Pagination,
  Select,
  Spinner,
  StatCard,
  Table,
} from "../components/ui";

const money = (p) => formatINR(p ?? 0, { hideZeroPaise: true });

/** Teacher: every student of my class with billed / paid / due, head by head. Read-only. */
function ClassFees() {
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const list = useQuery({
    queryKey: ["teacher-class-fees", q, page, pageSize],
    queryFn: () => {
      const p = new URLSearchParams({ page, pageSize });
      if (q) p.set("q", q);
      return api(`/api/teacher/fees?${p}`);
    },
    placeholderData: (prev) => prev,
  });
  const columns = [
    { key: "admissionNo", header: "Adm. no", render: (r) => r.admissionNo },
    {
      key: "name",
      header: "Name",
      render: (r) => (
        <Link
          className="text-brand-ink hover:underline"
          to={`/my-class/${r.id}`}
        >
          {r.name}
        </Link>
      ),
    },
    {
      key: "heads",
      header: "Head-wise (paid / due)",
      render: (r) =>
        r.heads.length === 0 ? (
          "-"
        ) : (
          <ul className="text-xs">
            {r.heads.map((h) => (
              <li key={h.head}>
                {h.label}: {money(h.paid)} / {money(h.due)}
              </li>
            ))}
          </ul>
        ),
    },
    {
      key: "paid",
      header: "Paid",
      align: "right",
      render: (r) => money(r.paid),
    },
    { key: "due", header: "Due", align: "right", render: (r) => money(r.due) },
    {
      key: "state",
      header: "Status",
      render: (r) =>
        r.billed === 0 ? (
          <Badge tone="neutral">No fees posted</Badge>
        ) : r.due === 0 ? (
          <Badge tone="success">Paid</Badge>
        ) : r.paid > 0 ? (
          <Badge tone="warning">Part paid</Badge>
        ) : (
          <Badge tone="danger">Due</Badge>
        ),
    },
  ];
  const t = list.data?.classTotals;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Class billed" value={t ? money(t.billed) : "-"} />
        <StatCard label="Class paid" value={t ? money(t.paid) : "-"} />
        <StatCard label="Class due" value={t ? money(t.due) : "-"} />
      </div>
      {list.data?.truncated && (
        <p className="text-sm text-danger">
          The class is very large, so only the first 100 students are counted.
        </p>
      )}
      <FilterBar>
        <Input
          label="Search"
          placeholder="Name or admission no"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </FilterBar>
      <Table
        columns={columns}
        rows={list.data?.rows ?? []}
        rowKey={(r) => r.id}
        loading={list.isPending}
        error={list.isError ? list.error.message : undefined}
        onRetry={() => void list.refetch()}
        emptyTitle="No students found"
        emptyDescription={q ? "Try a different search." : "No fees to show."}
      />
      {list.data && list.data.total > 0 && (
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
    </div>
  );
}

/** Teacher: the students of the class where I am class teacher (the server decides which class). */
export function MyClass() {
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);
  const [status, setStatus] = useState("active");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [tab, setTab] = useState("students");

  const mine = useQuery({
    queryKey: ["teacher-class"],
    queryFn: () => api("/api/teacher/class"),
  });
  const list = useQuery({
    queryKey: ["teacher-students", q, status, page, pageSize],
    queryFn: () => {
      const p = new URLSearchParams({ status, page, pageSize });
      if (q) p.set("q", q);
      return api(`/api/teacher/students?${p}`);
    },
    enabled: mine.data?.assigned === true,
    placeholderData: (prev) => prev,
  });

  if (mine.isPending) return <Spinner label="Loading your class" />;
  if (mine.isError)
    return (
      <ErrorState
        message={mine.error.message}
        onRetry={() => void mine.refetch()}
      />
    );
  if (!mine.data.assigned)
    return (
      <EmptyState
        title="No class is assigned to you yet"
        description="Ask the Admin to make you the class teacher of a section. Then your students will appear here."
      />
    );

  const c = mine.data;
  const columns = [
    { key: "admissionNo", header: "Adm. no", render: (s) => s.admissionNo },
    {
      key: "name",
      header: "Name",
      render: (s) => (
        <Link
          className="text-brand-ink hover:underline"
          to={`/my-class/${s.id}`}
        >
          {s.name}
        </Link>
      ),
    },
    { key: "father", header: "Father", render: (s) => s.fatherName ?? "-" },
    { key: "phone", header: "Mobile", render: (s) => s.contactNo ?? "-" },
    {
      key: "status",
      header: "Status",
      render: (s) =>
        s.status === "active" ? (
          <Badge tone="success">Active</Badge>
        ) : (
          <Badge tone="danger">Inactive</Badge>
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold text-ink">My Class</h1>
        <p className="text-sm text-ink-muted">
          {c.classLabel ?? classLabel(c.classKey)}
          {c.section ? ` - ${c.section}` : ""} | {c.activeStudents} active
          student{c.activeStudents === 1 ? "" : "s"}
        </p>
      </div>
      <div role="tablist" className="flex gap-2 border-b border-line">
        {[
          ["students", "Students"],
          ["fees", "Fees"],
        ].map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === key ? "border-brand text-brand-ink" : "border-transparent text-ink-muted hover:text-ink"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "fees" ? (
        <ClassFees />
      ) : (
        <>
          <FilterBar>
            <Input
              label="Search"
              placeholder="Name, father, mobile, admission no"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
            <Select
              label="Status"
              options={[
                { value: "active", label: "Active" },
                { value: "inactive", label: "Inactive" },
              ]}
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            />
          </FilterBar>
          <Table
            columns={columns}
            rows={list.data?.rows ?? []}
            rowKey={(s) => s.id}
            loading={list.isPending}
            error={list.isError ? list.error.message : undefined}
            onRetry={() => void list.refetch()}
            emptyTitle="No students found"
            emptyDescription={
              q ? "Try a different search." : "No students in this list."
            }
          />
          {list.data && list.data.total > 0 && (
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
        </>
      )}
    </div>
  );
}
