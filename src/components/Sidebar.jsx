import { Icon } from './Icons.jsx';
import { useI18n } from '../i18n.jsx';

export default function Sidebar({ state, view, setView, machineId, setMachineId, onDetect, unread }) {
  const { t } = useI18n();
  const machines = state?.machines || [];
  const machine = machines.find((m) => m.id === machineId) || machines[0];
  const s = state?.settings || {};

  const items = [
    { id: 'catalogue', label: t('app.catalogue.title'), icon: 'layers', count: state?.counts?.models },
    { id: 'local', label: t('app.local.title'), icon: 'monitor', count: state?.local?.counts?.total },
    { id: 'events', label: t('app.events.title'), icon: 'sparkles', count: unread || null },
    { id: 'watch', label: t('app.watch.title'), icon: 'star', count: state?.counts?.watch },
    { id: 'settings', label: t('app.settings.title'), icon: 'settings' },
  ];

  return (
    <aside className="sidebar">
      <div className="sidebar-section-label">{t('nav.machine')}</div>

      <div className="machine-card">
        <div className="machine-head">
          <div style={{ minWidth: 0 }}>
            <div className="machine-name">{machine?.name || t('nav.machineFallback')}</div>
            <div className="machine-os">{machine?.gpuName || machine?.cpu || ''}</div>
          </div>
          <button className="icon-btn tiny" onClick={onDetect} title={t('nav.redetect')}>
            <Icon name="refresh" size={13} />
          </button>
        </div>

        {machines.length > 1 && (
          <select className="machine-select" value={machine?.id} onChange={(e) => setMachineId(e.target.value)}>
            {machines.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        )}

        <div className="specs">
          <div className="spec"><div className="spec-k">{t('nav.ram')}</div><div className="spec-v">{machine?.ramGb ?? '?'} {t('common.gb')}</div></div>
          <div className="spec">
            <div className="spec-k">{machine?.unified ? t('nav.unifiedVram') : t('nav.vram')}</div>
            <div className="spec-v">{machine?.vramGb ?? '?'} {t('common.gb')}</div>
          </div>
          <div className="spec" title={machine?.bandwidthAssumed ? t('nav.bandwidthAssumed') : undefined}>
            <div className="spec-k">{t('nav.bandwidth')}</div>
            <div className="spec-v">
              {machine?.bandwidthAssumed && <span aria-label={t('nav.bandwidthAssumed')}>≈ </span>}
              {machine?.bandwidthGbps ?? '?'} {t('common.gbs')}
            </div>
          </div>
          <div className="spec"><div className="spec-k">{t('nav.disk')}</div><div className="spec-v">{machine?.diskFreeGb ?? '?'} {t('common.gb')}</div></div>
        </div>
      </div>

      <div className="sidebar-section-label">{t('nav.navigation')}</div>
      <nav className="nav">
        {items.map((it) => (
          <button key={it.id} className={`nav-item${view === it.id ? ' active' : ''}`} onClick={() => setView(it.id)}>
            <Icon name={it.icon} />
            {it.label}
            {it.count ? <span className="nav-count">{it.count}</span> : null}
          </button>
        ))}
      </nav>

      <div className="sidebar-foot">
        <div className="foot-row">
          <span className={`dot ${s.tokenConfigured ? 'ok' : 'warn'}`} />
          {s.tokenConfigured ? t('nav.tokenConfigured') : t('nav.noToken')}
        </div>
        <div className="foot-row">
          <span className="dot" />
          {t('header.poll', { hours: s.pollHours || 6 })}
        </div>
        <a className="foot-row foot-brand" href="https://nixfeo.com" target="_blank" rel="noopener noreferrer">
          <img src="/brand/nixfeo-aile-degrade.svg" alt="" width="9" height="15" />
          {t('nav.byNixfeo')}
        </a>
      </div>
    </aside>
  );
}
