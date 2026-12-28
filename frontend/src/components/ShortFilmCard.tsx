import { useState } from 'react';
import type { ShortFilm } from '../content';
import Poster from './Poster';

function youtubeId(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    let id: string | null = null;
    if (host === 'youtu.be') id = u.pathname.slice(1);
    else if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
      id = u.pathname === '/watch' ? u.searchParams.get('v') : /^\/(?:shorts|embed)\/([\w-]+)/.exec(u.pathname)?.[1] ?? null;
    }
    return id && /^[\w-]{6,20}$/.test(id) ? id : null;
  } catch { return null; }
}
const isVideoFile = (u: string) => /\.(mp4|webm)(\?|$)/i.test(u);
const safeHttp = (u: string) => /^https?:\/\//i.test(u);
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'the web'; } };

/** One short film. Nothing from YouTube is contacted until the visitor presses play, which keeps the page fast and private. */
export default function ShortFilmCard({ film }: { film: ShortFilm }) {
  const [playing, setPlaying] = useState(false);
  if (!safeHttp(film.url)) return null;
  const yt = youtubeId(film.url);

  return (
    <article className="overflow-hidden rounded-xl border border-line bg-panel">
      {yt && playing ? (
        <iframe
          title={film.title} className="aspect-video w-full"
          src={`https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&rel=0`}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : isVideoFile(film.url) ? (
        <video controls preload="none" className="aspect-video w-full bg-black" src={film.url} />
      ) : yt ? (
        <button onClick={() => setPlaying(true)} aria-label={`Play ${film.title}`} className="group relative block w-full">
          <Poster title={film.title} url={null} className="aspect-video w-full" />
          <span aria-hidden className="absolute inset-0 flex items-center justify-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-gold text-2xl text-ink transition group-hover:scale-110">▶</span>
          </span>
        </button>
      ) : (
        <a href={film.url} target="_blank" rel="noreferrer" aria-label={`Watch ${film.title} on ${hostOf(film.url)}`} className="group relative block">
          <Poster title={film.title} url={null} className="aspect-video w-full" />
          <span className="absolute bottom-3 right-3 rounded-full bg-gold px-3 py-1 text-sm font-semibold text-ink">Watch on {hostOf(film.url)} ↗</span>
        </a>
      )}
      <div className="p-4">
        <h3 className="font-display text-2xl leading-tight">{film.title}</h3>
        {film.description && <p className="mt-1 text-sm text-zinc-300">{film.description}</p>}
      </div>
    </article>
  );
}
