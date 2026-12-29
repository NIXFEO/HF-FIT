import { useEffect, useState } from 'react';
import { Icon } from './Icons.jsx';
import { useI18n } from '../i18n.jsx';
import { formatInt, frNum } from '../api.js';

const TASKS = [
  ['text-generation', 'tasks.textLlm'],
  ['image-text-to-text', 'tasks.visionText'],
  ['automatic-speech-recognition', 'tasks.audioText'],
  ['text-to-image', 'tasks.imageGeneration'],
  ['sentence-similarity', 'tasks.embeddings'],
];

export default function SettingsView({ state, onSave, onTest, onMachine, toast }) {
  const { t, locale } = useI18n();
  const s = state?.settings || {};
  const machines = state?.machines || [];
  const [form, setForm] = useState(null);
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);
  const [newPc, setNewPc] = useState({ name: '', gpuName: '', ramGb: 16, vramGb: 8, unified: false, bandwidthGbps: 0, diskFreeGb: 250 });

  useEffect(() => {
    if (!form && s.pollHours != null) setForm({ ...s });
  }, [s, form]);

  if (!form) return <div className="skeleton" style={{ height: 320 }} />;

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  async function save(patch) {
    setSaving(true);
    try {
      await onSave(patch);
      toast(t('common.saved'), 'ok');
    } catch (e) {
      toast(e.message, 'err');
    } finally { setSaving(false); }
  }

  const patch = {
    tasks: form.tasks, minLikes: Number(form.minLikes), minDownloads: Number(form.minDownloads),
    showAllNew: form.showAllNew, pollHours: Number(form.pollHours),
    contextTokens: Number(form.contextTokens), quantPreference: form.quantPreference,
    notifyDesktop: form.notifyDesktop,
  };

  function addPc(e) {
    e.preventDefault();
    if (!newPc.name.trim()) return toast(t('settings.nameRequired'), 'err');
    onMachine({ op: 'add', machine: newPc });
    setNewPc({ name: '', gpuName: '', ramGb: 16, vramGb: 8, unified: false, bandwidthGbps: 0, diskFreeGb: 250 });
  }

  return (
    <>
      <div className="card">
        <div className="card-head">
          <div>
            <h3>{t('settings.tokenTitle')}</h3>
            <p className="hint" style={{ marginBottom: 0 }}>
              {t('settings.tokenHint', { path: '~/.config/hf-fit/config.json' })}
            </p>
          </div>
          <span className={`badge ${s.tokenConfigured ? 'gpu' : 'unknown'}`}>
            <span className="bdot" />{s.tokenConfigured ? t('settings.tokenConfigured') : t('settings.tokenAbsent')}
          </span>
        </div>
        <div className="inline" style={{ marginTop: 13 }}>
          <input
            className="input" type="password" autoComplete="off"
            placeholder={s.tokenConfigured ? t('settings.tokenReplace') : 'hf_...'}
            value={token} onChange={(e) => setToken(e.target.value)}
          />
          <button className="btn" disabled={!token.trim()} onClick={() => { save({ token }); setToken(''); }}>
            {t('common.save')}
          </button>
          {s.tokenConfigured && (
            <button className="btn ghost" onClick={() => save({ token: '' })}>{t('settings.tokenRemove')}</button>
          )}
        </div>
      </div>

      <div className="card">
        <h3>{t('settings.watchTitle')}</h3>
        <p className="hint">{t('settings.watchHint')}</p>

        <div className="field">
          <label>{t('settings.categories')}</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            {TASKS.map(([k, labelKey]) => (
              <label key={k} className="check">
                <input
                  type="checkbox" checked={form.tasks.includes(k)}
                  onChange={(e) => set('tasks', e.target.checked ? [...form.tasks, k] : form.tasks.filter((t) => t !== k))}
                />
                {t(labelKey)}
              </label>
            ))}
          </div>
        </div>

        <div className="row3">
          <div className="field">
            <label>{t('settings.minLikes')}</label>
            <input className="input" type="number" min="0" value={form.minLikes} onChange={(e) => set('minLikes', e.target.value)} />
          </div>
          <div className="field">
            <label>{t('settings.minDownloads')}</label>
            <input className="input" type="number" min="0" value={form.minDownloads} onChange={(e) => set('minDownloads', e.target.value)} />
          </div>
          <div className="field">
            <label>{t('settings.frequency')}</label>
            <select className="input" value={form.pollHours} onChange={(e) => set('pollHours', e.target.value)}>
              <option value={1}>{t('settings.everyHour')}</option>
              <option value={3}>{t('settings.everyHours', { count: 3 })}</option>
              <option value={6}>{t('settings.everyHours', { count: 6 })}</option>
              <option value={12}>{t('settings.everyHours', { count: 12 })}</option>
              <option value={24}>{t('settings.daily')}</option>
            </select>
          </div>
        </div>

        <label className="check" style={{ marginTop: 2 }}>
          <input type="checkbox" checked={form.showAllNew} onChange={(e) => set('showAllNew', e.target.checked)} />
          {t('settings.showAll')}
        </label>
      </div>

      <div className="card">
        <h3>{t('settings.engineTitle')}</h3>
        <p className="hint">{t('settings.engineHint')}</p>
        <div className="row">
          <div className="field">
            <label>{t('settings.defaultContext')}</label>
            <select className="input" value={form.contextTokens} onChange={(e) => set('contextTokens', e.target.value)}>
              {[2048, 4096, 8192, 16384, 32768, 65536, 131072].map((count) => (
                <option value={count} key={count}>{formatInt(count, locale)} {t('model.tokens', { count: '' }).trim()}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>{t('settings.priority')}</label>
            <select className="input" value={form.quantPreference} onChange={(e) => set('quantPreference', e.target.value)}>
              <option value="balanced">{t('settings.balanced')}</option>
              <option value="speed">{t('settings.speedPriority')}</option>
              <option value="quality">{t('settings.qualityPriority')}</option>
            </select>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="switch-row">
          <div>
            <div className="lbl">{t('settings.desktopNotifications')}</div>
            <div className="sub">{t('settings.desktopHint')}</div>
          </div>
          <label className="check">
            <input type="checkbox" checked={form.notifyDesktop} onChange={(e) => set('notifyDesktop', e.target.checked)} />
          </label>
        </div>
        <div className="switch-row">
          <div>
            <div className="lbl">{t('settings.testNotification')}</div>
            <div className="sub">{t('settings.testNotificationHint')}</div>
          </div>
          <button className="btn small" onClick={onTest}><Icon name="bell" size={14} /> {t('settings.test')}</button>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <h3>{t('settings.machines')}</h3>
            <p className="hint" style={{ marginBottom: 0 }}>{t('settings.machinesHint')}</p>
          </div>
          <button className="btn small" onClick={() => onMachine({ op: 'detect' })}><Icon name="refresh" size={13} /> {t('settings.redetect')}</button>
        </div>

        <div style={{ marginTop: 14 }}>
          {machines.map((m) => (
            <div key={m.id} className="watch-item">
              <span className="kind">{m.local ? t('settings.localMachine') : t('settings.addedMachine')}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="id">{m.name} {m.unified ? `· ${t('settings.unifiedMemory')}` : ''}</div>
                <div style={{ fontSize: 11, color: 'var(--dim)' }}>
                  {t('settings.machineSpecs', {
                    ram: frNum(m.ramGb, 0, locale),
                    vram: frNum(m.vramGb, 0, locale),
                    bandwidth: frNum(m.bandwidthGbps, 0, locale),
                    disk: m.diskFreeGb ?? '?',
                  })}
                </div>
              </div>
              {!m.local && (
                <button className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => onMachine({ op: 'remove', id: m.id })}>
                  <Icon name="trash" size={14} />
                </button>
              )}
            </div>
          ))}
        </div>

        <form onSubmit={addPc} style={{ marginTop: 16, borderTop: '1px solid var(--line-soft)', paddingTop: 16 }}>
          <div className="row3">
            <div className="field"><label>{t('settings.machineName')}</label><input className="input" placeholder={t('settings.machineNamePlaceholder')} value={newPc.name} onChange={(e) => setNewPc({ ...newPc, name: e.target.value })} /></div>
            <div className="field"><label>{t('settings.gpu')}</label><input className="input" placeholder="RTX 4070" value={newPc.gpuName} onChange={(e) => setNewPc({ ...newPc, gpuName: e.target.value })} /></div>
            <div className="field"><label>{t('settings.ramGb')}</label><input className="input" type="number" value={newPc.ramGb} onChange={(e) => setNewPc({ ...newPc, ramGb: Number(e.target.value) })} /></div>
          </div>
          <div className="row3">
            <div className="field"><label>{t('settings.vramGb')}</label><input className="input" type="number" value={newPc.vramGb} onChange={(e) => setNewPc({ ...newPc, vramGb: Number(e.target.value) })} /></div>
            <div className="field"><label>{t('settings.bandwidthAuto')}</label><input className="input" type="number" value={newPc.bandwidthGbps} onChange={(e) => setNewPc({ ...newPc, bandwidthGbps: Number(e.target.value) })} /></div>
            <div className="field"><label>{t('settings.diskGb')}</label><input className="input" type="number" value={newPc.diskFreeGb} onChange={(e) => setNewPc({ ...newPc, diskFreeGb: Number(e.target.value) })} /></div>
          </div>
          <div className="inline" style={{ justifyContent: 'space-between' }}>
            <label className="check">
              <input type="checkbox" checked={newPc.unified} onChange={(e) => setNewPc({ ...newPc, unified: e.target.checked })} />
              {t('settings.unifiedMemoryOption')}
            </label>
            <button className="btn" type="submit"><Icon name="plus" size={14} /> {t('settings.addMachine')}</button>
          </div>
        </form>
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
        <button className="btn primary" disabled={saving} onClick={() => save(patch)}>
          <Icon name="check" /> {t('settings.saveAll')}
        </button>
      </div>

      <div className="card about-card">
        <img src="/brand/nixfeo-aile-degrade.svg" alt="Nixfeo" width="19" height="32" />
        <div>
          <h3>{t('settings.aboutTitle')}</h3>
          <p className="hint">{t('settings.aboutBody')}</p>
          <div className="inline">
            <a className="btn small" href="https://github.com/nixfeo-root/HF-FIT" target="_blank" rel="noopener noreferrer">
              <Icon name="external" size={13} /> {t('settings.aboutSource')}
            </a>
            <a className="btn small" href="https://nixfeo.com" target="_blank" rel="noopener noreferrer">
              <Icon name="external" size={13} /> nixfeo.com
            </a>
          </div>
        </div>
      </div>
    </>
  );
}
