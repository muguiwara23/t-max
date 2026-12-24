// Grupos y canales de una lista: ocultar, renombrar, ordenar y marcar favoritos.
// Ordena con la misma regla que las apps (sortGroups de mapping.ts).
import { useMemo, useState } from 'react';
import { sortGroups, type ChannelRow, type GroupRow } from '@shared/data/mapping';

import type { Loaded } from './loader';
import {
  editChannel,
  editGroup,
  gkey,
  groupSortKey,
  groupSortMode,
  setChannelOrder,
  setGroupOrder,
  toggleFavorite,
  type GroupSortMode,
  type PcConfig,
  type PcSource,
} from './model';

interface Props {
  config: PcConfig;
  setConfig: (c: PcConfig) => void;
  source: PcSource;
  loaded: Loaded | undefined;
  loading: string | null;
  error: string | null;
  onLoad: () => void;
}

const FAVS = '__favs__';

function Rename({ value, onDone }: { value: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(value);
  return (
    <input
      className="rename"
      autoFocus
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => onDone(v)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onDone(v);
        if (e.key === 'Escape') onDone(null);
      }}
    />
  );
}

export default function GroupsView({ config, setConfig, source, loaded, loading, error, onLoad }: Props) {
  const [sel, setSel] = useState<string | null>(null);
  const [gq, setGq] = useState('');
  const [cq, setCq] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const mode = groupSortMode(config, source.id);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of loaded?.channels ?? []) if (c.group_id) m.set(c.group_id, (m.get(c.group_id) ?? 0) + 1);
    return m;
  }, [loaded]);

  const groups = useMemo(() => {
    const list = (loaded?.groups ?? []).map((g) => {
      const u = config.groups[gkey(source.id, g.source_group_id)];
      return { ...g, providerSort: g.sort, manualSort: u?.manual_sort ?? null, hidden: !!u?.hidden, custom: u?.custom_name ?? null, count: counts.get(g.id) ?? 0 };
    });
    return sortGroups(list, mode);
  }, [loaded, config.groups, source.id, mode, counts]);

  const shownGroups = gq.trim() ? groups.filter((g) => (g.custom ?? g.name).toLowerCase().includes(gq.trim().toLowerCase())) : groups;

  const channelsOf = (groupId: string): ChannelRow[] => {
    const all = loaded?.channels ?? [];
    if (groupId === FAVS) {
      return all
        .filter((c) => config.channels[c.key]?.favorite)
        .sort((a, b) => (config.channels[a.key]?.fav_sort ?? 0) - (config.channels[b.key]?.fav_sort ?? 0));
    }
    return all
      .filter((c) => c.group_id === groupId)
      .sort((a, b) => (config.channels[a.key]?.manual_sort ?? 1e9 + a.sort) - (config.channels[b.key]?.manual_sort ?? 1e9 + b.sort));
  };
  const channels = sel ? channelsOf(sel) : [];
  const shownChannels = cq.trim() ? channels.filter((c) => (config.channels[c.key]?.custom_name ?? c.name).toLowerCase().includes(cq.trim().toLowerCase())) : channels;
  const favCount = (loaded?.channels ?? []).filter((c) => config.channels[c.key]?.favorite).length;

  if (!loaded) {
    return (
      <div className="empty">
        <div>
          <h3>Carga los canales de esta lista</h3>
          <p>La PC se conecta a tu servidor y trae los grupos y canales, igual que la TV.</p>
          {error && <p style={{ color: 'var(--danger)' }}>{error}</p>}
          <button className="btn primary" disabled={!!loading} onClick={onLoad}>{loading ?? 'Cargar canales'}</button>
        </div>
      </div>
    );
  }

  const setMode = (m: GroupSortMode) => {
    let c = { ...config, settings: { ...config.settings, [groupSortKey(source.id)]: m } };
    // Al pasar a "a mano", se parte del orden que se ve ahora.
    if (m === 'manual' && groups.every((g) => g.manualSort === null)) c = setGroupOrder(c, source.id, groups.map((g) => g.source_group_id));
    setConfig(c);
  };

  const moveGroup = (i: number, d: -1 | 1) => {
    const ids = groups.map((g) => g.source_group_id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    setConfig(setGroupOrder(config, source.id, ids));
  };

  const moveChannel = (i: number, d: -1 | 1) => {
    if (!sel) return;
    const keys = channels.map((c) => c.key);
    const j = i + d;
    if (j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j]!, keys[i]!];
    if (sel === FAVS) {
      let c = config;
      keys.forEach((k, n) => {
        c = editChannel(c, k, { fav_sort: n });
      });
      setConfig(c);
    } else {
      setConfig(setChannelOrder(config, keys));
    }
  };

  const setAllGroups = (hidden: boolean) => {
    let c = config;
    for (const g of shownGroups) c = editGroup(c, source.id, g.source_group_id, { hidden: hidden ? 1 : 0 });
    setConfig(c);
  };

  const groupLabel = (g: GroupRow & { custom: string | null }) => g.custom ?? g.name;

  return (
    <div className="body split">
      <div className="col">
        <div className="col-head">
          <div className="row">
            <span className="title grow">Grupos ({groups.length})</span>
            <button className="btn small" disabled={!!loading} onClick={onLoad}>{loading ?? 'Volver a cargar'}</button>
          </div>
          <div className="row">
            <select className="search" value={mode} onChange={(e) => setMode(e.target.value as GroupSortMode)}>
              <option value="provider">Orden: como viene en la lista</option>
              <option value="name">Orden: por nombre</option>
              <option value="manual">Orden: a mano</option>
            </select>
            <input className="search grow" placeholder="Buscar grupo" value={gq} onChange={(e) => setGq(e.target.value)} />
          </div>
          <div className="row">
            <button className="btn small" onClick={() => setAllGroups(false)}>Mostrar {gq ? 'estos' : 'todos'}</button>
            <button className="btn small" onClick={() => setAllGroups(true)}>Ocultar {gq ? 'estos' : 'todos'}</button>
            <span className="hint">{loaded.channels.length.toLocaleString('es-MX')} canales{loaded.orphans ? ` · ${loaded.orphans} sin grupo` : ''}</span>
          </div>
        </div>
        <div className="list">
          <div className={`item${sel === FAVS ? ' sel' : ''}`}>
            <span style={{ width: 16 }}>★</span>
            <span className="label" onClick={() => setSel(FAVS)}>Favoritos de esta lista</span>
            <span className="count">{favCount}</span>
          </div>
          {shownGroups.map((g) => {
            const i = groups.indexOf(g);
            const k = 'g:' + g.source_group_id;
            return (
              <div key={g.id} className={`item${sel === g.id ? ' sel' : ''}${g.hidden ? ' hidden' : ''}`}>
                <input
                  type="checkbox"
                  title={g.hidden ? 'Oculto: márcalo para mostrarlo' : 'Visible'}
                  checked={!g.hidden}
                  onChange={(e) => setConfig(editGroup(config, source.id, g.source_group_id, { hidden: e.target.checked ? 0 : 1 }))}
                />
                {renaming === k ? (
                  <Rename
                    value={groupLabel(g)}
                    onDone={(v) => {
                      setRenaming(null);
                      if (v === null) return;
                      const name = v.trim();
                      setConfig(editGroup(config, source.id, g.source_group_id, { custom_name: name && name !== g.name ? name : null }));
                    }}
                  />
                ) : (
                  <span className="label" onClick={() => setSel(g.id)} onDoubleClick={() => setRenaming(k)} title="Doble clic para cambiar el nombre">
                    {groupLabel(g)}
                    {g.custom && <span className="orig">({g.name})</span>}
                  </span>
                )}
                <span className="count">{g.count}</span>
                <button className="btn icon small" title="Cambiar nombre" onClick={() => setRenaming(k)}>✎</button>
                {mode === 'manual' && !gq && (
                  <>
                    <button className="btn icon small" title="Subir" disabled={i === 0} onClick={() => moveGroup(i, -1)}>↑</button>
                    <button className="btn icon small" title="Bajar" disabled={i === groups.length - 1} onClick={() => moveGroup(i, 1)}>↓</button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="col">
        {!sel ? (
          <div className="empty">
            <div>
              <h3>Elige un grupo</h3>
              <p>Aquí verás sus canales para ocultarlos, cambiarles el nombre, ordenarlos o marcarlos como favoritos.</p>
            </div>
          </div>
        ) : (
          <>
            <div className="col-head">
              <div className="row">
                <span className="title grow">
                  {sel === FAVS ? 'Favoritos de esta lista' : groupLabel(groups.find((g) => g.id === sel) ?? { ...({} as GroupRow), name: '', custom: null })} ({channels.length})
                </span>
                {sel !== FAVS && <span className="hint">Usa ↑ ↓ para ordenar a mano</span>}
              </div>
              <input className="search" placeholder="Buscar canal" value={cq} onChange={(e) => setCq(e.target.value)} />
            </div>
            <div className="list">
              {shownChannels.length === 0 && <div className="empty"><p>{sel === FAVS ? 'Marca canales con ★ para tenerlos aquí.' : 'Sin canales.'}</p></div>}
              {shownChannels.map((c) => {
                const u = config.channels[c.key];
                const i = channels.indexOf(c);
                const k = 'c:' + c.key;
                return (
                  <div key={c.key} className={`item${u?.hidden ? ' hidden' : ''}`}>
                    <span className="num">{c.number ?? ''}</span>
                    {c.logo ? <img src={c.logo} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')} /> : <span style={{ width: 34 }} />}
                    {renaming === k ? (
                      <Rename
                        value={u?.custom_name ?? c.name}
                        onDone={(v) => {
                          setRenaming(null);
                          if (v === null) return;
                          const name = v.trim();
                          setConfig(editChannel(config, c.key, { custom_name: name && name !== c.name ? name : null }));
                        }}
                      />
                    ) : (
                      <span className="label" onDoubleClick={() => setRenaming(k)} title="Doble clic para cambiar el nombre">
                        {u?.custom_name ?? c.name}
                        {u?.custom_name && <span className="orig">({c.name})</span>}
                      </span>
                    )}
                    <button className={`star${u?.favorite ? ' on' : ''}`} title="Favorito" onClick={() => setConfig(toggleFavorite(config, c.key))}>★</button>
                    <input
                      type="checkbox"
                      title={u?.hidden ? 'Oculto: márcalo para mostrarlo' : 'Visible'}
                      checked={!u?.hidden}
                      onChange={(e) => setConfig(editChannel(config, c.key, { hidden: e.target.checked ? 0 : 1 }))}
                    />
                    <button className="btn icon small" title="Cambiar nombre" onClick={() => setRenaming(k)}>✎</button>
                    {!cq && (
                      <>
                        <button className="btn icon small" title="Subir" disabled={i === 0} onClick={() => moveChannel(i, -1)}>↑</button>
                        <button className="btn icon small" title="Bajar" disabled={i === channels.length - 1} onClick={() => moveChannel(i, 1)}>↓</button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
