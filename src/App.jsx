import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import Sidebar from './components/Sidebar.jsx';
import ModelCard from './components/ModelCard.jsx';
import ModelWindow from './components/ModelWindow.jsx';
import CompareWindow from './components/CompareWindow.jsx';
import EventsView from './components/EventsView.jsx';
import WatchView from './components/WatchView.jsx';
import SettingsView from './components/SettingsView.jsx';
import LocalView from './components/LocalView.jsx';
import { Icon } from './components/Icons.jsx';
import { useI18n } from './i18n.jsx';
// Only the version field is bundled: the header badge follows package.json.
import { version } from '../package.json';

const TITLES = {
  catalogue: ['app.catalogue.title', 'app.catalogue.subtitle'],
  local: ['app.local.title', 'app.local.subtitle'],
  events: ['app.events.title', 'app.events.subtitle'],
  watch: ['app.watch.title', 'app.watch.subtitle'],
  settings: ['app.settings.title', 'app.settings.subtitle'],
};

const MAX_WINDOWS = 4;
const clamp = (v, min, max) => Math.min(Math.max(v, min), max);

function savedGeom() {
  try {
    return JSON.parse(localStorage.getItem('hffit.win.geom') || 'null');
  } catch {
    return null;
  }
}

function defaultGeom() {
  const s = savedGeom();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = clamp(Math.round(s?.w || Math.min(580, vw - 48)), 340, Math.max(340, vw - 16));
  const h = clamp(Math.round(s?.h || Math.min(720, vh - 110)), 300, Math.max(300, vh - 70));
  const x = clamp(Math.round(s?.x ?? (vw - w - 48)), 0, Math.max(0, vw - w - 8));
  const y = clamp(Math.round(s?.y ?? 88), 52, Math.max(52, vh - 64));
  return { x, y, w, h };
}

// Side-by-side layout for two windows.
function tileTwo(list) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const left = vw > 900 ? 244 : 16;
  const gap = 16;
  const w = Math.max(340, Math.min(640, Math.floor((vw - left - 24 - gap) / 2)));
  const h = Math.max(300, Math.min(740, vh - 100));
  return list.map((win, i) => ({ ...win, x: left + i * (w + gap), y: 70, w, h }));
}

export default function App() {
  const { locale, setLocale, t } = useI18n();
  const [state, setState] = useState(null);
  const [models, setModels] = useState({ items: [], stats: {}, total: 0 });
  const [events, setEvents] = useState([]);
  const [view, setView] = useState('catalogue');
  const [filterQ, setFilterQ] = useState('');
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState({ verdict: 'fits', sort: 'fit', task: '' });
  const [machineId, setMachineId] = useState(() => localStorage.getItem('hffit.machine') || 'local');
  const [wins, setWins] = useState([]);
  const [compareIds, setCompareIds] = useState([]);
  const zRef = useRef(320);
  const geomTimer = useRef(null);
  const [scan, setScan] = useState(null);
  const [toastMsg, setToastMsg] = useState(null);
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState(() => localStorage.getItem('hffit.theme') || 'light');
  const toastTimer = useRef(null);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('hffit.theme', theme);
  }, [theme]);

  const toast = useCallback((message, kind = '') => {
    setToastMsg({ message, kind });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(null), 4200);
  }, []);

  const loadModels = useCallback(async (override) => {
    const f = override || filtersRef.current;
    try {
      const params = { machine: machineId, verdict: f.verdict, sort: f.sort, limit: 400 };
      if (f.task) params.task = f.task;
      if (f.q) params.q = f.q;
      const data = await api.models(params);
      setModels(data);
    } catch (e) {
      toast(e.message, 'err');
    }
  }, [machineId, toast]);

  const loadEvents = useCallback(async () => {
    try {
      const d = await api.events();
      setEvents(d.events || []);
    } catch { /* silent */ }
  }, []);

  const loadState = useCallback(async () => {
    const s = await api.state();
    setState(s);
    setScan(s.scan);
    return s;
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const s = await loadState();
        if (!s.machines.some((m) => m.id === machineId)) {
          setMachineId(s.activeMachineId || 'local');
        }
        await Promise.all([loadModels(), loadEvents()]);
      } catch (e) {
        toast(t('toast.apiUnavailable', { message: e.message }), 'err');
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    localStorage.setItem('hffit.machine', machineId);
    if (state) loadModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machineId]);

  useEffect(() => {
    const t = setTimeout(() => setQ(filterQ), 260);
    return () => clearTimeout(t);
  }, [filterQ]);

  useEffect(() => {
    if (loading) return;
    loadModels({ ...filters, q });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.verdict, filters.sort, filters.task, q]);

  // Track the running scan.
  useEffect(() => {
    if (!scan?.running) return;
    const timer = setInterval(async () => {
      try {
        const s = await api.scanStatus();
        setScan(s);
        if (!s.running) {
          clearInterval(timer);
          await Promise.all([loadState(), loadModels(), loadEvents()]);
          if (s.error) toast(s.error, 'err');
          else if (s.found) toast(s.found === 1 ? t('scan.foundOne', { count: s.found }) : t('scan.foundMany', { count: s.found }), 'ok');
        }
      } catch { /* retry on next tick */ }
    }, 1200);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scan?.running]);

  async function startScan(mode = 'new', query = null) {
    try {
      await api.scan({ mode, q: query });
      setScan({ running: true, mode, phase: t('scan.starting'), done: 0, total: 0 });
    } catch (e) {
      toast(e.message, 'err');
    }
  }

  async function searchOnHF() {
    const query = filterQ.trim();
    if (!query) return;
    setView('catalogue');
    setFilters((f) => ({ ...f, verdict: 'any', sort: 'relevance' }));
    setQ(query);
    toast(t('search.running', { query }));
    await startScan('search', query);
  }

  async function toggleWatch(id, watched) {
    try {
      await api.watch(id, watched);
      setModels((m) => ({
        ...m,
        items: m.items.map((it) => (it.id === id ? { ...it, watched: !watched } : it)),
      }));
      await Promise.all([loadState(), loadEvents()]);
      toast(t(!watched ? 'toast.watchAdded' : 'toast.watchRemoved'), 'ok');
    } catch (e) {
      toast(e.message, 'err');
    }
  }

  async function onSaveSettings(patch) {
    await api.settings(patch);
    const s = await api.state();
    setState(s);
    await loadModels();
  }

  async function onLocalImported() {
    await Promise.all([loadState(), loadModels(), loadEvents()]);
  }

  async function onMachine(payload) {
    try {
      const r = await api.machine(payload);
      setState((s) => ({ ...s, machines: r.machines }));
      if (payload.op === 'add' && r.id) setMachineId(r.id);
      if (payload.op === 'remove' && payload.id === machineId) setMachineId('local');
      await loadModels();
      toast(t('toast.machineUpdated'), 'ok');
    } catch (e) {
      toast(e.message, 'err');
    }
  }

  const focusedId = useMemo(() => {
    const open = wins.filter((w) => !w.minimized);
    if (open.length) return open.reduce((a, b) => (a.z > b.z ? a : b)).id;
    return wins.length ? wins[wins.length - 1].id : null;
  }, [wins]);

  function openModel(id) {
    const existing = wins.find((w) => w.id === id);
    if (existing) {
      setWins((ws) => ws.map((w) => (w.id === id ? { ...w, minimized: false, z: ++zRef.current } : w)));
      return;
    }
    if (wins.length >= MAX_WINDOWS) {
      toast(t('toast.maxWindows', { count: MAX_WINDOWS }), 'err');
      return;
    }
    let next = [...wins, { id, kind: 'model', ...defaultGeom(), z: ++zRef.current, minimized: false }];
    if (next.length === 2 && next.every((w) => w.kind !== 'compare')) {
      next = tileTwo(next);
    } else if (next.length > 2) {
      const last = next[next.length - 1];
      next[next.length - 1] = {
        ...last,
        x: clamp(last.x + 32, 0, Math.max(0, window.innerWidth - last.w - 8)),
        y: clamp(last.y + 32, 52, Math.max(52, window.innerHeight - 80)),
      };
    }
    setWins(next);
  }

  function closeWin(id) {
    setWins((ws) => ws.filter((w) => w.id !== id));
  }

  function focusWin(id) {
    setWins((ws) => ws.map((w) => (w.id === id ? { ...w, minimized: false, z: ++zRef.current } : w)));
  }

  function minimizeWin(id) {
    setWins((ws) => ws.map((w) => (w.id === id
      ? { ...w, minimized: !w.minimized, z: w.minimized ? ++zRef.current : w.z }
      : w)));
  }

  function moveWin(id, pos) {
    setWins((ws) => ws.map((w) => (w.id === id ? { ...w, ...pos } : w)));
  }

  function resizeWin(id, size) {
    setWins((ws) => ws.map((w) => (w.id === id ? { ...w, ...size } : w)));
  }

  function toggleCompare(id) {
    if (compareIds.includes(id)) {
      setCompareIds(compareIds.filter((x) => x !== id));
      return;
    }
    if (compareIds.length >= 2) {
      toast(t('toast.compareMax'), 'err');
      return;
    }
    setCompareIds([...compareIds, id]);
  }

  function openCompare() {
    if (compareIds.length !== 2) {
      toast(t('toast.compareSelect'), 'err');
      return;
    }
    const existing = wins.find((w) => w.kind === 'compare');
    if (existing) {
      setWins((ws) => ws.map((w) => (w.kind === 'compare'
        ? { ...w, ids: compareIds, minimized: false, z: ++zRef.current }
        : w)));
      return;
    }
    if (wins.length >= MAX_WINDOWS) {
      toast(t('toast.maxWindowsShort', { count: MAX_WINDOWS }), 'err');
      return;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.max(560, Math.min(940, vw - 80));
    const h = Math.max(360, Math.min(780, vh - 110));
    const geom = { x: Math.max(16, Math.round((vw - w) / 2)), y: 64, w, h };
    setWins([...wins, { id: 'compare', kind: 'compare', ids: compareIds, ...geom, z: ++zRef.current, minimized: false }]);
  }

  // Update the comparison window when the selection changes.
  useEffect(() => {
    if (compareIds.length !== 2) return;
    setWins((ws) => (ws.some((w) => w.kind === 'compare')
      ? ws.map((w) => (w.kind === 'compare' ? { ...w, ids: compareIds } : w))
      : ws));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compareIds]);

  // Remember the last window geometry (debounced).
  useEffect(() => {
    if (!wins.length) return;
    const w = wins.find((x) => x.id === focusedId) || wins[wins.length - 1];
    clearTimeout(geomTimer.current);
    geomTimer.current = setTimeout(() => {
      localStorage.setItem('hffit.win.geom', JSON.stringify({ x: w.x, y: w.y, w: w.w, h: w.h }));
    }, 350);
    return () => clearTimeout(geomTimer.current);
  }, [wins, focusedId]);

  // Escape closes the active window.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && focusedId) closeWin(focusedId);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedId]);

  // Keep windows inside the viewport on resize.
  useEffect(() => {
    const onResize = () => {
      setWins((ws) => ws.map((w) => ({
        ...w,
        w: Math.min(w.w, window.innerWidth - 16),
        x: clamp(w.x, -w.w + 140, Math.max(0, window.innerWidth - 80)),
        y: clamp(w.y, 52, Math.max(52, window.innerHeight - 60)),
      })));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const machine = useMemo(
    () => state?.machines?.find((m) => m.id === machineId) || state?.machines?.[0],
    [state, machineId],
  );

  const unread = state?.eventsUnread || 0;
  const [title, subtitle] = TITLES[view];

  if (loading) {
    return (
      <div className="shell">
        <header className="app-header">
          <div className="header-brand">
            <img className="header-logo" src="/brand/nixfeo-aile-degrade.svg" alt="" width={18} height={30} />
            <div className="header-appname">HF <span>Fit</span></div>
            <span className="header-badge">v{version}</span>
          </div>
        </header>
        <div className="app">
          <aside className="sidebar" />
          <div className="main">
            <div className="content" style={{ paddingTop: 40 }}>
              <div className="skeleton" style={{ height: 90, marginBottom: 16 }} />
              <div className="skeleton" style={{ height: 76, marginBottom: 10 }} />
              <div className="skeleton" style={{ height: 76, marginBottom: 10 }} />
              <div className="skeleton" style={{ height: 76 }} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="shell">
      <header className="app-header">
        <div className="header-brand">
          <img className="header-logo" src="/brand/nixfeo-aile-degrade.svg" alt="" width={18} height={30} />
          <div className="header-appname">HF <span>Fit</span></div>
          <span className="header-badge">v{version}</span>
        </div>

        <div className="header-status">
          <span className="status-dot connected" />
          <span className="status-text">{t('header.connected')}</span>
          <span className="status-sep" />
          <span className="status-meta">{t('header.poll', { hours: state?.settings?.pollHours || 6 })}</span>
        </div>

        <div className="header-actions">
          <button className="header-btn" onClick={() => setView('events')} title={t('header.events')}>
            <Icon name="bell" />
            {unread > 0 && <span className="badge-dot">{unread > 99 ? '99' : unread}</span>}
          </button>
          <button
            className="header-btn header-lang"
            onClick={() => setLocale(locale === 'fr' ? 'en' : 'fr')}
            title={t('header.language')}
            aria-label={t('header.language')}
          >
            {locale.toUpperCase()}
          </button>
          <button
            className="header-btn"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            title={theme === 'dark' ? t('header.toLight') : t('header.toDark')}
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
          </button>
          <div className="header-avatar">{machine?.name?.slice(0, 2).toUpperCase() || 'HF'}</div>
        </div>
      </header>

      <div className="app">
        <Sidebar
          state={state}
          view={view}
          setView={setView}
          machineId={machineId}
          setMachineId={setMachineId}
          onDetect={() => onMachine({ op: 'detect' })}
          unread={unread}
        />

        <div className="main">
          <div className="page-head">
            <div>
              <div className="page-title">{t(title)}</div>
              <div className="page-sub">
                {view === 'catalogue'
                  ? t('app.compatibilityFor', { machine: machine?.name || t('app.machineFallback') })
                  : t(subtitle)}
              </div>
            </div>
            <div className="topbar-spacer" />

            {view === 'catalogue' && (
              <>
                <div className="searchbox">
                  <Icon name="search" />
                  <input
                    placeholder={t('search.placeholder')}
                    value={filterQ}
                    onChange={(e) => setFilterQ(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && searchOnHF()}
                  />
                </div>
                <button className="btn secondary" onClick={searchOnHF} disabled={!filterQ.trim()}>
                  <Icon name="search" /> {t('search.onHf')}
                </button>
              </>
            )}

            <button
              className="btn primary"
              onClick={() => startScan(state?.counts?.models > 5 ? 'new' : 'seed')}
              disabled={scan?.running}
            >
              {scan?.running ? <span className="spinner" /> : <Icon name="refresh" />}
              {scan?.running ? t('scan.running') : t('scan.action')}
            </button>
          </div>

          <div className="content">
            {scan?.running && (
              <div className="scanbar">
                <span className="spinner" />
                <span>{scan.phase || t('scan.inProgress')}</span>
                {scan.total > 0 && (
                  <span style={{ marginLeft: 'auto', fontFamily: 'var(--mono)', fontSize: 11 }}>
                    {scan.done}/{scan.total}
                  </span>
                )}
              </div>
            )}

            {view === 'catalogue' && (
              <>
                <div className="stats">
                  <div className="stat">
                    <div className="stat-k"><Icon name="check" size={13} /> {t('stats.fits')}</div>
                    <div className="stat-v">{models.stats?.fits ?? 0}<small>{t('stats.of', { total: models.total ?? 0 })}</small></div>
                  </div>
                  <div className="stat">
                    <div className="stat-k"><Icon name="zap" size={13} /> {t('stats.gpu')}</div>
                    <div className="stat-v">{models.stats?.gpu ?? 0}</div>
                  </div>
                  <div className="stat">
                    <div className="stat-k"><Icon name="x" size={13} /> {t('stats.tooBig')}</div>
                    <div className="stat-v">{models.stats?.tooBig ?? 0}</div>
                  </div>
                  <div className="stat">
                    <div className="stat-k"><Icon name="layers" size={13} /> {t('stats.known')}</div>
                    <div className="stat-v">{state?.counts?.models ?? 0}</div>
                  </div>
                </div>

                <div className="filters">
                  {[
                    ['fits', t('filters.fits')],
                    ['gpu', t('filters.gpu')],
                    ['shared', t('filters.shared')],
                    ['hybrid', t('filters.hybrid')],
                    ['cpu', t('filters.cpu')],
                    ['any', t('filters.any')],
                  ].map(([k, label]) => (
                    <button key={k} className={`chip${filters.verdict === k ? ' active' : ''}`} onClick={() => setFilters((f) => ({ ...f, verdict: k }))}>
                      {label}
                    </button>
                  ))}
                  <span className="filters-spacer" />
                  <select className="select" value={filters.sort} onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value }))}>
                    <option value="fit">{t('sort.fit')}</option>
                    <option value="relevance">{t('sort.relevance')}</option>
                    <option value="new">{t('sort.new')}</option>
                    <option value="likes">{t('sort.likes')}</option>
                    <option value="downloads">{t('sort.downloads')}</option>
                    <option value="params">{t('sort.params')}</option>
                    <option value="name">{t('sort.name')}</option>
                  </select>
                  <select className="select" value={filters.task} onChange={(e) => setFilters((f) => ({ ...f, task: e.target.value }))}>
                    <option value="">{t('tasks.all')}</option>
                    <option value="text-generation">{t('tasks.text')}</option>
                    <option value="image-text-to-text">{t('tasks.vision')}</option>
                    <option value="automatic-speech-recognition">{t('tasks.audio')}</option>
                    <option value="text-to-image">{t('tasks.images')}</option>
                  </select>
                </div>

                {models.items.length === 0 ? (
                  <div className="empty">
                    <Icon name="layers" />
                    <h3>{state?.counts?.models ? t('catalogue.empty.noMatchTitle') : t('catalogue.empty.emptyTitle')}</h3>
                    <p>
                      {state?.counts?.models
                        ? t('catalogue.empty.noMatchBody')
                        : t('catalogue.empty.emptyBody')}
                    </p>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                      <button className="btn primary" onClick={() => startScan(state?.counts?.models ? 'new' : 'seed')}>
                        <Icon name="download" /> {state?.counts?.models ? t('scan.new') : t('scan.import')}
                      </button>
                      {filterQ.trim() && (
                        <button className="btn secondary" onClick={searchOnHF}><Icon name="search" /> {t('search.onHfLong')}</button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="list">
                    {models.items.map((m) => (
                      <ModelCard
                        key={m.id}
                        m={m}
                        selected={wins.some((w) => w.kind === 'model' && w.id === m.id)}
                        comparing={compareIds.includes(m.id)}
                        onOpen={openModel}
                        onCompare={toggleCompare}
                        onWatch={toggleWatch}
                      />
                    ))}
                  </div>
                )}
              </>
            )}

            {view === 'local' && (
              <LocalView
                state={state}
                onImported={onLocalImported}
                onOpen={openModel}
                toast={toast}
              />
            )}

            {view === 'events' && (
              <EventsView
                events={events}
                onOpen={openModel}
                onScan={() => startScan('new')}
                onReadOne={async (id) => { await api.readEvents({ ids: [id] }); loadEvents(); loadState(); }}
                onReadAll={async () => { await api.readEvents({ all: true }); loadEvents(); loadState(); }}
              />
            )}

            {view === 'watch' && (
              <WatchView
                watch={state?.watch || []}
                onAdd={async (id) => { try { await api.watch(id); await Promise.all([loadState(), loadModels(), loadEvents()]); toast(t('toast.watchAdded'), 'ok'); } catch (e) { toast(e.message, 'err'); } }}
                onRemove={async (id) => { await api.watch(id, true); await Promise.all([loadState(), loadModels()]); }}
                onOpen={openModel}
              />
            )}

            {view === 'settings' && (
              <SettingsView
                state={state}
                onSave={onSaveSettings}
                onTest={async () => { await api.notifyTest(); toast(t('toast.notificationSent'), 'ok'); }}
                onMachine={onMachine}
                toast={toast}
              />
            )}
          </div>
        </div>
      </div>

      {wins.map((w) => (w.kind === 'compare' ? (
        <CompareWindow
          key={w.id}
          id={w.id}
          ids={w.ids}
          geom={w}
          z={w.z}
          focused={w.id === focusedId}
          minimized={w.minimized}
          machine={machine}
          onClose={closeWin}
          onMinimize={minimizeWin}
          onFocus={focusWin}
          onMove={moveWin}
          onResize={resizeWin}
        />
      ) : (
        <ModelWindow
          key={w.id}
          id={w.id}
          geom={w}
          z={w.z}
          focused={w.id === focusedId}
          minimized={w.minimized}
          machine={machine}
          onClose={closeWin}
          onMinimize={minimizeWin}
          onFocus={focusWin}
          onMove={moveWin}
          onResize={resizeWin}
          onWatch={toggleWatch}
          toast={toast}
        />
      )))}

      {compareIds.length > 0 && !wins.some((w) => w.kind === 'compare') && (
        <div className="compare-bar">
          <span className="compare-label"><Icon name="compare" /> {t('compare.barLabel')}</span>
          {compareIds.map((id) => (
            <span key={id} className="compare-chip">
              {id}
              <button onClick={() => toggleCompare(id)} title={t('common.remove')}>
                <Icon name="x" size={11} />
              </button>
            </span>
          ))}
          {compareIds.length < 2 && <span className="compare-hint">{t('compare.chooseSecond')}</span>}
          <button className="btn primary small" onClick={openCompare} disabled={compareIds.length !== 2}>
            {t('compare.barLabel')}
          </button>
          <button className="btn ghost small" onClick={() => setCompareIds([])}>{t('compare.clear')}</button>
        </div>
      )}

      {wins.length > 0 && (
        <div className="taskbar">
          {[...wins].sort((a, b) => a.z - b.z).map((w) => (
            <button
              key={w.id}
              className={`taskbar-item${w.id === focusedId ? ' active' : ''}${w.minimized ? ' minimized' : ''}`}
              title={w.minimized ? t('window.restoreTitle', { id: w.id }) : w.id}
              onClick={() => focusWin(w.id)}
            >
              <Icon name={w.kind === 'compare' ? 'compare' : 'layers'} />
              <span className="tb-label">
                {w.kind === 'compare' && w.ids
                  ? `${w.ids[0].split('/')[1] || w.ids[0]} vs ${w.ids[1].split('/')[1] || w.ids[1]}`
                  : (w.id.split('/')[1] || w.id)}
              </span>
              {w.minimized && <span className="tb-min" title={t('window.reduced')} />}
            </button>
          ))}
        </div>
      )}

      {toastMsg && <div className={`toast ${toastMsg.kind}`}>{toastMsg.message}</div>}
    </div>
  );
}
