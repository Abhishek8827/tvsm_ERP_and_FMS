import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { applyClassSetup } from "@erp/shared";
import { api } from "../api/client";
import { ClassTeachersCard } from "../components/ClassTeachersCard";
import {
  Button,
  Card,
  ErrorState,
  Input,
  Spinner,
  useToast,
} from "../components/ui";

const toStreamRows = (streams) =>
  streams.map((s) => ({
    key: s.key,
    standard: s.standardLabel,
    label: s.label === s.standardLabel ? "" : s.label,
    enabled: s.enabled,
    students: s.students ?? 0,
  }));

const toRows = (classes) =>
  classes.map((c) => ({
    key: c.key,
    standard: c.standardLabel,
    // Show the name only when the school changed it; empty = the standard name.
    label: c.label === c.standardLabel ? "" : c.label,
    enabled: c.enabled,
    sections: c.sections.join(", "),
    students: c.students ?? 0,
  }));

/**
 * Admin: which classes this school runs, what it calls them and the sections of each. A class with
 * active students cannot be switched off and a section with active students cannot be removed (the
 * server checks too). Students, fees and receipts keep the class KEY, so renaming is safe.
 */
export function ClassSetup() {
  const setup = useQuery({
    queryKey: ["class-setup-page"],
    queryFn: () => api("/api/classes"),
    retry: false,
  });
  if (setup.isPending) return <Spinner label="Loading classes" />;
  if (setup.isError)
    return (
      <ErrorState
        message={setup.error.message}
        onRetry={() => void setup.refetch()}
      />
    );
  return (
    <div className="flex flex-col gap-4">
      <ClassForm
        initial={setup.data.classes}
        initialStreams={setup.data.streams ?? []}
      />
      <ClassTeachersCard classes={setup.data.classes} />
    </div>
  );
}

function ClassForm({ initial, initialStreams }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [rows, setRows] = useState(() => toRows(initial));
  const [streams, setStreams] = useState(() => toStreamRows(initialStreams));
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: (body) => api("/api/classes", { method: "PUT", body }),
    onSuccess: async (data) => {
      // Other screens read the list when they open, so they see the change straight away.
      applyClassSetup({ classes: data.classes, streams: data.streams });
      queryClient.setQueryData(["class-setup"], data);
      await queryClient.invalidateQueries({ queryKey: ["class-setup-page"] });
      setRows(toRows(data.classes));
      setStreams(toStreamRows(data.streams ?? []));
      setError("");
      notify("Classes saved.", "success");
    },
    onError: (e) => setError(e.message),
  });

  const change = (key, patch) =>
    setRows((list) =>
      list.map((r) => (r.key === key ? { ...r, ...patch } : r)),
    );

  function onSubmit(e) {
    e.preventDefault();
    if (!rows.some((r) => r.enabled)) {
      setError("At least one class must stay on.");
      return;
    }
    setError("");
    save.mutate({
      classes: rows.map((r) => ({
        key: r.key,
        label: r.label.trim(),
        enabled: r.enabled,
        sections: r.sections
          .split(/[,\s]+/)
          .map((s) => s.trim())
          .filter(Boolean),
      })),
      streams: streams.map((s) => ({
        key: s.key,
        label: s.label.trim(),
        enabled: s.enabled,
      })),
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-ink">Classes & sections</h1>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save changes"}
        </Button>
      </div>
      <p className="text-sm text-ink-muted">
        Switch on only the classes your school runs. You can give a class your
        own name (leave it empty to keep the standard name) and list its
        sections, like A, B, C. When a class has a list, students can only be
        put in those sections. Leave the list empty to allow any section. A
        class with active students cannot be switched off. Every change is
        recorded in the audit log.
      </p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <Card title="Your classes">
        <div className="flex flex-col gap-3">
          {rows.map((r) => (
            <div
              key={r.key}
              className="grid items-end gap-3 sm:grid-cols-[auto_1fr_1fr]"
            >
              <label className="flex items-center gap-2 pb-2 text-sm text-ink">
                <input
                  type="checkbox"
                  aria-label={`${r.standard} is on`}
                  checked={r.enabled}
                  onChange={(e) => change(r.key, { enabled: e.target.checked })}
                />
                {`${r.standard} is on`}
                {r.students > 0 && (
                  <span className="text-xs text-ink-muted">
                    ({r.students} student{r.students === 1 ? "" : "s"})
                  </span>
                )}
              </label>
              <Input
                label={`${r.standard} - name`}
                placeholder={r.standard}
                maxLength={20}
                value={r.label}
                onChange={(e) => change(r.key, { label: e.target.value })}
              />
              <Input
                label={`${r.standard} - sections`}
                placeholder="A, B, C"
                value={r.sections}
                onChange={(e) => change(r.key, { sections: e.target.value })}
              />
            </div>
          ))}
        </div>
      </Card>
      <Card title="Streams (11th and 12th)">
        <div className="flex flex-col gap-3">
          {streams.map((s) => (
            <div
              key={s.key}
              className="grid items-end gap-3 sm:grid-cols-[auto_1fr]"
            >
              <label className="flex items-center gap-2 pb-2 text-sm text-ink">
                <input
                  type="checkbox"
                  aria-label={`${s.standard} stream is on`}
                  checked={s.enabled}
                  onChange={(e) =>
                    setStreams((list) =>
                      list.map((x) =>
                        x.key === s.key
                          ? { ...x, enabled: e.target.checked }
                          : x,
                      ),
                    )
                  }
                />
                {`${s.standard} stream is on`}
                {s.students > 0 && (
                  <span className="text-xs text-ink-muted">
                    ({s.students} student{s.students === 1 ? "" : "s"})
                  </span>
                )}
              </label>
              <Input
                label={`${s.standard} stream - name`}
                placeholder={s.standard}
                maxLength={20}
                value={s.label}
                onChange={(e) =>
                  setStreams((list) =>
                    list.map((x) =>
                      x.key === s.key ? { ...x, label: e.target.value } : x,
                    ),
                  )
                }
              />
            </div>
          ))}
        </div>
      </Card>
    </form>
  );
}
