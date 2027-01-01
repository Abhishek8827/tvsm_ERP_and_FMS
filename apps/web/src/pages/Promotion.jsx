import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  activeClasses,
  activeStreams,
  classLabel,
  streamLabel,
} from "@erp/shared";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { YearConfirmDialog } from "../components/YearConfirmDialog";
import {
  Badge,
  Button,
  Card,
  ErrorState,
  FilterBar,
  Input,
  Pagination,
  Select,
  Spinner,
  StatCard,
  Table,
  useToast,
} from "../components/ui";
import { errorText } from "../lib/rupees";
import {
  OUTCOMES,
  allowedOutcomes,
  bulkTargets,
  effective,
  isAllowed,
  needsStream,
} from "../lib/promotionRules";

const LIMIT = 200;
const streamOptions = () => [
  { value: "", label: "Choose stream" },
  ...activeStreams().map((s) => ({ value: s.key, label: s.label })),
];

export function Promotion() {
  const { role } = useAuth();
  const admin = role === "admin";
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [fyPick, setFyPick] = useState("");
  const [classKey, setClassKey] = useState("");
  const [section, setSection] = useState("");
  const [page, setPage] = useState(1);
  const [edits, setEdits] = useState({}); // id -> { outcome|null, toStream|null } (not saved yet)
  const [bulk, setBulk] = useState("");
  const [askApply, setAskApply] = useState(false);
  const [applyError, setApplyError] = useState("");

  const sessions = useQuery({
    queryKey: ["session"],
    queryFn: () => api("/api/session"),
  });
  const list = useMemo(
    () =>
      [...(sessions.data?.sessions ?? [])].sort((a, b) =>
        a.fy < b.fy ? 1 : -1,
      ),
    [sessions.data],
  );
  // Default: the newest closed year (that is the one that gets promoted), else the oldest open one.
  const fy =
    fyPick ||
    list.find((s) => s.status === "closed")?.fy ||
    [...list].reverse().find((s) => s.status !== "closed")?.fy ||
    "";

  const key = ["promotion", { fy, classKey, section, page }];
  const data = useQuery({
    queryKey: key,
    enabled: !!fy,
    placeholderData: keepPreviousData,
    queryFn: () => {
      const p = new URLSearchParams({ fy, page, limit: LIMIT });
      if (classKey) p.set("classKey", classKey);
      if (section) p.set("section", section);
      return api(`/api/promotion?${p}`);
    },
  });
  const preview = useQuery({
    queryKey: ["promotion", "preview", fy],
    enabled: !!fy && admin,
    queryFn: () => api(`/api/promotion/preview?fy=${fy}`),
  });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["promotion"] });

  const d = data.data;
  const rows = d?.rows ?? [];
  const applied = !!d?.applied;
  const editable = admin && !applied;
  const dirtyIds = Object.keys(edits);
  const blocked = dirtyIds.filter((id) => {
    const r = rows.find((x) => x.id === id);
    return r && needsStream(r, edits[id].outcome) && !edits[id].toStream;
  });

  const setOutcome = (row, outcome) =>
    setEdits((e) => ({
      ...e,
      [row.id]: {
        outcome: outcome || null,
        toStream: effective(row, e).toStream ?? null,
      },
    }));
  const setStream = (row, toStream) =>
    setEdits((e) => ({
      ...e,
      [row.id]: {
        outcome: effective(row, e).outcome,
        toStream: toStream || null,
      },
    }));

  const targets = bulk ? bulkTargets(rows, edits, bulk) : [];
  const applyBulk = () => {
    setEdits((e) => {
      const next = { ...e };
      for (const r of bulkTargets(rows, e, bulk))
        next[r.id] = { outcome: bulk, toStream: null };
      return next;
    });
    setBulk("");
  };

  const save = useMutation({
    mutationFn: async () => {
      const decisions = dirtyIds.map((id) => ({
        studentId: id,
        outcome: edits[id].outcome,
        ...(edits[id].toStream ? { toStream: edits[id].toStream } : {}),
      }));
      for (let i = 0; i < decisions.length; i += 500)
        await api("/api/promotion/decisions", {
          method: "PUT",
          body: { fy, decisions: decisions.slice(i, i + 500) },
        });
      return decisions.length;
    },
    onSuccess: async (n) => {
      setEdits({});
      notify(`${n} outcome(s) saved.`, "success");
      await refresh();
    },
    onError: (e) => notify(errorText(e), "error"),
  });

  const apply = useMutation({
    mutationFn: (v) =>
      api("/api/promotion/apply", { method: "POST", body: { fy, ...v } }),
    onSuccess: async (r) => {
      setAskApply(false);
      notify(
        `Promotion done: ${r.moved} student(s) moved to ${r.toFy}.`,
        "success",
      );
      await refresh();
      await queryClient.invalidateQueries({ queryKey: ["students"] });
    },
    onError: async (e) => {
      setApplyError(errorText(e));
      await refresh(); // a half-done run shows its progress; applying again resumes it
    },
  });

  const columns = [
    { key: "admissionNo", header: "Scholar no", render: (r) => r.admissionNo },
    { key: "name", header: "Name", render: (r) => r.name },
    {
      key: "class",
      header: "Class",
      render: (r) =>
        `${classLabel(r.classKey)}${r.stream ? ` (${streamLabel(r.stream)})` : ""}`,
    },
    { key: "section", header: "Section", render: (r) => r.section ?? "" },
    {
      key: "outcome",
      header: "Outcome",
      render: (r) => {
        const cur = effective(r, edits);
        if (!editable)
          return cur.outcome
            ? (OUTCOMES.find((o) => o.value === cur.outcome)?.label ?? "")
            : "";
        return (
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={`Outcome for ${r.name}`}
              className="min-h-9 rounded-lg border border-line bg-surface px-2 text-sm"
              value={cur.outcome ?? ""}
              onChange={(e) => setOutcome(r, e.target.value)}
            >
              <option value="">Not marked</option>
              {allowedOutcomes(r.classKey).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            {needsStream(r, cur.outcome) && (
              <select
                aria-label={`Stream for ${r.name}`}
                className="min-h-9 rounded-lg border border-line bg-surface px-2 text-sm"
                value={cur.toStream ?? ""}
                onChange={(e) => setStream(r, e.target.value)}
              >
                {streamOptions().map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            )}
            {r.problem && !edits[r.id] && (
              <span className="text-xs text-danger">{r.problem}</span>
            )}
          </div>
        );
      },
    },
  ];

  const counts = d?.counts;
  const pv = preview.data;
  const failing = pv ? pv.checks.filter((c) => !c.ok) : [];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold text-ink">Promotion</h1>
        <p className="text-sm text-ink-muted">
          Mark what happens to every active student at the end of the year.
          Promotion can be applied only after the old year is closed in Session.
        </p>
      </div>

      {sessions.isPending ? (
        <Spinner />
      ) : sessions.isError ? (
        <ErrorState
          message={sessions.error.message}
          onRetry={() => void sessions.refetch()}
        />
      ) : !fy ? (
        <Card>
          <p className="text-sm text-ink-muted">
            No session has been set up yet.
          </p>
        </Card>
      ) : (
        <>
          <FilterBar>
            <Select
              label="Promote from session"
              value={fy}
              options={list.map((s) => ({
                value: s.fy,
                label: `${s.fy}${s.status === "closed" ? " (closed)" : ""}`,
              }))}
              onChange={(e) => {
                setFyPick(e.target.value);
                setPage(1);
                setEdits({});
              }}
            />
            <Select
              label="Class"
              value={classKey}
              options={[
                { value: "", label: "All classes" },
                ...activeClasses().map((c) => ({
                  value: c.key,
                  label: c.label,
                })),
              ]}
              onChange={(e) => {
                setClassKey(e.target.value);
                setPage(1);
              }}
            />
            <Input
              label="Section"
              value={section}
              maxLength={10}
              onChange={(e) => {
                setSection(e.target.value.toUpperCase());
                setPage(1);
              }}
            />
          </FilterBar>

          {counts && (
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <StatCard label="Promote" value={String(counts.promote ?? 0)} />
              <StatCard label="Keep" value={String(counts.keep ?? 0)} />
              <StatCard
                label="Passed out"
                value={String(counts.passed_out ?? 0)}
              />
              <StatCard
                label="Left without TC"
                value={String(counts.left_without_tc ?? 0)}
              />
              <StatCard
                label="Not marked"
                value={String(counts.unmarked ?? 0)}
              />
              <StatCard
                label="Need a fix"
                value={String(counts.invalid ?? 0)}
              />
            </div>
          )}

          {applied ? (
            <Card>
              <p className="text-sm">
                <Badge tone="success">Done</Badge> Promotion of {d.fy} was
                applied to {d.toFy}. This screen is now read-only.
              </p>
            </Card>
          ) : d && !d.fromClosed ? (
            <Card>
              <p className="text-sm text-ink-muted">
                {d.fy} is not closed yet. You can mark outcomes now and save
                them, but Apply stays off until the year is closed in Session.
              </p>
            </Card>
          ) : null}

          {editable && rows.length > 0 && (
            <Card>
              <div className="flex flex-wrap items-end gap-3">
                <Select
                  label={`Mark all unmarked ${classKey ? `in ${classLabel(classKey)}` : "shown"} as`}
                  value={bulk}
                  options={[
                    { value: "", label: "Choose outcome" },
                    ...OUTCOMES.filter((o) =>
                      rows.some((r) => isAllowed(r.classKey, o.value)),
                    ),
                  ]}
                  onChange={(e) => setBulk(e.target.value)}
                />
                <Button
                  variant="secondary"
                  disabled={!bulk || targets.length === 0}
                  onClick={applyBulk}
                >
                  Set {bulk ? targets.length : ""} student(s)
                </Button>
                <p className="text-xs text-ink-muted">
                  Only students with no outcome are changed. Marked students are
                  never overwritten.
                </p>
              </div>
            </Card>
          )}

          <Table
            columns={columns}
            rows={rows}
            rowKey={(r) => r.id}
            loading={data.isPending}
            error={data.isError ? data.error.message : undefined}
            onRetry={() => void data.refetch()}
            emptyTitle="No active students found"
            emptyDescription="Change the class or section filter."
          />
          {d && d.total > LIMIT && (
            <Pagination
              page={page}
              pageSize={LIMIT}
              total={d.total}
              onPageChange={setPage}
              pageSizes={[LIMIT]}
            />
          )}

          {editable && (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                loading={save.isPending}
                disabled={dirtyIds.length === 0 || blocked.length > 0}
                onClick={() => save.mutate()}
              >
                Save draft{dirtyIds.length ? ` (${dirtyIds.length})` : ""}
              </Button>
              {blocked.length > 0 && (
                <span className="text-xs text-danger">
                  Choose a stream for {blocked.length} student(s) going to class
                  11.
                </span>
              )}
            </div>
          )}

          {admin && pv && !applied && (
            <Card>
              <h3 className="text-sm font-semibold text-ink">
                Before applying
              </h3>
              <ul className="mt-2 flex flex-col gap-2">
                {pv.checks.map((k) => (
                  <li key={k.key} className="flex items-start gap-2 text-sm">
                    <Badge tone={k.ok ? "success" : "danger"}>
                      {k.ok ? "OK" : "Fix"}
                    </Badge>
                    <span>
                      {k.label}
                      {!k.ok && k.detail ? (
                        <span className="block text-xs text-ink-muted">
                          {k.detail}
                        </span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-3">
                <Button
                  variant="danger"
                  disabled={
                    !pv.ready || failing.length > 0 || dirtyIds.length > 0
                  }
                  onClick={() => {
                    setApplyError("");
                    setAskApply(true);
                  }}
                >
                  {d?.run?.status === "failed" || d?.run?.status === "applying"
                    ? "Resume promotion"
                    : "Apply promotion"}
                </Button>
                {dirtyIds.length > 0 && (
                  <p className="mt-1 text-xs text-ink-muted">
                    Save your draft first.
                  </p>
                )}
              </div>
            </Card>
          )}
          {!admin && (
            <p className="text-sm text-ink-muted">
              Only the Admin can mark or apply promotion.
            </p>
          )}
        </>
      )}

      <YearConfirmDialog
        open={askApply}
        title={`Apply promotion for ${fy}?`}
        year={fy}
        confirmLabel="Apply promotion"
        busy={apply.isPending}
        error={applyError}
        onConfirm={(v) => apply.mutate(v)}
        onClose={() => setAskApply(false)}
      >
        <p>
          Students move to their new class in {pv?.toFy ?? "the next year"} and
          fees are added for the months already started. This is done once and
          cannot be undone.
        </p>
      </YearConfirmDialog>
    </div>
  );
}
