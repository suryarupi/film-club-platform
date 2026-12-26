import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import jsQR from 'jsqr';
import { ApiError, api, type ScanResult } from '../api';
import { useAuth } from '../auth';
import { useLoad } from '../hooks';
import { extractToken } from '../scanCode';
import { fmtDay, fmtTime } from '../utils';
import ScanResultCard from '../components/ScanResultCard';

const KEY = 'fc_scan_screening';
const read = () => { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } };

export default function Scan() {
  const { user, expire } = useAuth();
  const list = useLoad(api.getScreenings, []);
  const [screeningId, setScreeningId] = useState(read);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [manual, setManual] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const tokenRef = useRef('');

  const screenings = (list.data ?? []).filter((s) => s.status !== 'COMPLETED' && s.status !== 'CANCELLED');
  const sid = screeningId || undefined;

  const fail = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) { expire(); return; }
    setError((e as Error).message);
  }, [expire]);

  const check = useCallback(async (text: string) => {
    const token = extractToken(text);
    tokenRef.current = token;
    setBusy(true); setError('');
    try { setResult(await api.validate(token, sid)); } catch (e) { fail(e); } finally { setBusy(false); }
  }, [sid, fail]);
  const checkRef = useRef(check);
  checkRef.current = check;

  // Camera: look at the video a few times a second until a QR code is found, then stop and check it.
  useEffect(() => {
    if (!scanning) return;
    let stop = false, raf = 0, stream: MediaStream | undefined;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('NO_CAMERA_API');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();
        const tick = () => {
          if (stop) return;
          if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth) {
            const k = Math.min(1, 640 / video.videoWidth);
            canvas.width = Math.round(video.videoWidth * k); canvas.height = Math.round(video.videoHeight * k);
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
            if (code?.data) { setScanning(false); checkRef.current(code.data); return; }
          }
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch (e) {
        const name = (e as Error).name;
        setError(name === 'NotAllowedError' ? 'Camera permission was denied. Allow the camera for this site, or type the ticket code below.'
          : (e as Error).message === 'NO_CAMERA_API' ? 'This page cannot use the camera. Phones only allow it on https pages (or localhost). Type the ticket code below instead.'
          : 'Could not start the camera. Type the ticket code below instead.');
        setScanning(false);
      }
    })();
    return () => { stop = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); };
  }, [scanning]);

  const markEntry = async () => {
    setBusy(true); setError('');
    try { setResult(await api.checkIn(tokenRef.current, sid)); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const next = () => { setResult(null); setError(''); setManual(''); setScanning(true); };
  const submitManual = (e: FormEvent) => { e.preventDefault(); if (manual.trim()) check(manual); };
  const choose = (id: string) => { setScreeningId(id); try { localStorage.setItem(KEY, id); } catch { /* private mode */ } };

  return (
    <div className="mx-auto max-w-md px-4 py-8">
      <h1 className="font-display text-5xl">Ticket scanner</h1>
      <p className="text-sm text-muted">Signed in as {user?.username}</p>

      {!result && (
        <>
          <label htmlFor="sc" className="mt-6 block text-sm font-medium">Tonight's screening</label>
          <select id="sc" value={screeningId} onChange={(e) => choose(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-panel px-3 py-3 text-base">
            <option value="">Any screening (use the ticket's own)</option>
            {screenings.map((s) => <option key={s.id} value={s.id}>{s.filmName} · {fmtDay(s.startsAt)} {fmtTime(s.startsAt)}</option>)}
          </select>
          <p className="mt-1 text-xs text-muted">Choose one so tickets for other films are rejected.</p>

          <div className="mt-6">
            {scanning ? (
              <div>
                <div className="relative overflow-hidden rounded-2xl border border-line bg-black">
                  <video ref={videoRef} playsInline muted className="aspect-square w-full object-cover" />
                  <div aria-hidden className="pointer-events-none absolute inset-8 rounded-2xl border-4 border-gold/80" />
                </div>
                <p role="status" className="mt-3 text-center text-muted">Point the camera at the ticket's QR code…</p>
                <button onClick={() => setScanning(false)} className="mt-3 w-full rounded-xl border border-line py-4 text-lg font-semibold">Stop scanner</button>
              </div>
            ) : (
              <button onClick={() => { setError(''); setScanning(true); }} disabled={busy} className="w-full rounded-xl bg-gold py-6 text-2xl font-bold text-ink disabled:opacity-50">START SCANNER</button>
            )}
          </div>

          {busy && <p role="status" className="mt-4 text-center text-muted">Checking ticket…</p>}
          {error && <p role="alert" className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</p>}

          <form onSubmit={submitManual} className="mt-8 border-t border-line pt-6">
            <label htmlFor="code" className="text-sm font-medium">Can't scan? Type or paste the ticket code</label>
            <div className="mt-1 flex gap-2">
              <input id="code" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Ticket code or link" autoCapitalize="none" autoCorrect="off"
                className="min-w-0 flex-1 rounded-lg border border-line bg-panel px-3 py-3 text-base" />
              <button disabled={busy || !manual.trim()} className="rounded-lg border border-line px-4 font-semibold hover:border-gold disabled:opacity-40">Check</button>
            </div>
          </form>
        </>
      )}

      {result && <div className="mt-6"><ScanResultCard result={result} busy={busy} onMarkEntry={markEntry} onNext={next} />
        {error && <p role="alert" className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</p>}</div>}
    </div>
  );
}
