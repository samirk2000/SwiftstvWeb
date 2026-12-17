import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { t } from '../lib/i18n.js';
import { getSession } from '../lib/session.js';
import { loadCatalogProgressive } from '../lib/catalogCache.js';
import { normalizeSearch } from '../lib/searchText.js';
import { liveStreamTsUrl } from '../lib/xtream.js';
import { setLiveZapList, setLastLiveChannel } from '../lib/liveZap.js';
import { isAdultContent } from '../lib/adult.js';
import { isCategoryLocked } from '../lib/parental.js';
import { setFocused, useFocusable } from '../components/Focusable.jsx';

const LIMIT = 24;

function ResultRow({ focusKey, label, meta, onActivate }) {
  const { ref, tabIndex } = useFocusable(focusKey);
  return (
    <button
      ref={ref}
      tabIndex={tabIndex}
      className="search-result"
      onClick={onActivate}
    >
      <span className="search-result-title">{label}</span>
      {meta ? <span className="search-result-meta">{meta}</span> : null}
    </button>
  );
}

const PART_LABEL = { live: 'search.live', vod: 'search.movies', series: 'search.series' };

export default function GlobalSearch() {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  // Search only runs when the user confirms (OK / Enter / botón Buscar).
  const [submitted, setSubmitted] = useState('');
  const inputRef = useRef(null);
  const goBtn = useFocusable('search-go');
  // Per-part state: 'loading' | 'ready' | 'error'
  const [parts, setParts] = useState({ live: 'loading', series: 'loading', vod: 'loading' });
  const [catalog, setCatalog] = useState({ live: [], vod: [], series: [] });
  const [server, setServer] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const saved = getSession();
    if (!saved) {
      navigate('/login', { replace: true });
      return undefined;
    }
    const srv = { baseUrl: saved.baseUrl, username: saved.username, password: saved.password };
    setServer(srv);
    let cancelled = false;
    setParts((prev) => {
      const next = { ...prev };
      for (const k of Object.keys(next)) if (next[k] !== 'ready') next[k] = 'loading';
      return next;
    });
    const stop = loadCatalogProgressive(srv, (part, items, err, meta) => {
      if (cancelled) return;
      if (items) setCatalog((prev) => (prev[part] === items ? prev : { ...prev, [part]: items }));
      setParts((prev) => {
        // A failed refresh keeps the results we already have.
        const next = err ? (prev[part] === 'ready' || prev[part] === 'partial' ? prev[part] : 'error') : meta?.partial ? 'partial' : 'ready';
        return prev[part] === next ? prev : { ...prev, [part]: next };
      });
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [navigate, reloadTick]);

  const runSearch = () => {
    setSubmitted(query.trim());
  };

  // TV on-screen keyboards: some close with "Done"/Enter without a usable
  // keydown. Leaving the box after typing new text counts as confirming.
  const onInputBlur = () => {
    window.setTimeout(() => {
      const v = (inputRef.current?.value ?? query).trim();
      if (v.length >= 2 && v !== submitted) setSubmitted(v);
    }, 150);
  };

  const q = submitted;
  const results = useMemo(() => {
    if (q.length < 2) return { live: [], vod: [], series: [] };
    const needle = normalizeSearch(q);
    // Titles that START with the query (or a word of it) rank first.
    const pick = (list) => {
      const first = [];
      const rest = [];
      for (const it of list || []) {
        if (first.length >= LIMIT) break;
        const hay = it.n !== undefined ? it.n : normalizeSearch(it.name);
        const at = hay.indexOf(needle);
        if (at < 0) continue;
        if (it.a === 1 || isAdultContent(it.name, it.category_name || '')) continue;
        if (it.category_id !== undefined && isCategoryLocked(it.category_id)) continue;
        if (at === 0 || hay[at - 1] === ' ') first.push(it);
        else if (rest.length < LIMIT) rest.push(it);
      }
      return first.concat(rest).slice(0, LIMIT);
    };
    return { live: pick(catalog.live), vod: pick(catalog.vod), series: pick(catalog.series) };
  }, [catalog, q]);

  const loadingParts = Object.keys(parts).filter((k) => parts[k] === 'loading');
  const buildingParts = Object.keys(parts).filter((k) => parts[k] === 'partial');
  const errorParts = Object.keys(parts).filter((k) => parts[k] === 'error');
  const anyReady = Object.values(parts).some((v) => v === 'ready' || v === 'partial');
  const loading = !anyReady && loadingParts.length > 0;
  const total = results.live.length + results.vod.length + results.series.length;

  const playLive = (ch) => {
    if (!server) return;
    const list = (results.live.length ? results.live : catalog.live || [])
      .filter((c) => !isAdultContent(c.name, c.category_name || ''))
      .map((c) => ({
        id: String(c.stream_id),
        name: c.name || '',
        url: liveStreamTsUrl(server, c.stream_id),
      }));
    setLiveZapList(list);
    setLastLiveChannel(String(ch.stream_id));
    const url = liveStreamTsUrl(server, ch.stream_id);
    navigate(
      `/player?type=live&id=${ch.stream_id}&url=${encodeURIComponent(url)}&title=${encodeURIComponent(
        ch.name || ''
      )}`,
      { replace: true }
    );
  };

  return (
    <div>
      <div className="page-head">
        <button tabIndex={0} className="back-btn" onClick={() => navigate(-1)}>
          ← {t('common.back')}
        </button>
        <h1>{t('search.title')}</h1>
      </div>

      <input
        tabIndex={0}
        className="search-box"
        data-tv-autofocus
        placeholder={t('search.placeholder')}
        value={query}
        autoFocus
        ref={inputRef}
        onChange={(e) => setQuery(e.target.value)}
        onBlur={onInputBlur}
        onKeyDown={(e) => {
          const code = e.keyCode || e.which || 0;
          if (e.key === 'Enter' || code === 13 || code === 23) {
            e.preventDefault();
            runSearch();
            try {
              e.currentTarget.blur();
            } catch {
              /* ignore */
            }
          }
        }}
      />
      <div className="search-actions">
        <button
          ref={goBtn.ref}
          tabIndex={goBtn.tabIndex}
          className="btn-primary btn-lg search-go"
          onClick={runSearch}
        >
          🔍 {t('search.go')}
        </button>
      </div>
      <p className="hint">{t('search.hint')}</p>
      {loadingParts.length > 0 && !loading ? (
        <p className="hint search-status">
          <span className="spinner spinner--inline" />{' '}
          {t('search.loadingPart', loadingParts.map((p) => t(PART_LABEL[p])).join(', '))}
        </p>
      ) : null}
      {buildingParts.length > 0 ? (
        <p className="hint search-status">
          <span className="spinner spinner--inline" /> {t('search.building', buildingParts.map((p) => t(PART_LABEL[p])).join(', '))}
        </p>
      ) : null}
      {errorParts.length > 0 ? (
        <p className="hint search-status">
          {t('search.partError', errorParts.map((p) => t(PART_LABEL[p])).join(', '))}{' '}
          <button tabIndex={0} className="btn-ghost btn-xs" onClick={() => setReloadTick((x) => x + 1)}>
            {t('common.retry')}
          </button>
        </p>
      ) : null}

      {loading ? (
        <div className="state">
          <div className="spinner" />
          {t('common.loading')}
          <p className="hint">{t('search.firstTime')}</p>
        </div>
      ) : q.length < 2 ? (
        <div className="state">{query.trim().length >= 2 ? t('search.pressGo') : t('search.typeMore')}</div>
      ) : total === 0 ? (
        <div className="state">{loadingParts.length ? t('common.loading') : t('search.noResults')}</div>
      ) : (
        <div className="search-sections">
          {results.live.length > 0 && (
            <section>
              <h2 className="row-title">{t('search.live')}</h2>
              <div className="search-list">
                {results.live.map((ch) => (
                  <ResultRow
                    key={`live-${ch.stream_id}`}
                    focusKey={`gs-live-${ch.stream_id}`}
                    label={ch.name}
                    meta={t('home.live')}
                    onActivate={() => playLive(ch)}
                  />
                ))}
              </div>
            </section>
          )}
          {results.vod.length > 0 && (
            <section>
              <h2 className="row-title">{t('search.movies')}</h2>
              <div className="search-list">
                {results.vod.map((v) => (
                  <ResultRow
                    key={`vod-${v.stream_id}`}
                    focusKey={`gs-vod-${v.stream_id}`}
                    label={v.name}
                    meta={t('home.movies')}
                    onActivate={() => navigate(`/vod/${v.stream_id}`)}
                  />
                ))}
              </div>
            </section>
          )}
          {results.series.length > 0 && (
            <section>
              <h2 className="row-title">{t('search.series')}</h2>
              <div className="search-list">
                {results.series.map((s) => (
                  <ResultRow
                    key={`series-${s.series_id}`}
                    focusKey={`gs-series-${s.series_id}`}
                    label={s.name}
                    meta={t('home.series')}
                    onActivate={() => navigate(`/series/${s.series_id}`)}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
