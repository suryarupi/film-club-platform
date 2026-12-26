import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, type Me } from './api';

interface Auth { user: Me | null; loading: boolean; login: (u: string, p: string) => Promise<Me>; logout: () => Promise<void>; expire: () => void }
const Ctx = createContext<Auth | null>(null);
const HINT = 'fc_staff'; // students never sign in, so only devices that signed in before ask the server "who am I?"

const getHint = () => { try { return localStorage.getItem(HINT) === '1'; } catch { return false; } };
const setHint = (on: boolean) => { try { on ? localStorage.setItem(HINT, '1') : localStorage.removeItem(HINT); } catch { /* private mode */ } };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(getHint());
  useEffect(() => {
    if (!getHint()) return;
    api.me().then((me) => { setUser(me); if (!me) setHint(false); }).catch(() => setUser(null)).finally(() => setLoading(false));
  }, []);
  const value = useMemo<Auth>(() => ({
    user, loading,
    login: async (u, p) => { const me = await api.login(u, p); setHint(true); setUser(me); return me; },
    logout: async () => { try { await api.logout(); } finally { setHint(false); setUser(null); } },
    expire: () => { setHint(false); setUser(null); },
  }), [user, loading]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth must be used inside AuthProvider');
  return c;
}
