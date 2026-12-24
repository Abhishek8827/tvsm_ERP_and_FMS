import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { Card, ErrorState, Select, Spinner, useToast } from "./ui";
import { errorText } from "../lib/rupees";

/**
 * Admin: the class teacher of each section. A teacher sees only the students of that section, so
 * this is what decides who sees which class. One section has one class teacher and one teacher has
 * one section (the server checks both and says so in words). Saved the moment a name is chosen.
 */
export function ClassTeachersCard({ classes }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const assigned = useQuery({
    queryKey: ["class-teachers"],
    queryFn: () => api("/api/class-teachers"),
  });
  const staff = useQuery({
    queryKey: ["employees", "teaching-active"],
    queryFn: () =>
      api("/api/employees?group=teaching&status=active&pageSize=100"),
  });
  const save = useMutation({
    mutationFn: (body) => api("/api/class-teachers", { method: "PUT", body }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["class-teachers"] });
      notify("Class teacher saved.", "success");
    },
    onError: (e) => notify(errorText(e), "error"),
  });

  // One row per section; a class without sections has one row for the whole class.
  const rows = classes
    .filter((c) => c.enabled)
    .flatMap((c) =>
      (c.sections.length > 0 ? c.sections : [""]).map((section) => ({
        classKey: c.key,
        section,
        label: section ? `${c.label} - ${section}` : c.label,
      })),
    );

  let body;
  if (assigned.isPending || staff.isPending)
    body = <Spinner label="Loading class teachers" />;
  else if (assigned.isError || staff.isError)
    body = (
      <ErrorState
        message={(assigned.error ?? staff.error).message}
        onRetry={() => {
          void assigned.refetch();
          void staff.refetch();
        }}
      />
    );
  else {
    const options = [
      { value: "", label: "No class teacher" },
      ...staff.data.rows.map((e) => ({
        value: e.id,
        label: e.empCode ? `${e.name} (${e.empCode})` : e.name,
      })),
    ];
    const current = (r) =>
      assigned.data.rows.find(
        (a) => a.classKey === r.classKey && a.section === r.section,
      );
    body = (
      <div className="grid gap-3 sm:grid-cols-2">
        {rows.map((r) => {
          const a = current(r);
          return (
            <Select
              key={`${r.classKey}-${r.section}`}
              label={r.label}
              options={options}
              value={a?.employeeId ?? ""}
              disabled={save.isPending}
              error={
                a && !a.employeeActive
                  ? "This staff member has left. Choose a new class teacher."
                  : undefined
              }
              onChange={(e) =>
                save.mutate({
                  classKey: r.classKey,
                  section: r.section,
                  employeeId: e.target.value || null,
                })
              }
            />
          );
        })}
      </div>
    );
  }

  return (
    <Card
      title="Class teachers"
      subtitle="A teacher sees only the students of the section where they are class teacher. Save new sections above first."
    >
      {body}
    </Card>
  );
}
