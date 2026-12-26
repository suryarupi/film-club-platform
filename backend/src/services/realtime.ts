import { EventEmitter } from 'node:events';

// A tiny in-process "something changed" bus: one backend server is enough for this project.
// (If you ever run several servers behind a load balancer, swap this for Postgres LISTEN/NOTIFY.)
const bus = new EventEmitter();
bus.setMaxListeners(0);

export const publishSeats = (screeningId: string) => { bus.emit(screeningId); };
export function subscribe(screeningId: string, fn: () => void): () => void {
  bus.on(screeningId, fn);
  return () => { bus.off(screeningId, fn); };
}
