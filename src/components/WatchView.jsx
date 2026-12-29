import { useState } from 'react';
import { Icon } from './Icons.jsx';
import { ago } from '../api.js';
import { useI18n } from '../i18n.jsx';

export default function WatchView({ watch, onAdd, onRemove, onOpen }) {
  const { t, locale } = useI18n();
  const [value, setValue] = useState('');

  function submit(e) {
    e.preventDefault();
    const id = value.trim();
    if (!id) return;
    onAdd(id);
    setValue('');
  }

  return (
    <>
      <div className="card">
        <div className="card-head"><h3>{t('watch.title')}</h3></div>
        <p className="hint">
          {t('watch.hint', { model: 'Qwen/Qwen3-8B', author: 'Qwen' })}
        </p>
        <form className="inline" onSubmit={submit}>
          <input className="input" placeholder={t('watch.placeholder')} value={value} onChange={(e) => setValue(e.target.value)} />
          <button className="btn primary" type="submit" disabled={!value.trim()}><Icon name="plus" /> {t('watch.follow')}</button>
        </form>
      </div>

      {watch.length === 0 ? (
        <div className="empty">
          <Icon name="star" />
          <h3>{t('watch.emptyTitle')}</h3>
          <p>{t('watch.emptyBody')}</p>
        </div>
      ) : (
        <div>
          {watch.map((w) => (
            <div key={w.id} className="watch-item">
              <span className="kind">{w.kind === 'author' ? t('watch.author') : t('watch.model')}</span>
              <div className="id" style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{w.id}</div>
              <span style={{ fontSize: 11, color: 'var(--dim)' }}>{t('watch.since', { when: ago(w.addedAt, locale) })}</span>
              <button className="btn small" onClick={() => onOpen(w.id)} disabled={w.kind === 'author'}>
                <Icon name="arrow" size={13} /> {t('common.open')}
              </button>
              <button className="icon-btn" style={{ width: 30, height: 30 }} title={t('common.remove')} onClick={() => onRemove(w.id)}>
                <Icon name="trash" size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
