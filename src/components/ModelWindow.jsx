import { useEffect, useState } from 'react';
import { Icon } from './Icons.jsx';
import WindowShell from './WindowShell.jsx';
import { api, ago, bytes, num, formatInt, frNum } from '../api.js';
import { useI18n } from '../i18n.jsx';

export default function ModelWindow({
  id, geom, z, focused, minimized, machine,
  onClose, onMinimize, onFocus, onMove, onResize, onWatch, toast,
}) {
  const { t, locale } = useI18n();
  const [item, setItem] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let dead = false;
    setItem(null);
    setErr(null);
    api.model(id)
      .then((d) => { if (!dead) setItem(d.item); })
      .catch((e) => { if (!dead) setErr(e.message); });
    return () => { dead = true; };
  }, [id, locale]);

  async function refresh() {
    setBusy(true);
    try {
      const d = await api.refreshModel(id);
      setItem(d.item);
      toast(t('toast.modelUpdated'), 'ok');
    } catch (e) {
      toast(e.message, 'err');
    } finally { setBusy(false); }
  }

  function copy(text) {
    navigator.clipboard?.writeText(text);
    toast(t('common.copied'), 'ok');
  }

  const fit = item?.fit;
  const best = fit?.best;
  const installed = Array.isArray(item?.installed) ? item.installed : [];
  const installedTitle = installed.map((entry) => {
    const source = entry.source === 'ollama' ? 'Ollama' : entry.source === 'lmstudio' ? 'LM Studio' : entry.source;
    return [source, entry.name, entry.quantization, entry.size ? bytes(entry.size, locale) : null]
      .filter(Boolean).join(' · ');
  }).join(' | ');

  return (
    <WindowShell
      id={id}
      title={item ? item.id : id}
      geom={geom}
      z={z}
      focused={focused}
      minimized={minimized}
      status={Boolean(fit)}
      onClose={onClose}
      onMinimize={onMinimize}
      onFocus={onFocus}
      onMove={onMove}
      onResize={onResize}
    >
      {err && <div className="note warn">{err}</div>}
      {!item && !err && <div className="skeleton" style={{ height: 240 }} />}

      {item && (
        <>
          <div className="model-meta" style={{ marginTop: 0 }}>
            <span>{item.paramsLabel}</span>
            {item.license && <><span className="sep">·</span><span>{item.license}</span></>}
            <span className="sep">·</span>
            <span>{num(item.downloads, locale)} {t('common.downloadsShort')}</span>
            <span className="sep">·</span>
            <span>{num(item.likes, locale)} {item.likes > 1 ? t('common.likes') : t('common.like')}</span>
            <span className="sep">·</span>
            <span>{t('model.created', { when: ago(item.createdAt, locale) })}</span>
          </div>

          <div className="win-badges">
            <span className={`badge ${fit?.verdict}`}><span className="bdot" />{fit?.verdictLabel}</span>
            {best && <span className="quant-pill">{best.label}</span>}
            {installed.length > 0 && (
              <span className="tag installed" title={t('model.installedTitle', { details: installedTitle })}>
                <Icon name="check" size={11} /> {t('model.installed')}
              </span>
            )}
            <span style={{ flex: 1 }} />
            <button className={`btn small${item.watched ? '' : ' primary'}`} onClick={() => onWatch(item.id, item.watched)}>
              <Icon name="star" fill={item.watched ? 'currentColor' : 'none'} />
              {item.watched ? t('model.followed') : t('model.follow')}
            </button>
          </div>

          {fit?.note && <div className="note warn" style={{ marginTop: 12 }}>{fit.note}</div>}

          {installed.length > 0 && (
            <div className="note ok installed-note">
              <strong>{t('model.alreadyInstalled')}</strong>
              <div className="installed-lines">
                {installed.map((entry, index) => {
                  const source = entry.source === 'ollama' ? 'Ollama' : entry.source === 'lmstudio' ? 'LM Studio' : entry.source;
                  return (
                    <div className="installed-line" key={`${entry.source}:${entry.name}:${index}`}>
                      <span className={`tag ${entry.source === 'ollama' ? 'gguf' : 'mlx'}`}>{source}</span>
                      <code>{entry.name}</code>
                      {entry.quantization && <span className="quant-pill">{entry.quantization}</span>}
                      {entry.size != null && <span>{bytes(entry.size, locale)}</span>}
                      {entry.state === 'loaded' && <span>· {t('common.loaded')}</span>}
                    </div>
                  );
                })}
              </div>
              <div className="fineprint">
                {t('model.installedVariantHint')}
              </div>
            </div>
          )}

          {best && (
            <>
              <div className="section-title">{t('model.compatibility', { machine: machine?.name || t('app.machineFallback') })}</div>
              <div className="kv">
                <div><div className="k">{t('model.downloadSize')}</div><div className="v">{bytes(best.bytes, locale)}</div></div>
                <div><div className="k">{t('model.memoryNeeded')}</div><div className="v">{frNum(best.memGb, locale)} {t('common.gb')}</div></div>
                <div><div className="k">{t('model.estimatedSpeed')}</div><div className="v">{best.tokensPerSec != null ? `~${frNum(best.tokensPerSec, locale)} ${t('common.toks')}` : t('model.speedUnknown')}</div></div>
                <div><div className="k">{t('model.usableVram')}</div><div className="v">{machine?.vramGb ?? '?'} {t('common.gb')}</div></div>
                <div><div className="k">{t('model.context')}</div><div className="v">{t('model.tokens', { count: formatInt(fit.assumptions?.contextTokens, locale) })}</div></div>
                <div><div className="k">{t('model.kvCache')}</div><div className="v">{frNum(fit.kvGb, locale)} {t('common.gb')}{fit.kvSource === 'estime' ? ` (${t('model.estimated')})` : ''}</div></div>
              </div>
              {best.diskOk === false && (
                <div className="note warn" style={{ marginTop: 10 }}>
                  {t('model.diskWarning')}
                </div>
              )}

              <div className="section-title">{t('model.install')}</div>
              <div className="cmd">
                <code>{item.install}</code>
                <button onClick={() => copy(item.install)}>{t('common.copy')}</button>
              </div>
              {item.isGguf && (
                <p className="fineprint">
                  {t(item.installSharded ? 'model.installHintSharded' : 'model.installHint')}
                </p>
              )}
            </>
          )}

          <div className="section-title">{t('model.variants', { count: fit?.variants?.length || 0 })}</div>
          <table className="variants">
            <thead>
              <tr><th>{t('model.format')}</th><th className="num">{t('model.downloadColumn')}</th><th className="num">{t('model.memory')}</th><th className="num">{t('model.speed')}</th><th>{t('model.verdict')}</th></tr>
            </thead>
            <tbody>
              {(fit?.variants || []).map((v) => (
                <tr key={v.key} className={best && v.key === best.key ? 'best' : v.tier === 'no' ? 'no' : ''}>
                  <td>{v.label}{v.exact ? '' : ' *'}</td>
                  <td className="num">{bytes(v.bytes, locale)}</td>
                  <td className="num">{frNum(v.memGb, locale)} {t('common.gb')}</td>
                  <td className="num">{v.tokensPerSec != null ? frNum(v.tokensPerSec, locale) : '—'}</td>
                  <td>{v.tierLabel}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {(fit?.variants || []).some((v) => !v.exact) && (
            <p className="fineprint">
              {t('model.estimatedVariant')}
            </p>
          )}

          <div className="section-title">{t('model.details')}</div>
          <div className="kv">
            <div><div className="k">{t('model.task')}</div><div className="v">{item.pipeline_tag || '?'}</div></div>
            <div><div className="k">{t('model.format')}</div><div className="v">{item.format}</div></div>
            <div><div className="k">{t('model.parameters')}</div><div className="v">{item.params ? formatInt(item.params, locale) : '?'}</div></div>
            <div><div className="k">{t('model.modified')}</div><div className="v">{ago(item.lastModified, locale)}</div></div>
          </div>

          <div className="win-actions">
            <a className="btn" href={item.url} target="_blank" rel="noreferrer">
              <Icon name="external" /> Hugging Face
            </a>
            <button className="btn ghost" onClick={refresh} disabled={busy}>
              <Icon name="refresh" /> {busy ? t('model.refreshing') : t('common.refresh')}
            </button>
          </div>
        </>
      )}
    </WindowShell>
  );
}
