import { useEffect, useMemo, useState } from 'react';
import WindowShell from './WindowShell.jsx';
import { api, ago, bytes, num, formatInt, frNum } from '../api.js';
import { useI18n } from '../i18n.jsx';

const ORDER = [
  'fp32', 'bf16', 'fp16', 'mlx-8bit', 'q8_0', 'int8', 'q6_k', 'q5_k_m', 'q5_0',
  'mlx-4bit', 'awq-4bit', 'gptq-4bit', 'q4_k_m', 'q4_0', 'q3_k_m', 'q2_k',
];

function short(id) {
  return id?.split('/')[1] || id || '?';
}

export default function CompareWindow({
  id, ids, geom, z, focused, minimized, machine,
  onClose, onMinimize, onFocus, onMove, onResize,
}) {
  const { t, locale } = useI18n();
  const [items, setItems] = useState([]);
  const [err, setErr] = useState(null);

  useEffect(() => {
    let dead = false;
    setErr(null);
    Promise.all(ids.map((mid) => api.model(mid).then((d) => d.item)))
      .then((list) => { if (!dead) setItems(list); })
      .catch((e) => { if (!dead) setErr(e.message); });
    return () => { dead = true; };
  }, [ids.join('|'), locale]);

  const [a, b] = items;

  const union = useMemo(() => {
    if (!a || !b) return [];
    const keys = new Set([
      ...(a.fit?.variants || []).map((v) => v.key),
      ...(b.fit?.variants || []).map((v) => v.key),
    ]);
    return [...keys].sort((x, y) => ORDER.indexOf(x) - ORDER.indexOf(y));
  }, [a, b]);

  const faster = a && b && a.fit?.best?.tokensPerSec != null && b.fit?.best?.tokensPerSec != null
    ? (a.fit.best.tokensPerSec >= b.fit.best.tokensPerSec ? a : b)
    : null;
  const lighter = a && b && a.fit?.best && b.fit?.best
    ? (a.fit.best.memGb <= b.fit.best.memGb ? a : b)
    : null;

  return (
    <WindowShell
      id={id}
      title={a && b ? `${t('compare.title')} · ${short(a.id)} vs ${short(b.id)}` : t('compare.title')}
      icon="compare"
      geom={geom}
      z={z}
      focused={focused}
      minimized={minimized}
      status={Boolean(a && b)}
      onClose={onClose}
      onMinimize={onMinimize}
      onFocus={onFocus}
      onMove={onMove}
      onResize={onResize}
    >
      {err && <div className="note warn">{err}</div>}
      {!err && !a && <div className="skeleton" style={{ height: 260 }} />}

      {a && b && (
        <>
          <div className="cmp-heads">
            <div className="cmp-corner">{t('compare.onMachine', { machine: machine?.name || t('app.machineFallback') })}</div>
            {[a, b].map((m) => (
              <div className="cmp-head" key={m.id}>
                <div className="cmp-head-name">{m.id}</div>
                <div className="cmp-head-meta">
                  {m.paramsLabel}
                  {m.license ? ` · ${m.license}` : ''}
                  {m.isGguf ? ' · GGUF' : m.isMlx ? ' · MLX' : ''}
                </div>
                <div className="cmp-head-badges">
                  <span className={`badge ${m.fit?.verdict}`}><span className="bdot" />{m.fit?.verdictLabel}</span>
                  {m.fit?.best && <span className="quant-pill">{m.fit.best.label}</span>}
                </div>
              </div>
            ))}
          </div>

          <div className="section-title">{t('compare.summary')}</div>
          <table className="cmp-table">
            <tbody>
              <tr>
                <td>{t('compare.memory')}</td>
                <td className={lighter?.id === a.id ? 'better' : ''}>{a.fit?.best ? `${frNum(a.fit.best.memGb, 1, locale)} ${t('common.gb')}` : '—'}</td>
                <td className={lighter?.id === b.id ? 'better' : ''}>{b.fit?.best ? `${frNum(b.fit.best.memGb, 1, locale)} ${t('common.gb')}` : '—'}</td>
              </tr>
              <tr>
                <td>{t('compare.download')}</td>
                <td>{a.fit?.best ? bytes(a.fit.best.bytes, locale) : '—'}</td>
                <td>{b.fit?.best ? bytes(b.fit.best.bytes, locale) : '—'}</td>
              </tr>
              <tr>
                <td>{t('compare.speed')}</td>
                <td className={faster?.id === a.id ? 'better' : ''}>{a.fit?.best?.tokensPerSec != null ? `~${frNum(a.fit.best.tokensPerSec, 1, locale)} ${t('common.toks')}` : '—'}</td>
                <td className={faster?.id === b.id ? 'better' : ''}>{b.fit?.best?.tokensPerSec != null ? `~${frNum(b.fit.best.tokensPerSec, 1, locale)} ${t('common.toks')}` : '—'}</td>
              </tr>
              <tr>
                <td>{t('compare.parameters')}</td>
                <td>{a.paramsLabel}</td>
                <td>{b.paramsLabel}</td>
              </tr>
              <tr>
                <td>{t('compare.kvCache')}</td>
                <td>{a.fit?.kvGb != null ? `${frNum(a.fit.kvGb, 1, locale)} ${t('common.gb')}` : '—'}</td>
                <td>{b.fit?.kvGb != null ? `${frNum(b.fit.kvGb, 1, locale)} ${t('common.gb')}` : '—'}</td>
              </tr>
              <tr>
                <td>{t('compare.license')}</td>
                <td>{a.license || '—'}</td>
                <td>{b.license || '—'}</td>
              </tr>
              <tr>
                <td>{t('compare.popularity')}</td>
                <td>{num(a.likes, locale)} {t('common.likes')} · {num(a.downloads, locale)} {t('common.downloadsShort')}</td>
                <td>{num(b.likes, locale)} {t('common.likes')} · {num(b.downloads, locale)} {t('common.downloadsShort')}</td>
              </tr>
              <tr>
                <td>{t('compare.created')}</td>
                <td>{ago(a.createdAt, locale)}</td>
                <td>{ago(b.createdAt, locale)}</td>
              </tr>
            </tbody>
          </table>

          <div className="section-title">{t('compare.sideBySide')}</div>
          <div className="cmp-scroll">
            <table className="cmp-table cmp-var">
              <thead>
                <tr>
                  <th>{t('model.format')}</th>
                  <th className="num">{short(a.id)} · {t('compare.downloadShort')}</th>
                  <th className="num">{t('compare.memoryLower')}</th>
                  <th className="num">{t('common.toks')}</th>
                  <th className="num">{short(b.id)} · {t('compare.downloadShort')}</th>
                  <th className="num">{t('compare.memoryLower')}</th>
                  <th className="num">{t('common.toks')}</th>
                </tr>
              </thead>
              <tbody>
                {union.map((key) => {
                  const va = a.fit?.variants?.find((v) => v.key === key);
                  const vb = b.fit?.variants?.find((v) => v.key === key);
                  const bestA = a.fit?.best?.key === key;
                  const bestB = b.fit?.best?.key === key;
                  return (
                    <tr key={key} className={bestA || bestB ? 'bestrow' : ''}>
                      <td className="fmt">
                        {va?.label || vb?.label || key}
                        {(bestA || bestB) && <span className="bestmark" title={t('common.recommended')}>★</span>}
                      </td>
                      <td className={`num${va?.tier === 'no' ? ' dim' : ''}`}>{va ? bytes(va.bytes, locale) : '—'}</td>
                      <td className={`num${va?.tier === 'no' ? ' dim' : ''}`}>{va ? `${frNum(va.memGb, 1, locale)} ${t('common.gb')}` : '—'}</td>
                      <td className={`num${va?.tier === 'no' ? ' dim' : ''}`}>{va?.tokensPerSec != null ? frNum(va.tokensPerSec, 1, locale) : '—'}</td>
                      <td className={`num${vb?.tier === 'no' ? ' dim' : ''}`}>{vb ? bytes(vb.bytes, locale) : '—'}</td>
                      <td className={`num${vb?.tier === 'no' ? ' dim' : ''}`}>{vb ? `${frNum(vb.memGb, 1, locale)} ${t('common.gb')}` : '—'}</td>
                      <td className={`num${vb?.tier === 'no' ? ' dim' : ''}`}>{vb?.tokensPerSec != null ? frNum(vb.tokensPerSec, 1, locale) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {faster && lighter && (
            <div className="note ok" style={{ marginTop: 14 }}>
              {lighter.id === faster.id
                ? t('compare.fasterSame', {
                  model: short(faster.id),
                  speed: frNum(faster.fit.best.tokensPerSec, 1, locale),
                })
                : t('compare.fasterOther', {
                  fast: short(faster.id),
                  speed: frNum(faster.fit.best.tokensPerSec, 1, locale),
                  light: short(lighter.id),
                  memory: frNum(Math.abs(a.fit.best.memGb - b.fit.best.memGb), 1, locale),
                })}
            </div>
          )}
          <p className="fineprint">
            {t('compare.estimateHint', {
              tokens: formatInt(a.fit?.assumptions?.contextTokens, locale),
              vram: frNum(machine?.vramGb, 1, locale),
            })}
          </p>
        </>
      )}
    </WindowShell>
  );
}
