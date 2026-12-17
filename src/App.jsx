import { BrowserRouter, Navigate, Route, Routes, useNavigate, useLocation } from 'react-router-dom';
import ActivityIndicator from './components/ActivityIndicator.jsx';
import { Component, Suspense, lazy, useEffect, useState, useCallback } from 'react';
import { SessionProvider, useSession } from './context/SessionContext.jsx';
import {
  FocusRoot,
  FocusScope,
  useGlobalTvKeys,
  useAutoFocus,
  useFocusable,
  openIme,
  resolveEditable,
  setFocused,
  getTvFocus,
  focusFirst,
} from './components/Focusable.jsx';
import { getSession } from './lib/session.js';
import { t } from './lib/i18n.js';
import Login from './screens/Login.jsx';
import Home from './screens/Home.jsx';
// Code splitting: only Login and Home ship in the first download. Every other
// screen (and the big player libraries: hls.js, mpegts.js, mediabunny) loads
// the first time it is opened, so the login and Home appear sooner on TVs.
const LiveGuide = lazy(() => import('./screens/LiveGuide.jsx'));
const EpgGrid = lazy(() => import('./screens/EpgGrid.jsx'));
const VodGrid = lazy(() => import('./screens/VodGrid.jsx'));
const VodDetail = lazy(() => import('./screens/VodDetail.jsx'));
const SeriesList = lazy(() => import('./screens/SeriesList.jsx'));
const SeriesDetail = lazy(() => import('./screens/SeriesDetail.jsx'));
const Player = lazy(() => import('./screens/Player.jsx'));
const Exclusivos = lazy(() => import('./screens/Exclusivos.jsx'));
const Parental = lazy(() => import('./screens/Parental.jsx'));
const Accounts = lazy(() => import('./screens/Accounts.jsx'));
const Settings = lazy(() => import('./screens/Settings.jsx'));
const GlobalSearch = lazy(() => import('./screens/GlobalSearch.jsx'));

function ScreenLoading() {
  return (
    <div className="state screen-loading">
      <div className="spinner" />
      {t('common.loading')}
    </div>
  );
}

/** A lazy screen failed to download (no internet, or a new version was
 *  published while the app was open): offer a big "Volver a cargar". */
class ScreenErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="state screen-load-error">
        <p className="screen-load-error-title">{t('common.screenLoadError')}</p>
        <button tabIndex={0} className="btn-primary btn-lg" data-tv-autofocus="true" onClick={() => window.location.reload()}>
          {t('common.reload')}
        </button>
      </div>
    );
  }
}
import { applyUiScale } from './lib/prefs.js';
import BrandLogo from './components/BrandLogo.jsx';

function TopBar() {
  const { logout, toggleLanguage, lang, session } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const isPlayer = location.pathname === '/player';
  const isLogin = location.pathname === '/login';
  const loggedIn = Boolean(session || getSession());
  const brand = useFocusable('top-brand');
  const langBtn = useFocusable('top-lang');
  const logoutBtn = useFocusable('top-logout');

  if (isPlayer) return null;

  return (
    <header className="topbar">
      <div
        ref={brand.ref}
        tabIndex={brand.tabIndex}
        role="button"
        className="brand"
        onClick={() => navigate(loggedIn && !isLogin ? '/' : location.pathname)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && loggedIn && !isLogin) navigate('/');
        }}
      >
        <BrandLogo size="sm" showWordmark />
      </div>
      <div className="topbar-actions">
        <button
          ref={langBtn.ref}
          tabIndex={langBtn.tabIndex}
          className="lang-toggle"
          onClick={toggleLanguage}
        >
          {lang === 'es' ? 'ES' : 'EN'}
        </button>
        {!isLogin && loggedIn ? (
          <button
            ref={logoutBtn.ref}
            tabIndex={logoutBtn.tabIndex}
            className="btn-ghost"
            onClick={() => {
              logout();
              navigate('/login');
            }}
          >
            {lang === 'es' ? 'Cerrar sesión' : 'Sign out'}
          </button>
        ) : null}
      </div>
    </header>
  );
}

function RequireSession({ children }) {
  const { session } = useSession();
  const saved = getSession();
  if (!session && !saved) {
    return <Navigate to="/login" replace />;
  }
  return children;
}

function exitApp() {
  try {
    if (window.webOS && typeof window.webOS.platformBack === 'function') {
      window.webOS.platformBack();
      return;
    }
  } catch {
    /* ignore */
  }
  try {
    if (window.PalmSystem && typeof window.PalmSystem.platformBack === 'function') {
      window.PalmSystem.platformBack();
      return;
    }
  } catch {
    /* ignore */
  }
  // Dentro de Media Station X (Samsung / Vidaa): volver a la primera entrada
  // del historial = MSX (recomendado por la wiki de MSX: exitToRootApp).
  try {
    if (sessionStorage.getItem('swiftstv.msx') === '1' && window.history.length > 1) {
      window.history.go(1 - window.history.length);
      return;
    }
  } catch {
    /* ignore */
  }
  try {
    window.close();
  } catch {
    /* ignore */
  }
}

/** Root-level confirm before leaving the app (accidental Back on Home/Login). */
function ExitConfirm({ open, onCancel, onConfirm }) {
  const cancelRef = useFocusable('exit-cancel');
  const confirmRef = useFocusable('exit-confirm');

  useEffect(() => {
    if (!open) return undefined;
    const t = window.setTimeout(() => {
      // Default to "No" so a double-Back doesn't instantly quit.
      setFocused(cancelRef.ref.current, { native: false });
    }, 40);
    return () => window.clearTimeout(t);
  }, [open, cancelRef.ref]);

  if (!open) return null;

  return (
    <div className="exit-overlay" role="dialog" aria-modal="true" aria-labelledby="exit-title">
      <FocusScope trap autoFocus className="exit-dialog">
        <BrandLogo size="md" className="exit-brand" />
        <h2 id="exit-title">{t('exit.title')}</h2>
        <p>{t('exit.message')}</p>
        <div className="exit-actions">
          <button
            ref={cancelRef.ref}
            tabIndex={0}
            className="btn-primary"
            data-focusable="true"
            onClick={onCancel}
          >
            {t('exit.cancel')}
          </button>
          <button
            ref={confirmRef.ref}
            tabIndex={0}
            className="btn-ghost"
            data-focusable="true"
            onClick={onConfirm}
          >
            {t('exit.confirm')}
          </button>
        </div>
      </FocusScope>
    </div>
  );
}

function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const [exitOpen, setExitOpen] = useState(false);

  useEffect(() => {
    applyUiScale();
  }, []);

  const isRootRoute =
    location.pathname === '/' ||
    location.pathname === '/login' ||
    location.pathname === '';

  const closeExit = useCallback(() => {
    setExitOpen(false);
  }, []);

  // Reclaim / move focus whenever the route changes (Settings, Live, modals-as-pages…).
  useAutoFocus([location.pathname, location.search, exitOpen], '.app-shell');

  // A lazy screen can arrive after the route-change focus timers ran. When the
  // "Cargando…" placeholder is replaced by the real screen, focus it.
  useEffect(() => {
    const main = document.querySelector('main.content');
    if (!main || typeof MutationObserver === 'undefined') return undefined;
    let wasLoading = Boolean(main.querySelector('.screen-loading'));
    const timers = [];
    const obs = new MutationObserver(() => {
      const loading = Boolean(main.querySelector('.screen-loading'));
      if (wasLoading && !loading) {
        [30, 150, 450].forEach((ms) =>
          timers.push(
            window.setTimeout(() => {
              const cur = getTvFocus();
              if (cur && main.contains(cur) && document.contains(cur)) return;
              const scope = main.querySelector('.screen-scope') || main;
              focusFirst(scope);
            }, ms),
          ),
        );
      }
      wasLoading = loading;
    });
    obs.observe(main, { childList: true, subtree: true });
    return () => {
      obs.disconnect();
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  useGlobalTvKeys({
    onEscape: () => {
      if (exitOpen) {
        closeExit();
        return;
      }
      // Modals with an explicit close (renewal reminder…): Back = close.
      const modalClose = document.querySelector('[data-tv-modal-close="true"]');
      if (modalClose) {
        modalClose.click();
        return;
      }
      // Onboarding tips: Back = dismiss (same as Entendido).
      const tipsOk = document.querySelector('.onboarding-overlay .btn-primary');
      if (tipsOk) {
        tipsOk.click();
        return;
      }
      // Player owns its Back (leave confirm for VOD/series).
      if (location.pathname === '/player') return;
      // Adult PIN dialog: Back dismisses the gate — don't leave Live/VOD to Home.
      if (document.documentElement.dataset.tvAdultPin === '1') {
        const cancel = document.querySelector('.adult-pin-overlay .btn-ghost');
        if (cancel && typeof cancel.click === 'function') cancel.click();
        return;
      }
      // Accidental Back on Home/Login → ask before quitting the app.
      if (isRootRoute) {
        setExitOpen(true);
        return;
      }
      navigate(-1);
    },
    onEnter: () => {
      const el =
        document.querySelector('[data-tv-focused="true"]') ||
        document.querySelector('.tv-focused') ||
        document.activeElement;
      if (!el) return;
      const editable = resolveEditable(el);
      if (editable) {
        openIme(editable);
        return;
      }
      if (typeof el.click === 'function') el.click();
    },
  });

  return (
    <div className="app-shell">
      <TopBar />
      <main className="content">
        <FocusScope key={location.pathname} trap={false} autoFocus className="screen-scope">
          <ScreenErrorBoundary>
          <Suspense fallback={<ScreenLoading />}>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route
              path="/"
              element={
                <RequireSession>
                  <Home />
                </RequireSession>
              }
            />
            <Route
              path="/live"
              element={
                <RequireSession>
                  <LiveGuide />
                </RequireSession>
              }
            />
            <Route
              path="/live/guide"
              element={
                <RequireSession>
                  <EpgGrid />
                </RequireSession>
              }
            />
            <Route
              path="/vod"
              element={
                <RequireSession>
                  <VodGrid />
                </RequireSession>
              }
            />
            <Route
              path="/vod/:id"
              element={
                <RequireSession>
                  <VodDetail />
                </RequireSession>
              }
            />
            <Route
              path="/series"
              element={
                <RequireSession>
                  <SeriesList />
                </RequireSession>
              }
            />
            <Route
              path="/series/:id"
              element={
                <RequireSession>
                  <SeriesDetail />
                </RequireSession>
              }
            />
            <Route
              path="/player"
              element={
                <RequireSession>
                  <Player />
                </RequireSession>
              }
            />
            <Route
              path="/search"
              element={
                <RequireSession>
                  <GlobalSearch />
                </RequireSession>
              }
            />
            <Route
              path="/exclusivos"
              element={
                <RequireSession>
                  <Exclusivos />
                </RequireSession>
              }
            />
            <Route
              path="/parental"
              element={
                <RequireSession>
                  <Parental />
                </RequireSession>
              }
            />
            <Route
              path="/accounts"
              element={
                <RequireSession>
                  <Accounts />
                </RequireSession>
              }
            />
            <Route
              path="/settings"
              element={
                <RequireSession>
                  <Settings />
                </RequireSession>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
          </ScreenErrorBoundary>
        </FocusScope>
      </main>

      <ActivityIndicator />
      <ExitConfirm open={exitOpen} onCancel={closeExit} onConfirm={exitApp} />
    </div>
  );
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    // Older TV browsers (Chromium < 61) only accept scrollTo(x, y); the options
    // object throws and used to blank the whole app.
    try {
      window.scrollTo(0, 0);
    } catch {
      /* ignore */
    }
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <FocusRoot>
          <ScrollToTop />
          <AppShell />
        </FocusRoot>
      </SessionProvider>
    </BrowserRouter>
  );
}
