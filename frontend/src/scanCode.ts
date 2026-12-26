/** A scanned QR holds a link like https://site/validate/<code>; staff may also paste a ticket-page link or the bare code. Either way, return the code. */
export function extractToken(text: string): string {
  const t = text.trim();
  const raw = /\/(?:validate|ticket)\/([^/?#\s]+)/.exec(t)?.[1] ?? t;
  try { return decodeURIComponent(raw); } catch { return raw; }
}
