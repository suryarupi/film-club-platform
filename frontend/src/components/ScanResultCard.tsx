import type { ScanResult } from '../api';
import { fmtDate, fmtTime } from '../utils';

const REASONS: Record<string, string> = {
  INVALID_SIGNATURE: 'This is not a genuine ticket.',
  NOT_FOUND: 'No such ticket exists.',
  WRONG_SCREENING: 'This ticket is for a different screening.',
  CANCELLED: 'This ticket was cancelled.',
  SCREENING_CANCELLED: 'This screening was cancelled.',
};

interface Props { result: ScanResult; busy?: boolean; onMarkEntry?: () => void; onNext: () => void; nextLabel?: string }

/** Big, unmissable result for the entrance: green = let them in, amber = already used, red = do not admit. */
export default function ScanResultCard({ result, busy, onMarkEntry, onNext, nextLabel = 'Scan next ticket' }: Props) {
  const entered = result.ok && result.checkedInAt !== null;
  const used = !result.ok && result.reason === 'ALREADY_USED';
  const t = result.ok ? result : result.ticket;
  const tone = result.ok ? 'bg-emerald-600' : used ? 'bg-amber-500 text-ink' : 'bg-red-600';
  const title = entered ? '✓ ENTRY RECORDED' : result.ok ? '✓ VALID TICKET' : used ? '⚠ ALREADY USED' : '✕ INVALID TICKET';
  const sub = result.ok
    ? entered ? `Checked in at ${fmtTime(result.checkedInAt!)}` : 'Check the film and seats, then mark entry.'
    : used ? `First scanned at ${result.firstScannedAt ? fmtTime(result.firstScannedAt) : 'an earlier time'}. Entry already recorded: do not admit again.`
    : REASONS[result.reason] ?? 'This ticket cannot be used.';

  return (
    <section aria-live="assertive" className="overflow-hidden rounded-2xl border border-line bg-panel">
      <div role="alert" className={`px-5 py-8 text-center text-white ${tone}`}>
        <p className="font-display text-5xl leading-none sm:text-6xl">{title}</p>
        <p className="mx-auto mt-3 max-w-sm text-base font-medium">{sub}</p>
      </div>
      {t && (
        <div className="space-y-4 p-5">
          <div>
            <p className="font-display text-3xl">{t.film}</p>
            <p className="text-sm text-muted">{fmtDate(t.startsAt)} · {fmtTime(t.startsAt)} · {t.venue}</p>
            {!result.ok && result.reason === 'WRONG_SCREENING' && <p className="mt-1 text-sm font-semibold text-amber-300">Not tonight's screening. Send them to the right one.</p>}
          </div>
          <div>
            <p className="text-xs tracking-widest text-muted">SEATS · {t.attendees.length} {t.attendees.length === 1 ? 'PERSON' : 'PEOPLE'}</p>
            <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
              {t.attendees.map((a) => (
                <li key={a.seat} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="font-display text-2xl text-gold">{a.seat}</span>
                  <span className="text-right text-sm"><span className="block font-semibold">{a.rollNumber}</span>{a.name && <span className="text-muted">{a.name}</span>}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <div className="flex flex-col gap-3 p-5 pt-0">
        {result.ok && !entered && onMarkEntry && (
          <button disabled={busy} onClick={onMarkEntry} className="rounded-xl bg-emerald-500 py-5 text-2xl font-bold text-ink disabled:opacity-50">{busy ? 'Recording…' : 'Mark Entry'}</button>
        )}
        <button disabled={busy} onClick={onNext} className="rounded-xl border border-line py-4 text-lg font-semibold hover:border-gold disabled:opacity-50">{nextLabel}</button>
      </div>
    </section>
  );
}
