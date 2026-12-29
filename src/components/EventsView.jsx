import { Icon } from './Icons.jsx';
import { ago } from '../api.js';
import { useI18n } from '../i18n.jsx';

export default function EventsView({ events, onOpen, onReadAll, onReadOne, onScan }) {
  const { t, locale } = useI18n();
  const unread = events.filter((e) => !e.read).length;

  if (!events.length) {
    return (
      <div className="empty">
        <Icon name="sparkles" />
        <h3>{t('events.emptyTitle')}</h3>
        <p>{t('events.emptyBody')}</p>
        <button className="btn primary" onClick={onScan}><Icon name="refresh" /> {t('events.checkNow')}</button>
      </div>
    );
  }

  return (
    <>
      <div className="filters">
        <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
          {unread > 0
            ? t(unread === 1 ? 'events.unreadOne' : 'events.unreadMany', { count: unread })
            : t('events.allRead')}
          {' · '}
          {t(events.length === 1 ? 'events.countOne' : 'events.countMany', { count: events.length })}
        </span>
        <span className="filters-spacer" />
        {unread > 0 && (
          <button className="btn small" onClick={onReadAll}><Icon name="check" /> {t('events.markAllRead')}</button>
        )}
        <button className="btn small" onClick={onScan}><Icon name="refresh" /> {t('events.check')}</button>
      </div>

      <div className="event-list">
        {events.map((e) => (
          <div key={e.id} className={`event${e.read ? '' : ' unread'}`}>
            <div className={`event-kind${e.kind === 'model-update' ? ' upd' : ''}`}>
              <Icon name={e.kind === 'model-update' ? 'refresh' : 'sparkles'} />
            </div>
            <div className="event-main">
              <div className="event-title">
                {e.kind === 'model-update'
                  ? t('events.updated')
                  : e.kind === 'watch-match'
                    ? t('events.watchMatch')
                    : t('events.newModel')}
              </div>
              <div className="event-sub">{e.modelId}</div>
            </div>
            <span className="event-time">{ago(e.at, locale)}</span>
            <button className="btn small" onClick={() => onOpen(e.modelId)}>
              {t('common.open')} <Icon name="arrow" size={13} />
            </button>
            {!e.read && (
              <button className="icon-btn" style={{ width: 30, height: 30 }} title={t('events.markRead')} onClick={() => onReadOne(e.id)}>
                <Icon name="check" size={14} />
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
