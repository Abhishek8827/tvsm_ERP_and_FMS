import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api/client';
import { Button, Dialog, ErrorState, Spinner } from '../../components/ui';
import { errorText } from '../../lib/rupees';

/** Which audit entries belong to which settings section (names as written by the server). */
export const SECTION_ENTITIES = {
  accounts: 'opening_balance,bank_account,ReportSettings',
  heads: 'expense_head',
  transport: 'cashbook_settings',
  due: 'fee_structure',
  tc: 'certificate_settings',
  backup: 'backup,backup_restore,hard_reset',
};
export const ALL_ENTITIES = Object.values(SECTION_ENTITIES).join(',');

const when = (d) =>
  new Date(d).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

const short = (v) => {
  if (v === null || v === undefined) return '';
  if (typeof v !== 'object') return String(v);
  return Object.entries(v)
    .map(([k, x]) => `${k}: ${typeof x === 'object' ? JSON.stringify(x) : x}`)
    .join(', ');
};

/** Read-only list of audit entries. Nothing here can change the record. */
export function HistoryDialog({ title, entities, onClose }) {
  const q = useQuery({
    queryKey: ['settings-history', entities],
    queryFn: () => api(`/api/audit-log?entity=${encodeURIComponent(entities)}&pageSize=50`),
  });
  return (
    <Dialog
      open
      title={title}
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {q.isPending && <Spinner label="Loading history" />}
      {q.isError && <ErrorState message={errorText(q.error)} onRetry={() => void q.refetch()} />}
      {q.data && q.data.rows.length === 0 && (
        <p className="text-sm text-ink-muted">No changes have been made yet.</p>
      )}
      {q.data && q.data.rows.length > 0 && (
        <>
          <ul className="flex max-h-96 flex-col divide-y divide-line overflow-auto text-sm">
            {q.data.rows.map((r) => (
              <li key={r.id} className="py-2">
                <p className="text-xs text-ink-muted">
                  {when(r.at)} · {r.userName ?? 'System'} · {r.action} · {r.entity}
                </p>
                {r.oldValue && <p>Before: {short(r.oldValue)}</p>}
                {r.newValue && <p>Now: {short(r.newValue)}</p>}
                {r.reason && <p className="text-ink-muted">Reason: {r.reason}</p>}
              </li>
            ))}
          </ul>
          {q.data.total > q.data.rows.length && (
            <p className="mt-2 text-xs text-ink-muted">
              Showing the latest {q.data.rows.length} of {q.data.total}. The full list is in Audit
              Log.
            </p>
          )}
        </>
      )}
    </Dialog>
  );
}

/** A numbered settings card with a "View History" link. */
export function SettingsSection({ no, id, title, subtitle, children }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="glass rounded-card p-5 shadow-card" aria-labelledby={`sec-${id}`}>
      <header className="mb-4 flex items-start gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand/10 text-sm font-semibold text-brand">
          {no}
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={`sec-${id}`} className="text-base font-semibold text-ink">
            {title}
          </h2>
          <p className="text-sm text-ink-muted">{subtitle}</p>
        </div>
        <Button variant="secondary" onClick={() => setOpen(true)}>
          View History
        </Button>
      </header>
      {children}
      {open && (
        <HistoryDialog
          title={`History: ${title}`}
          entities={SECTION_ENTITIES[id]}
          onClose={() => setOpen(false)}
        />
      )}
    </section>
  );
}
