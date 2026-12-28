import { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Link, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { AuthProvider, useAuth } from './auth';
import RequireStaff from './components/RequireStaff';
import { CLUB } from './utils';
import Club from './pages/Club';
import Home from './pages/Home';
import Screenings from './pages/Screenings';
import ScreeningDetail from './pages/ScreeningDetail';
import Book from './pages/Book';
import Ticket from './pages/Ticket';
import MyTickets from './pages/MyTickets';
import StaffLogin from './pages/StaffLogin';
import Validate from './pages/Validate';
import { Loading } from './components/Feedback';

// The QR-reading library is big, so it is only downloaded when staff open the scanner. Students never pay for it.
const Scan = lazy(() => import('./pages/Scan'));

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

const nav = ({ isActive }: { isActive: boolean }) => `rounded px-2 py-1 text-sm transition hover:text-gold ${isActive ? 'text-gold' : 'text-zinc-300'}`;

function Header() {
  const { user, logout } = useAuth();
  const staff = user?.role === 'STAFF';
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-ink/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
        <Link to={staff ? '/scan' : '/'} className="flex items-center gap-2 font-display text-2xl tracking-wider">
          <span aria-hidden className="inline-block h-5 w-3 rounded-sm bg-gold" />{CLUB.name}
        </Link>
        {/* Students: The Club, Screenings, My tickets. Staff: only the scanner. Admin: the scanner plus the public pages (admin screens will be added here). */}
        <nav aria-label="Main" className="flex gap-3">
          {!staff && <NavLink to="/club" className={nav}>The Club</NavLink>}
          {!staff && <NavLink to="/screenings" className={nav}>Screenings</NavLink>}
          {!user && <NavLink to="/my-tickets" className={nav}>My tickets</NavLink>}
          {user && <NavLink to="/scan" className={nav}>Scanner</NavLink>}
          {user && <button onClick={logout} className="rounded px-2 py-1 text-sm text-zinc-300 hover:text-gold">Sign out</button>}
        </nav>
      </div>
    </header>
  );
}

/** Staff only ever see the scanner: if they land on a student page, send them there. */
function StudentArea() {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  if (user?.role === 'STAFF') return <Navigate to="/scan" replace />;
  return <Outlet />;
}

function Footer() {
  const { user } = useAuth();
  const links = [['Instagram', CLUB.instagram], ['YouTube', CLUB.youtube], ['Email', CLUB.email ? `mailto:${CLUB.email}` : '']].filter(([, u]) => u);
  return (
    <footer className="mt-24">
      <div className="filmstrip" aria-hidden />
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-10 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
        <p><span className="font-display text-xl tracking-wider text-zinc-200">{CLUB.name}</span> · Free screenings for students</p>
        <ul className="flex gap-4">
          {links.map(([label, url]) => <li key={label}><a className="hover:text-gold" href={url} target="_blank" rel="noreferrer">{label}</a></li>)}
          {!user && <li><Link className="hover:text-gold" to="/staff/login">Staff</Link></li>}
        </ul>
      </div>
    </footer>
  );
}

function NotFound() {
  return (
    <div className="py-24 text-center">
      <h1 className="font-display text-6xl">Page not found</h1>
      <Link to="/" className="mt-6 inline-block rounded-lg bg-gold px-5 py-2.5 font-semibold text-ink">Back to home</Link>
    </div>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <ScrollToTop />
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-gold focus:px-3 focus:py-2 focus:text-ink">Skip to content</a>
        <Header />
        <main id="main">
          <Suspense fallback={<Loading />}>
          <Routes>
            <Route element={<StudentArea />}>
              <Route element={<StudentArea />}>
              <Route path="/" element={<Home />} />
              <Route path="/club" element={<Club />} />
              <Route path="/screenings" element={<Screenings />} />
              <Route path="/screenings/:id" element={<ScreeningDetail />} />
              <Route path="/screenings/:id/book" element={<Book />} />
              <Route path="/ticket/:token" element={<Ticket />} />
              <Route path="/my-tickets" element={<MyTickets />} />
            </Route>
            </Route>
            <Route path="/staff/login" element={<StaffLogin />} />
            <Route path="/scan" element={<RequireStaff><Scan /></RequireStaff>} />
            <Route path="/validate/:token" element={<RequireStaff><Validate /></RequireStaff>} />
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
        </main>
        <Footer />
      </BrowserRouter>
      </AuthProvider>
    </MotionConfig>
  );
}
