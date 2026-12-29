import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icons.jsx';
import { useI18n } from '../i18n.jsx';

const clamp = (v, min, max) => Math.min(Math.max(v, min), max);

export default function WindowShell({
  id, title, icon = 'layers', geom, z, focused, minimized, status = true,
  onClose, onMinimize, onFocus, onMove, onResize, children,
}) {
  const { t } = useI18n();
  const drag = useRef(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!dragging) return;
    function move(e) {
      const d = drag.current;
      if (!d) return;
      if (d.mode === 'move') {
        onMove(id, {
          x: clamp(d.x + e.clientX - d.sx, -geom.w + 140, window.innerWidth - 80),
          y: clamp(d.y + e.clientY - d.sy, 52, window.innerHeight - 60),
        });
      } else {
        onResize(id, {
          w: clamp(d.w + e.clientX - d.sx, 360, window.innerWidth - 16),
          h: clamp(d.h + e.clientY - d.sy, 300, window.innerHeight - 70),
        });
      }
    }
    function up() {
      drag.current = null;
      setDragging(false);
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging]);

  return (
    <div
      className={`win${focused ? ' focused' : ''}${minimized ? ' minimized' : ''}${dragging ? ' dragging' : ''}`}
      style={{ left: geom.x, top: geom.y, width: geom.w, height: minimized ? 'auto' : geom.h, zIndex: z }}
      onPointerDown={() => { if (!focused) onFocus(id); }}
    >
      <div
        className="win-titlebar"
        onPointerDown={(e) => {
          if (e.button !== 0 || e.target.closest('button')) return;
          onFocus(id);
          drag.current = { mode: 'move', sx: e.clientX, sy: e.clientY, x: geom.x, y: geom.y };
          setDragging(true);
        }}
        onDoubleClick={() => { if (minimized) onMinimize(id); }}
      >
        <div className="win-icon"><Icon name={icon} /></div>
        <div className="win-title">{title}</div>
        {status && <div className="win-status-dot pulse" />}
        <div className="win-controls">
          <button
            className="win-ctrl-btn minimize"
            title={minimized ? t('window.restore') : t('window.minimize')}
            onClick={() => onMinimize(id)}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M5 12h14" /></svg>
          </button>
          <button className="win-ctrl-btn close" title={t('common.close')} onClick={() => onClose(id)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
      </div>

      {!minimized && (
        <>
          <div className="win-body">
            <div className="win-body-inner">{children}</div>
          </div>

          <div className="win-footer">
            <div
              className="win-resize-handle"
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                onFocus(id);
                drag.current = { mode: 'resize', sx: e.clientX, sy: e.clientY, w: geom.w, h: geom.h };
                setDragging(true);
              }}
              title={t('window.resize')}
            >
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                <line x1="9.5" y1="3" x2="3" y2="9.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                <line x1="9.5" y1="6.5" x2="6.5" y2="9.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              </svg>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
