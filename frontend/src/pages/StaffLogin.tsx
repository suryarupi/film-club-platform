import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';

export default function StaffLogin() {
  const { user, login } = useAuth();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/scan';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to={from} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { await login(username.trim(), password); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };
  const cls = 'mt-1 w-full rounded-lg border border-line bg-panel px-3 py-3 text-base';
  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <h1 className="font-display text-5xl">Staff sign in</h1>
      <p className="mt-2 text-sm text-muted">For film club staff and admins. Students don't need to sign in: just show your QR ticket.</p>
      <form onSubmit={submit} className="mt-8 space-y-4">
        <div>
          <label htmlFor="u" className="text-sm font-medium">Username</label>
          <input id="u" value={username} onChange={(e) => setUsername(e.target.value)} className={cls} autoComplete="username" autoCapitalize="none" required />
        </div>
        <div>
          <label htmlFor="p" className="text-sm font-medium">Password</label>
          <input id="p" type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={cls} autoComplete="current-password" required />
        </div>
        {error && <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</p>}
        <button disabled={busy} className="w-full rounded-lg bg-gold py-3 text-lg font-semibold text-ink disabled:opacity-50">{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  );
}
