import { useCallback, useEffect, useState } from 'react';
import { api, ago, bytes } from '../api.js';
import { Icon } from './Icons.jsx';
import { useI18n } from '../i18n.jsx';

const SOURCE_NAMES = {
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
};

function sourceName(source) {
  return SOURCE_NAMES[source] || source;
}

function sourceStatus(source, t) {
  if (source.running) return t('local.status.api');
  if (source.fromDisk) return t('local.status.disk');
  if (source.available) return t('local.status.detected');
  return t('local.status.unavailable');
}

export default function LocalView({ state, onImported, onOpen, toast }) {
  const { t, locale } = useI18n();
  const [inventory, setInventory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    setError(null);
    try {
      setInventory(await api.localModels(refresh));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); }, [load, locale]);

  async function runImport() {
    setImporting(true);
    setError(null);
    setResult(null);
    try {
      const data = await api.importLocal(false);
      setResult(data);
      if (data.failed) toast(t('local.importedErrors', { imported: data.imported, failed: data.failed }), 'err');
      else toast(t(data.imported === 1 ? 'local.importedToastOne' : 'local.importedToastMany', { count: data.imported }), 'ok');
      try { await onImported?.(); } catch { /* le catalogue sera recharge au prochain passage */ }
      await load(true);
    } catch (e) {
      setError(e.message);
      toast(e.message, 'err');
    } finally {
      setImporting(false);
    }
  }

  const fallback = state?.local || {};
  const counts = inventory?.counts || fallback.counts || { total: 0, matched: 0, ollama: 0, lmstudio: 0 };
  const sources = inventory?.sources || fallback.sources || {};
  const items = inventory?.items || [];
  const busy = refreshing || importing;

  return (
    <>
      <div className="stats">
        <div className="stat">
          <div className="stat-k"><Icon name="monitor" size={13} /> {t('local.models')}</div>
          <div className="stat-v">{counts.total ?? 0}</div>
        </div>
        <div className="stat">
          <div className="stat-k"><Icon name="external" size={13} /> {t('local.matched')}</div>
          <div className="stat-v">{counts.matched ?? 0}<small>{t('stats.of', { total: counts.total ?? 0 })}</small></div>
        </div>
        <div className="stat">
          <div className="stat-k"><Icon name="layers" size={13} /> Ollama</div>
          <div className="stat-v">{counts.ollama ?? 0}</div>
        </div>
        <div className="stat">
          <div className="stat-k"><Icon name="layers" size={13} /> LM Studio</div>
          <div className="stat-v">{counts.lmstudio ?? 0}</div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <h3>{t('local.sources')}</h3>
            <p className="hint" style={{ marginBottom: 0 }}>
              {t('local.sourcesHint')}
            </p>
          </div>
          <button className="btn small" onClick={() => load(true)} disabled={busy}>
            {refreshing ? <span className="spinner" /> : <Icon name="refresh" size={13} />}
            {t('common.refresh')}
          </button>
        </div>
        <div className="source-grid">
          {['ollama', 'lmstudio'].map((id) => {
            const source = sources[id] || {};
            return (
              <div className={`source-card${source.available ? '' : ' off'}`} key={id}>
                <div className="source-head">
                  <span className={`status-dot${source.running ? ' connected' : ''}`} />
                  <strong>{sourceName(id)}</strong>
                  <span className="source-state">{sourceStatus(source, t)}</span>
                </div>
                <div className="source-url">{source.url || t('local.defaultUrl')}</div>
                <div className="source-detail">
                  {t((counts[id] ?? 0) === 1 ? 'local.modelCountOne' : 'local.modelCountMany', { count: counts[id] ?? 0 })}
                  {source.error ? ` · ${source.error}` : ''}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="local-toolbar">
        <div>
          <div className="local-toolbar-title">
            {t((counts.matched ?? 0) === 1 ? 'local.readyOne' : 'local.readyMany', { count: counts.matched ?? 0 })}
          </div>
          <div className="local-toolbar-sub">
            {t('local.uncertain')}
            {(counts.matched ?? 0) > 50 ? t('local.limit') : ''}
          </div>
        </div>
        <button className="btn primary" onClick={runImport} disabled={busy || !(counts.matched > 0)}>
          {importing ? <span className="spinner" /> : <Icon name="download" />}
          {importing ? t('local.importing') : t('local.import')}
        </button>
      </div>

      {error && <div className="note warn">{error}</div>}
      {result && (
        <div className={`note local-result ${result.failed ? 'warn' : 'ok'}`}>
          <strong>{t(result.imported === 1 ? 'local.importedResultOne' : 'local.importedResultMany', { count: result.imported })}</strong>{' '}
          {t('local.importedOutOf', { total: result.total })}
          {result.failed > 0 && (
            <ul className="local-errors">
              {result.errors.map((entry) => (
                <li key={entry.id}><code>{entry.id}</code> : {entry.error}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {loading && !inventory ? (
        <div className="skeleton" style={{ height: 180 }} />
      ) : items.length === 0 ? (
        <div className="empty">
          <Icon name="monitor" />
          <h3>{counts.total ? t('local.emptyFilteredTitle') : t('local.emptyTitle')}</h3>
          <p>{t('local.emptyBody')}</p>
          <button className="btn secondary" onClick={() => load(true)} disabled={busy}>
            <Icon name="refresh" /> {t('local.searchAgain')}
          </button>
        </div>
      ) : (
        <div className="local-list">
          {items.map((item) => (
            <article className="local-item" key={item.key}>
              <div className="local-main">
                <div className="model-row">
                  <span className={`tag ${item.source === 'ollama' ? 'gguf' : 'mlx'}`}>
                    {sourceName(item.source)}
                  </span>
                  <div className="model-id" title={item.name}>{item.name}</div>
                  {item.quantization && <span className="quant-pill">{item.quantization}</span>}
                  {item.loaded && <span className="tag installed">{t('common.loaded')}</span>}
                </div>
                <div className="model-meta">
                  {item.hfId ? (
                    <span className="local-hf" title={t('local.associatedTitle')}>{item.hfId}</span>
                  ) : (
                    <span>{t('local.unmatched')}</span>
                  )}
                  {item.hfId && (
                    <>
                      <span className="sep">·</span>
                      <span>{item.match === 'registry' ? t('local.matchRegistry') : t('local.matchCatalog')}</span>
                    </>
                  )}
                  {item.size != null && <><span className="sep">·</span><span>{bytes(item.size, locale)}</span></>}
                  {item.format && <><span className="sep">·</span><span>{item.format}</span></>}
                  {item.modifiedAt && <><span className="sep">·</span><span>{ago(item.modifiedAt, locale)}</span></>}
                </div>
              </div>
              <div className="local-action">
                {item.inCatalog ? (
                  <button className="btn small secondary" onClick={() => onOpen(item.hfId)}>
                    <Icon name="external" size={13} /> {t('local.viewCard')}
                  </button>
                ) : item.hfId ? (
                  <span className="local-pending">{t('local.ready')}</span>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}