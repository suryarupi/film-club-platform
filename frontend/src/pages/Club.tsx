import { Link } from 'react-router-dom';
import { SHORT_FILMS } from '../content';
import { CLUB } from '../utils';
import Reveal from '../components/Reveal';
import ShortFilmCard from '../components/ShortFilmCard';

export default function Club() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <p className="text-sm tracking-[0.3em] text-gold">THE CLUB</p>
      <h1 className="mt-2 font-display text-6xl sm:text-7xl">{CLUB.name}</h1>
      <p className="mt-4 max-w-2xl text-lg text-zinc-300">{CLUB.about}</p>

      <section className="mt-16" aria-labelledby="films">
        <h2 id="films" className="font-display text-4xl">Our short films</h2>
        {SHORT_FILMS.length === 0 ? (
          <p className="mt-4 text-muted">Our short films will appear here soon.</p>
        ) : (
          <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {SHORT_FILMS.map((f, i) => <Reveal key={f.url} delay={i * 0.06}><ShortFilmCard film={f} /></Reveal>)}
          </div>
        )}
      </section>

      {/* Meet the team (members and associates) goes here later. */}

      <div className="mt-16 rounded-2xl border border-line bg-panel p-8 text-center">
        <p className="font-display text-3xl">Come to the next screening</p>
        <Link to="/screenings" className="mt-4 inline-block rounded-lg bg-gold px-6 py-3 font-semibold text-ink">See screenings</Link>
      </div>
    </div>
  );
}
