// Ajustes propios de una lista: los mismos que en la TV y los celulares (settings-model.ts de las apps).
import { useEffect, useState } from 'react';
import { normalizeSourceSettings } from '@shared/data/settings-model';

import type { PcSource } from './model';

export default function SourceSettings({ source, onSave }: { source: PcSource; onSave: (s: PcSource) => void }) {
  const initial = normalizeSourceSettings(source.config.settings ?? {});
  const [st, setSt] = useState(initial);
  const [enabled, setEnabled] = useState(source.enabled);
  useEffect(() => {
    setSt(normalizeSourceSettings(source.config.settings ?? {}));
    setEnabled(source.enabled);
  }, [source]);

  const save = () => {
    // Se conserva lo que la PC no edita (p. ej. el estilo de subtítulos de esta lista).
    const settings = { ...(source.config.settings ?? {}), format: st.format, userAgent: st.userAgent, autoRefreshHours: st.autoRefreshHours, epgOffsetHours: st.epgOffsetHours };
    onSave({ ...source, enabled, config: { ...source.config, settings } });
  };

  return (
    <div className="body">
      <div className="card">
        <h3>Ajustes de esta lista</h3>
        <div className="field">
          <label>
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} style={{ marginRight: 8, accentColor: 'var(--accent)' }} />
            Lista activada (si la apagas, no se muestra en los aparatos)
          </label>
        </div>
        <div className="grid2">
          <div className="field">
            <label>Formato de los canales</label>
            <select value={st.format} onChange={(e) => setSt({ ...st, format: e.target.value as typeof st.format })}>
              <option value="global">El de la app</option>
              <option value="auto">Automático</option>
              <option value="ts">TS</option>
              <option value="m3u8">HLS (m3u8)</option>
            </select>
          </div>
          <div className="field">
            <label>Actualizar sola cada (horas, 0 = nunca)</label>
            <input type="number" min={0} max={168} value={st.autoRefreshHours ?? 0} onChange={(e) => setSt({ ...st, autoRefreshHours: Number(e.target.value) || 0 })} />
          </div>
          <div className="field">
            <label>User-Agent propio (vacío = el de la app)</label>
            <input value={st.userAgent ?? ''} onChange={(e) => setSt({ ...st, userAgent: e.target.value })} />
          </div>
          <div className="field">
            <label>Ajustar la hora de la guía (horas, −12 a 14)</label>
            <input type="number" step={0.5} min={-12} max={14} value={st.epgOffsetHours ?? 0} onChange={(e) => setSt({ ...st, epgOffsetHours: Number(e.target.value) || 0 })} />
          </div>
        </div>
        <button className="btn primary" onClick={save}>Guardar ajustes</button>
      </div>
    </div>
  );
}
