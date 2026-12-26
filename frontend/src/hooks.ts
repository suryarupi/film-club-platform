import { useEffect, useRef, useState } from 'react';

/** Runs an async loader when deps change. Gives back data, loading, a friendly error, reload (shows the spinner)
 *  and refresh (quietly re-reads in the background, keeping what is on screen). */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, set] = useState<{ data: T | null; error: string; loading: boolean }>({ data: null, error: '', loading: true });
  const [n, setN] = useState(0);
  const quiet = useRef(false);
  useEffect(() => {
    let live = true;
    const wasQuiet = quiet.current;
    quiet.current = false;
    if (!wasQuiet) set((s) => ({ ...s, loading: true, error: '' }));
    fn()
      .then((data) => live && set({ data, error: '', loading: false }))
      .catch((e: Error) => live && set((prev) => (wasQuiet ? prev : { data: null, error: e.message, loading: false })));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return {
    ...state,
    reload: () => setN((x) => x + 1),
    refresh: () => { quiet.current = true; setN((x) => x + 1); },
  };
}

/** Calls onChange whenever the server says seats changed for this screening (a booking or a cancellation).
 *  It also calls it after a dropped connection comes back, so nothing is missed. The database stays the source of truth. */
export function useLiveSeats(screeningId: string, onChange: () => void) {
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    if (!screeningId || typeof EventSource === 'undefined') return;
    const es = new EventSource(`/api/screenings/${screeningId}/stream`);
    let opened = false;
    es.addEventListener('seats', () => latest.current());
    es.onopen = () => { if (opened) latest.current(); opened = true; };
    return () => es.close();
  }, [screeningId]);
}
