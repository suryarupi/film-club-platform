import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError, api, type ScanResult } from '../api';
import { useAuth } from '../auth';
import { ErrorBox, Loading } from '../components/Feedback';
import ScanResultCard from '../components/ScanResultCard';
import { extractToken } from '../scanCode';

// This is where a ticket's QR code leads when someone opens it with a normal phone camera.
// Only signed-in staff see ticket details (App wraps this page in RequireStaff).
export default function Validate() {
  const token = extractToken(useParams().token ?? '');
  const { expire } = useAuth();
  const screening = (() => { try { return localStorage.getItem('fc_scan_screening') || undefined; } catch { return undefined; } })();
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const fail = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) expire(); // session ended: RequireStaff sends them to sign in
    setError((e as Error).message);
  }, [expire]);

  const check = useCallback(() => {
    setError(''); setResult(null);
    api.validate(token, screening).then(setResult).catch(fail);
  }, [token, screening, fail]);
  useEffect(check, [check]);

  const markEntry = async () => {
    setBusy(true); setError('');
    try { setResult(await api.checkIn(token, screening)); } catch (e) { fail(e); } finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-8">
      <h1 className="mb-4 font-display text-4xl">Ticket check</h1>
      {error && <ErrorBox message={error} onRetry={check} />}
      {!error && !result && <Loading label="Checking ticket…" />}
      {result && <ScanResultCard result={result} busy={busy} onMarkEntry={markEntry} onNext={() => { window.location.assign('/scan'); }} nextLabel="Open scanner" />}
      <p className="mt-6 text-center text-sm text-muted"><Link to="/scan" className="underline">Go to the scanner</Link></p>
    </div>
  );
}
