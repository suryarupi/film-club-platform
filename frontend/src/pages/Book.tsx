import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError, api, type FormField, type PersonInput, type Seat } from '../api';
import { useLiveSeats, useLoad } from '../hooks';
import { STATUS, fmtDate, fmtTime, loadProfile, saveProfile, saveTicket, uuid } from '../utils';
import { ErrorBox, Loading } from '../components/Feedback';
import SeatMap from '../components/SeatMap';

const STEPS = ['People', 'Seats', 'Details', 'Review'];
const BASE_FIELDS: FormField[] = [
  { key: 'rollNumber', label: 'College roll number', type: 'text', required: true, validation: { pattern: '^[A-Za-z0-9-]{3,20}$' } },
  { key: 'department', label: 'Department', type: 'text', required: true, validation: { maxLength: 50 } },
];
type Person = Record<string, string>;
// These errors send the student back to the details step.
const DETAIL_ERRORS = ['INVALID_FORM', 'ROLL_ALREADY_BOOKED', 'ROLL_NOT_ELIGIBLE', 'DUPLICATE_ROLL', 'ATTENDEES_MISMATCH'];

// Friendly client-side checks. The server repeats every check and is the real authority.
function check(f: FormField, raw: string): string {
  const v = raw.trim();
  if (!v) return f.required ? 'This field is required.' : '';
  const r = f.validation;
  if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return 'Enter a valid email address.';
  if (f.type === 'phone' && !/^[0-9+\-\s]{7,15}$/.test(v)) return 'Enter a valid phone number.';
  if (f.type === 'number' && !/^-?\d+(\.\d+)?$/.test(v)) return 'Enter a number.';
  if (f.type === 'select' && !r.options?.includes(v)) return 'Choose one of the options.';
  if (r.minLength != null && v.length < r.minLength) return `Use at least ${r.minLength} characters.`;
  if (r.maxLength != null && v.length > r.maxLength) return `Use at most ${r.maxLength} characters.`;
  if (r.pattern && !new RegExp(r.pattern, f.key === 'rollNumber' ? 'i' : '').test(v)) return 'This does not match the expected format.';
  return '';
}

function Field({ f, idPrefix, value, error, onChange }: { f: FormField; idPrefix: string; value: string; error?: string; onChange: (v: string) => void }) {
  const id = `${idPrefix}-${f.key}`, errId = `${id}-err`;
  const cls = 'mt-1 w-full rounded-lg border border-line bg-ink px-3 py-2.5 text-base';
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium">
        {f.label}{f.required ? <span aria-hidden className="text-gold"> *</span> : <span className="text-muted"> (optional)</span>}
      </label>
      {f.type === 'select' ? (
        <select id={id} value={value} className={cls} aria-required={f.required} aria-invalid={!!error} aria-describedby={error ? errId : undefined} onChange={(e) => onChange(e.target.value)}>
          <option value="">Select…</option>
          {f.validation.options?.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      ) : (
        <input id={id} value={value} className={cls} aria-required={f.required} aria-invalid={!!error} aria-describedby={error ? errId : undefined}
          type={f.type === 'email' ? 'email' : 'text'} inputMode={f.type === 'phone' ? 'tel' : f.type === 'number' ? 'numeric' : f.type === 'email' ? 'email' : undefined}
          autoComplete="off" onChange={(e) => onChange(e.target.value)} />
      )}
      {f.hint && !error && <p className="mt-1 text-xs text-muted">{f.hint}</p>}
      {error && <p id={errId} role="alert" className="mt-1 text-sm text-red-300">{error}</p>}
    </div>
  );
}

export default function Book() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const sc = useLoad(() => api.getScreening(id), [id]);
  const cfg = useLoad(api.getConfig, []); // the college's roll number format
  const [seats, setSeats] = useState<Seat[] | null>(null);
  const [seatErr, setSeatErr] = useState('');
  const [step, setStep] = useState(0);
  const [size, setSize] = useState<number | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const profile = useMemo(loadProfile, []);
  // One entry per seat: people[0] is you, the rest are the people you are booking for.
  const [people, setPeople] = useState<Person[]>([{ rollNumber: profile.rollNumber ?? '', department: profile.department ?? '' }]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [slow, setSlow] = useState(false);
  const key = useRef(uuid()); // one key per booking attempt: double clicks and retries can never create two bookings
  const pickedRef = useRef<string[]>([]);
  pickedRef.current = picked;
  const stepRef = useRef(0);
  stepRef.current = step;

  const refreshSeats = useCallback(async () => {
    try {
      const s = await api.getSeats(id);
      setSeats(s); setSeatErr('');
      const free = pickedRef.current.filter((p) => s.find((x) => x.id === p)?.state === 'AVAILABLE');
      if (free.length < pickedRef.current.length) {
        setPicked(free);
        setNotice('A seat you picked was just booked by someone else. Please choose again.');
        if (stepRef.current > 1) setStep(1); // a chosen seat is gone: go back to the seat map
      }
    } catch (e) { setSeatErr((e as Error).message); }
  }, [id]);
  useEffect(() => { refreshSeats(); }, [refreshSeats]);
  useLiveSeats(id, refreshSeats); // seats update the moment someone else books; the timer is only a safety net
  useEffect(() => {
    const t = setInterval(refreshSeats, 30000);
    return () => clearInterval(t);
  }, [refreshSeats]);

  const s = sc.data;
  const rollPattern = cfg.data?.rollNumberPattern ?? BASE_FIELDS[0]!.validation.pattern;
  const rollHint = cfg.data?.rollNumberHelp;
  const fields = useMemo(() => [
    { ...BASE_FIELDS[0]!, validation: { pattern: rollPattern }, hint: rollHint },
    ...BASE_FIELDS.slice(1),
    ...(s?.formFields ?? []).filter((f) => !BASE_FIELDS.some((b) => b.key === f.key)),
  ], [s, rollPattern, rollHint]);

  if (sc.loading) return <Loading label="Loading…" />;
  if (sc.error || !s) return <ErrorBox message={sc.error || 'Screening not found.'} onRetry={sc.reload} />;
  if (!STATUS[s.status].canBook)
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <h1 className="font-display text-4xl">{STATUS[s.status].label}</h1>
        <p className="mt-2 text-muted">You can't book seats for this screening right now.</p>
        <Link to={`/screenings/${s.id}`} className="mt-6 inline-block rounded-lg bg-gold px-5 py-2.5 font-semibold text-ink">Back to screening</Link>
      </div>
    );

  // Seats in reading order. Person k gets seat k, both here and on the server.
  const pickedSeats = (seats ?? []).filter((x) => picked.includes(x.id)).sort((a, b) => a.y - b.y || a.x - b.x);

  const toggle = (seat: Seat) => {
    if (picked.includes(seat.id)) { setPicked(picked.filter((p) => p !== seat.id)); return; }
    if (size && picked.length >= size) { setNotice(`You can select up to ${size} seat${size > 1 ? 's' : ''}. Tap a selected seat to remove it.`); return; }
    setNotice(''); setPicked([...picked, seat.id]);
  };

  const goDetails = () => { setPeople((p) => Array.from({ length: size ?? 1 }, (_, i) => p[i] ?? {})); setNotice(''); setStep(2); };
  const setValue = (i: number, k: string, v: string) => setPeople((ps) => ps.map((p, n) => (n === i ? { ...p, [k]: v } : p)));

  const validateDetails = () => {
    const e: Record<string, string> = {};
    const seen = new Map<string, number>();
    people.forEach((p, i) => {
      for (const f of fields) { const m = check(f, p[f.key] ?? ''); if (m) e[`${i}.${f.key}`] = m; }
      const roll = (p.rollNumber ?? '').trim().toUpperCase();
      if (roll && !e[`${i}.rollNumber`]) {
        if (seen.has(roll)) e[`${i}.rollNumber`] = `Same roll number as Person ${seen.get(roll)! + 1}. Each person needs their own.`;
        else seen.set(roll, i);
      }
    });
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const extras = (p: Person) => {
    const o: Record<string, string> = {};
    for (const f of fields) if (f.key !== 'rollNumber' && f.key !== 'department' && p[f.key]?.trim()) o[f.key] = p[f.key]!.trim();
    return o;
  };
  const person = (p: Person): PersonInput => ({
    rollNumber: p.rollNumber!.trim(), department: p.department!.trim(), name: p.name?.trim() || undefined, email: p.email?.trim() || undefined,
  });

  const submit = async () => {
    setSubmitting(true); setNotice('');
    const timer = setTimeout(() => setSlow(true), 3000);
    try {
      const [me, ...others] = people;
      const r = await api.createBooking(id, pickedSeats.map((x) => x.id), person(me!), extras(me!),
        others.map((p) => ({ ...person(p), formData: extras(p) })), key.current);
      saveProfile({ rollNumber: me!.rollNumber!.trim(), department: me!.department!.trim() });
      saveTicket({ token: r.ticketToken, film: s.filmName, seats: r.seats, startsAt: s.startsAt });
      nav(`/ticket/${encodeURIComponent(r.ticketToken)}`, { replace: true });
    } catch (e) {
      const err = e as ApiError;
      setNotice(err.message);
      if (err.code === 'SEAT_TAKEN' || err.code === 'SEAT_NOT_BOOKABLE') { setPicked([]); await refreshSeats(); setStep(1); }
      else if (DETAIL_ERRORS.includes(err.code)) setStep(2);
    } finally { clearTimeout(timer); setSubmitting(false); setSlow(false); }
  };

  const btn = 'rounded-lg px-6 py-3 font-semibold transition disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <Link to={`/screenings/${s.id}`} className="text-sm text-muted hover:text-gold">← {s.filmName}</Link>
      <h1 className="mt-4 font-display text-5xl">Book your seats</h1>
      <ol className="mt-6 flex gap-2 text-xs" aria-label="Progress">
        {STEPS.map((n, i) => (
          <li key={n} aria-current={i === step ? 'step' : undefined}
            className={`flex-1 rounded-full border px-3 py-1.5 text-center ${i === step ? 'border-gold bg-gold text-ink font-semibold' : i < step ? 'border-gold/50 text-gold' : 'border-line text-muted'}`}>
            {i < step ? '✓ ' : `${i + 1}. `}{n}
          </li>
        ))}
      </ol>

      <div aria-live="polite" className="mt-4 min-h-6">
        {notice && <p role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">{notice}</p>}
      </div>

      {step === 0 && (
        <section className="mt-4">
          <h2 className="text-xl font-semibold">How many people are coming?</h2>
          <p className="mt-1 text-sm text-muted">Each person gets a seat and needs their own roll number. Everyone can attend a screening only once.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            {s.allowedBookingSizes.map((n) => (
              <button key={n} aria-pressed={size === n} onClick={() => { setSize(n); setPicked(picked.slice(0, n)); }}
                className={`${btn} border ${size === n ? 'border-gold bg-gold text-ink' : 'border-line hover:border-gold'}`}>{n === 1 ? '1 Person' : `${n} People`}</button>
            ))}
          </div>
          <div className="mt-8"><button disabled={!size} onClick={() => { setNotice(''); setStep(1); }} className={`${btn} bg-gold text-ink`}>Choose seats</button></div>
        </section>
      )}

      {step === 1 && (
        <section className="mt-4">
          <h2 className="text-xl font-semibold">Pick {size} seat{size === 1 ? '' : 's'}</h2>
          <p className="text-sm text-muted">Selected {picked.length} of {size}{pickedSeats.length > 0 && `: ${pickedSeats.map((x) => x.label).join(', ')}`}</p>
          <div className="mt-6">
            {!seats && !seatErr && <Loading label="Checking seat availability…" />}
            {seatErr && <ErrorBox message={seatErr} onRetry={refreshSeats} />}
            {seats && <SeatMap seats={seats} selected={picked} onToggle={toggle} />}
          </div>
          <div className="mt-8 flex gap-3">
            <button onClick={() => setStep(0)} className={`${btn} border border-line`}>Back</button>
            <button disabled={picked.length !== size} onClick={goDetails} className={`${btn} bg-gold text-ink`}>Continue</button>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="mt-4">
          <h2 className="text-xl font-semibold">{people.length === 1 ? 'Your details' : `Details for all ${people.length} people`}</h2>
          {cfg.data?.rollListActive && <p className="mt-1 text-sm text-muted">Only roll numbers on the club's student list can book.</p>}
          {people.length > 1 && <p className="mt-1 text-sm text-muted">Person 1 is you. Add the people you are booking for. Each seat needs a different roll number.</p>}
          {people.map((p, i) => (
            <fieldset key={i} className="mt-5 rounded-xl border border-line bg-panel p-4 sm:p-5">
              <legend className="px-2 font-display text-2xl text-gold">Person {i + 1}{i === 0 ? ' (you)' : ''} · Seat {pickedSeats[i]?.label}</legend>
              <div className="space-y-4">
                {fields.map((f) => (
                  <Field key={f.key} f={f} idPrefix={`p${i}`} value={p[f.key] ?? ''} error={errors[`${i}.${f.key}`]} onChange={(v) => setValue(i, f.key, v)} />
                ))}
              </div>
            </fieldset>
          ))}
          <div className="mt-8 flex gap-3">
            <button onClick={() => setStep(1)} className={`${btn} border border-line`}>Back</button>
            <button onClick={() => { if (validateDetails()) { setNotice(''); setStep(3); } }} className={`${btn} bg-gold text-ink`}>Review booking</button>
          </div>
        </section>
      )}

      {step === 3 && (
        <section className="mt-4">
          <h2 className="text-xl font-semibold">Review and confirm</h2>
          <dl className="mt-4 divide-y divide-line rounded-xl border border-line bg-panel text-sm">
            {([['Film', s.filmName], ['Date', fmtDate(s.startsAt)], ['Time', fmtTime(s.startsAt)], ['Venue', s.venue.name]] as [string, string][]).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 px-4 py-3"><dt className="text-muted">{k}</dt><dd className="text-right font-medium">{v}</dd></div>
            ))}
          </dl>
          {people.map((p, i) => (
            <dl key={i} className="mt-4 divide-y divide-line rounded-xl border border-line bg-panel text-sm">
              <div className="px-4 py-2 font-display text-xl text-gold">Person {i + 1}{i === 0 ? ' (you)' : ''} · Seat {pickedSeats[i]?.label}</div>
              {fields.map((f) => (
                <div key={f.key} className="flex justify-between gap-4 px-4 py-2.5"><dt className="text-muted">{f.label}</dt><dd className="text-right font-medium">{p[f.key]?.trim() || '—'}</dd></div>
              ))}
            </dl>
          ))}
          <p className="mt-3 text-sm text-muted">This screening is free. One QR ticket covers everyone in this booking.</p>
          {slow && <p role="status" className="mt-3 text-sm text-amber-200">High traffic right now. Your request is being processed. Please don't close this page.</p>}
          <div className="mt-6 flex gap-3">
            <button disabled={submitting} onClick={() => setStep(2)} className={`${btn} border border-line`}>Back</button>
            <button disabled={submitting} onClick={submit} className={`${btn} bg-gold text-ink`}>{submitting ? 'Booking…' : 'Confirm booking'}</button>
          </div>
        </section>
      )}
    </div>
  );
}
