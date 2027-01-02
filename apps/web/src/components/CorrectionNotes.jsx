import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { dateTimeText } from "../lib/dates";
import { Button, Dialog, ErrorState, Input, Spinner, useToast } from "./ui";

/**
 * Correction notes on a receipt (owner 2027-01-01). A wrong receipt of an earlier day cannot be
 * cancelled, so the Admin writes a note beside it. Everyone who can open the receipt reads the
 * notes; only the Admin (receipt.note) adds one. The receipt itself and its print never change.
 */
export function CorrectionNotes({ receiptId }) {
  const { canDo } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const key = ["receipt-notes", receiptId];
  const notes = useQuery({
    queryKey: key,
    queryFn: () => api(`/api/receipts/${receiptId}/correction-notes`),
  });
  const add = useMutation({
    mutationFn: () =>
      api(`/api/receipts/${receiptId}/correction-notes`, {
        method: "POST",
        body: { note: text },
      }),
    onSuccess: async () => {
      setOpen(false);
      setText("");
      await queryClient.invalidateQueries({ queryKey: key });
      notify("Correction note added.", "success");
    },
    onError: (e) =>
      notify(
        `${e.message}${e.requestId ? ` (ref ${e.requestId})` : ""}`,
        "error",
      ),
  });
  const rowsOf = notes.data?.rows ?? [];
  const mayAdd = canDo("receipt.note");

  return (
    <section
      className="no-print flex flex-col gap-2"
      aria-label="Correction notes"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-card-title text-ink">Correction notes</h2>
        {mayAdd && (
          <Button variant="secondary" onClick={() => setOpen(true)}>
            Add correction note
          </Button>
        )}
      </div>
      {notes.isPending && <Spinner label="Loading notes" />}
      {notes.isError && (
        <ErrorState
          message={notes.error.message}
          onRetry={() => notes.refetch()}
        />
      )}
      {notes.isSuccess && rowsOf.length === 0 && (
        <p className="text-sm text-ink-muted">No correction notes.</p>
      )}
      {notes.isSuccess && rowsOf.length > 0 && (
        <ul className="flex flex-col gap-2">
          {rowsOf.map((n) => (
            <li
              key={n.id}
              className="rounded-compact border border-line bg-surface p-3 text-sm text-ink"
            >
              <p>{n.note}</p>
              <p className="mt-1 text-label text-ink-muted">
                {n.createdByName ?? "Admin"}, {dateTimeText(n.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={open}
        title="Add correction note"
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Close
            </Button>
            <Button
              loading={add.isPending}
              disabled={text.trim().length < 3}
              onClick={() => add.mutate()}
            >
              Save note
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-ink-muted">
          The receipt and its numbers do not change. The note stays beside the
          receipt and cannot be edited or deleted. The audit log records that it
          was added.
        </p>
        <Input
          label="What is wrong, and what is right"
          value={text}
          maxLength={500}
          onChange={(e) => setText(e.target.value)}
        />
      </Dialog>
    </section>
  );
}
