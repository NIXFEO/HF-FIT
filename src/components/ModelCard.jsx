import { Icon } from './Icons.jsx';
import { ago, bytes, num, frNum } from '../api.js';
import { useI18n } from '../i18n.jsx';

export default function ModelCard({ m, selected, comparing, onOpen, onWatch, onCompare }) {
  const { t, locale } = useI18n();
  const fit = m.fit || {};
  const best = fit.best;
  const verdict = fit.verdict || 'unknown';
  const isLocal = m.id.split('/')[0].toLowerCase() === (m.author || '').toLowerCase();
  const installed = Array.isArray(m.installed) ? m.installed : [];
  const installedTitle = installed.map((entry) => {
    const source = entry.source === 'ollama' ? 'Ollama' : entry.source === 'lmstudio' ? 'LM Studio' : entry.source;
    const details = [
      entry.quantization,
      entry.size ? bytes(entry.size, locale) : null,
      entry.state === 'loaded' ? t('common.loaded') : null,
    ].filter(Boolean);
    return `${source}${details.length ? ` (${details.join(', ')})` : ''}`;
  }).join(' · ');

  return (
    <article className={`model${selected ? ' selected' : ''}`} onClick={() => onOpen(m.id)}>
      <div style={{ minWidth: 0 }}>
        <div className="model-row">
          <div className="model-id">
            <span className="author">{m.author}/</span>
            {m.id.slice(m.author.length + 1)}
          </div>
          {installed.length > 0 && (
            <span className="tag installed" title={t('model.installedTitle', { details: installedTitle })}>
              <Icon name="check" size={10} /> {t('model.installed')}
            </span>
          )}
          {m.isGguf && <span className="tag gguf">GGUF</span>}
          {m.isMlx && <span className="tag mlx">MLX</span>}
          {m.gated && <span className="tag gated">{t('model.gated')}</span>}
        </div>
        <div className="model-meta">
          <span>{m.paramsLabel}</span>
          {m.license && <><span className="sep">·</span><span>{m.license}</span></>}
          <span className="sep">·</span>
          <span title={t('common.downloads')}>{num(m.downloads, locale)} {t('common.downloadsShort')}</span>
          <span className="sep">·</span>
          <span>{num(m.likes, locale)} {m.likes > 1 ? t('common.likes') : t('common.like')}</span>
          <span className="sep">·</span>
          <span>{ago(m.createdAt, locale)}</span>
        </div>
      </div>

      <div className="fit-side">
        <div className="fit-facts">
          {best && (
            <>
              <span><b>{bytes(best.bytes, locale)}</b> {t('model.download')}</span>
              <span><b>{frNum(best.memGb, locale)}</b> {t('common.gb')} {t('model.inMemory')}</span>
              {best.tokensPerSec != null && <span><b>~{frNum(best.tokensPerSec, locale)}</b> {t('common.toks')}</span>}
            </>
          )}
        </div>
        {best && <span className="quant-pill">{best.label}</span>}
        <span className={`badge ${verdict}`}>
          <span className="bdot" />
          {fit.verdictLabel || t('model.unknownSize')}
        </span>
        <button
          className={`star compare${comparing ? ' on' : ''}`}
          title={comparing ? t('model.compareRemove') : t('model.compareAdd')}
          onClick={(e) => { e.stopPropagation(); onCompare(m.id); }}
        >
          <Icon name="compare" />
        </button>
        <button
          className={`star${m.watched ? ' on' : ''}`}
          title={m.watched ? t('model.watchRemove') : t('model.watchAdd')}
          onClick={(e) => { e.stopPropagation(); onWatch(m.id, m.watched); }}
        >
          <Icon name="star" fill={m.watched ? 'currentColor' : 'none'} />
        </button>
      </div>
    </article>
  );
}
