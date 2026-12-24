// Datos de conexión de una lista (Xtream/Dispatcharr, M3U o Stalker).
import { useEffect, useState } from 'react';

import type { PcSource, SourceType } from './model';

interface Props {
  source: PcSource;
  isNew: boolean;
  onSave: (s: PcSource) => void;
  onTest: (s: PcSource) => void;
  onDelete: () => void;
  testing: boolean;
}

const TYPES: { id: SourceType; label: string }[] = [
  { id: 'xtream', label: 'Xtream / Dispatcharr' },
  { id: 'm3u', label: 'Lista M3U' },
  { id: 'stalker', label: 'Portal Stalker' },
];

export default function SourceForm({ source, isNew, onSave, onTest, onDelete, testing }: Props) {
  const [s, setS] = useState<PcSource>(source);
  const [advanced, setAdvanced] = useState(false);
  useEffect(() => setS(source), [source]);

  const cfg = (k: string, v: string) => setS((x) => ({ ...x, config: { ...x.config, [k]: v || undefined } }));
  const sec = (k: string, v: string) => setS((x) => ({ ...x, secrets: { ...x.secrets, [k]: v || undefined } }));
  const problem =
    !s.name.trim() ? 'Ponle un nombre a la lista.'
    : s.type === 'xtream' && (!s.config.server || !s.config.username || !s.secrets.password) ? 'Faltan el servidor, el usuario o la contraseña.'
    : s.type === 'm3u' && !s.secrets.m3uUrl ? 'Falta la dirección de la lista M3U.'
    : s.type === 'stalker' && (!s.config.server || !/^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(s.secrets.mac ?? '')) ? 'Faltan el portal o una MAC válida (00:1A:79:…).'
    : null;
  const clean = (): PcSource => ({ ...s, name: s.name.trim(), secrets: { ...s.secrets, mac: s.secrets.mac?.toUpperCase() } });

  return (
    <div className="body">
      <div className="card">
        <h3>{isNew ? 'Nueva lista' : 'Datos de conexión'}</h3>
        <div className="grid2">
          <div className="field">
            <label>Nombre (lo que se ve en las pestañas)</label>
            <input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} placeholder="Mi lista" />
          </div>
          <div className="field">
            <label>Tipo</label>
            <select value={s.type} disabled={!isNew} onChange={(e) => setS({ ...s, type: e.target.value as SourceType })}>
              {TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </div>
        </div>

        {s.type === 'xtream' && (
          <>
            <div className="field">
              <label>Servidor</label>
              <input value={s.config.server ?? ''} onChange={(e) => cfg('server', e.target.value)} placeholder="https://servidor.ejemplo:8080" />
            </div>
            <div className="grid2">
              <div className="field">
                <label>Usuario</label>
                <input value={s.config.username ?? ''} onChange={(e) => cfg('username', e.target.value)} autoComplete="off" />
              </div>
              <div className="field">
                <label>Contraseña</label>
                <input type="password" value={s.secrets.password ?? ''} onChange={(e) => sec('password', e.target.value)} autoComplete="off" />
              </div>
            </div>
          </>
        )}

        {s.type === 'm3u' && (
          <div className="field">
            <label>Dirección de la lista M3U</label>
            <input value={s.secrets.m3uUrl ?? ''} onChange={(e) => sec('m3uUrl', e.target.value)} placeholder="https://…/lista.m3u" />
          </div>
        )}

        {s.type === 'stalker' && (
          <>
            <div className="grid2">
              <div className="field">
                <label>Portal</label>
                <input value={s.config.server ?? ''} onChange={(e) => cfg('server', e.target.value)} placeholder="http://portal.ejemplo/c/" />
              </div>
              <div className="field">
                <label>MAC</label>
                <input value={s.secrets.mac ?? ''} onChange={(e) => sec('mac', e.target.value)} placeholder="00:1A:79:00:00:00" />
              </div>
            </div>
            <button className="btn small" onClick={() => setAdvanced((a) => !a)}>{advanced ? 'Ocultar opciones avanzadas' : 'Opciones avanzadas (solo si el portal las pide)'}</button>
            {advanced && (
              <div className="grid2" style={{ marginTop: 12 }}>
                {([
                  ['serialNumber', 'Número de serie'], ['deviceId1', 'Device ID 1'], ['deviceId2', 'Device ID 2'],
                  ['signature', 'Firma'], ['signature2', 'Firma 2'], ['portalLogin', 'Usuario del portal'], ['portalPassword', 'Contraseña del portal'],
                ] as const).map(([k, label]) => (
                  <div className="field" key={k}>
                    <label>{label}</label>
                    <input type={k === 'portalPassword' ? 'password' : 'text'} value={s.secrets[k] ?? ''} onChange={(e) => sec(k, e.target.value)} autoComplete="off" />
                  </div>
                ))}
                <div className="field">
                  <label>Zona horaria (vacío = la de esta PC)</label>
                  <input value={s.config.timezone ?? ''} onChange={(e) => cfg('timezone', e.target.value)} placeholder="America/Mexico_City" />
                </div>
              </div>
            )}
          </>
        )}

        <div className="field" style={{ marginTop: 12 }}>
          <label>Guía propia (XMLTV, opcional)</label>
          <input value={s.config.epgUrl ?? ''} onChange={(e) => cfg('epgUrl', e.target.value)} placeholder="Vacío = la guía de la lista" />
        </div>

        {problem && <p className="hint">{problem}</p>}
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn primary" disabled={!!problem} onClick={() => onSave(clean())}>{isNew ? 'Agregar lista' : 'Guardar cambios'}</button>
          <button className="btn" disabled={!!problem || testing} onClick={() => onTest(clean())}>{testing ? 'Conectando…' : 'Probar y cargar canales'}</button>
          <div className="grow" />
          {!isNew && <button className="btn danger" onClick={onDelete}>Borrar lista</button>}
        </div>
      </div>
      <div className="card">
        <p className="hint" style={{ margin: 0 }}>
          Las contraseñas y la MAC se guardan solo en esta computadora y van tal cual dentro del archivo que exportes (como el respaldo de
          las apps). La PC se conecta directo a tu servidor; no hay servidores de T-Max en medio.
        </p>
      </div>
    </div>
  );
}
