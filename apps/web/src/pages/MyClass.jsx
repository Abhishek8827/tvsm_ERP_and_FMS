import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { classLabel } from "@erp/shared";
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
  Table,
} from "../components/ui";

/** Teacher: the students of the class where I am class teacher (the server decides which class). */
export function MyClass() {
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);
  const [status, setStatus] = useState("active");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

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
        <Link className="text-brand hover:underline" to={`/my-class/${s.id}`}>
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
    </div>
  );
}
