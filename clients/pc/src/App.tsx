// T-Max PC: configurar listas, grupos y canales en la computadora y exportar el archivo para la TV o los celulares.
import { useEffect, useRef, useState } from 'react';

import GroupsView from './GroupsView';
import SourceForm from './SourceForm';
import SourceSettings from './SourceSettings';
import { confirmDialog, openJsonFile, saveJsonFile, stamp } from './files';
import { pcHttp } from './http';
import { humanError, loadSource, type Loaded } from './loader';
import { emptyConfig, exportMobile, exportTv, importBackup, newSourceId, removeSource, type PcConfig, type PcSource } from './model';

export const PC_VERSION = '0.1.0';
const STORE = 'tmax-pc-config-v1';

const TYPE_LABEL = { xtream: 'Xtream', m3u: 'M3U', stalker: 'Stalker' } as const;

function loadStored(): PcConfig {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) return { ...emptyConfig(), ...(JSON.parse(raw) as PcConfig) };
  } catch {
    /* vacío */
  }
  return emptyConfig();
}

type Tab = 'groups' | 'conn' | 'settings';

export default function App() {
  const [config, setConfigState] = useState<PcConfig>(loadStored);
  const [selId, setSelId] = useState<string | null>(config.sources[0]?.id ?? null);
  const [draft, setDraft] = useState<PcSource | null>(null);
  const [tab, setTab] = useState<Tab>('groups');
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  const [loading, setLoading] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<{ msg: string; err?: boolean } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setConfig = (c: PcConfig) => setConfigState(c);
  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(config));
    } catch {
      /* sin espacio: sigue funcionando, solo no se recuerda */
    }
  }, [config]);

  const say = (msg: string, err = false) => {
    setToast({ msg, err });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), err ? 7000 : 3500);
  };

  const sources = [...config.sources].sort((a, b) => a.sort - b.sort);
  const source = draft ?? sources.find((s) => s.id === selId) ?? null;

  const load = async (s: PcSource) => {
    setLoading((l) => ({ ...l, [s.id]: 'Conectando…' }));
    setErrors((e) => ({ ...e, [s.id]: '' }));
    try {
      const r = await loadSource(s, pcHttp, (m) => setLoading((l) => ({ ...l, [s.id]: m })));
      setLoaded((x) => ({ ...x, [s.id]: r }));
      say(`${s.name}: ${r.groups.length} grupos y ${r.channels.length.toLocaleString('es-MX')} canales.`);
      return true;
    } catch (e) {
      const msg = humanError(e);
      setErrors((x) => ({ ...x, [s.id]: msg }));
      say(`${s.name}: ${msg}`, true);
      return false;
    } finally {
      setLoading((l) => {
        const n = { ...l };
        delete n[s.id];
        return n;
      });
    }
  };

  const saveSource = (s: PcSource) => {
    const exists = config.sources.some((x) => x.id === s.id);
    setConfig({ ...config, sources: exists ? config.sources.map((x) => (x.id === s.id ? s : x)) : [...config.sources, s] });
    setDraft(null);
    setSelId(s.id);
    say(exists ? 'Cambios guardados.' : 'Lista agregada.');
    return exists;
  };

  const newDraft = () => {
    setDraft({ id: newSourceId(), type: 'xtream', name: '', enabled: true, sort: Math.max(-1, ...config.sources.map((s) => s.sort)) + 1, config: {}, account: null, secrets: {} });
    setTab('conn');
  };

  const deleteSource = async (s: PcSource) => {
    if (!(await confirmDialog(`¿Borrar la lista "${s.name}" y todo lo que editaste de ella (grupos, canales, favoritos)?`))) return;
    setConfig(removeSource(config, s.id));
    setSelId(config.sources.find((x) => x.id !== s.id)?.id ?? null);
    setTab('groups');
    say('Lista borrada.');
  };

  const moveSource = (id: string, d: -1 | 1) => {
    const list = [...sources];
    const i = list.findIndex((s) => s.id === id);
    const j = i + d;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j]!, list[i]!];
    const order = new Map(list.map((s, n) => [s.id, n]));
    setConfig({ ...config, sources: config.sources.map((s) => ({ ...s, sort: order.get(s.id) ?? s.sort })) });
  };

  const doImport = async () => {
    try {
      const text = await openJsonFile();
      if (text === null) return;
      const { config: c, from } = importBackup(text);
      if (config.sources.length && !(await confirmDialog('Abrir este respaldo reemplaza lo que tienes ahora en la PC. ¿Seguir?'))) return;
      setConfig(c);
      setLoaded({});
      setDraft(null);
      setSelId(c.sources[0]?.id ?? null);
      setTab('groups');
      say(`Respaldo ${from === 'tv' ? 'de la TV' : 'de iPhone/iPad/Android'} abierto: ${c.sources.length} ${c.sources.length === 1 ? 'lista' : 'listas'}.`);
    } catch (e) {
      say(e instanceof Error ? e.message : String(e), true);
    }
  };

  const doExport = async (kind: 'tv' | 'mobile') => {
    if (!config.sources.length) return say('Primero agrega una lista.', true);
    try {
      const text = kind === 'tv' ? exportTv(config, PC_VERSION) : exportMobile(config, PC_VERSION);
      const name = kind === 'tv' ? `T-Max-TV-config-${stamp()}.json` : `T-Max-config-${stamp()}.json`;
      const where = await saveJsonFile(name, text);
      if (where) say(`Guardado: ${where}`);
    } catch (e) {
      say(`No se pudo guardar: ${e instanceof Error ? e.message : String(e)}`, true);
    }
  };

  const resetAll = async () => {
    if (!(await confirmDialog('¿Borrar todo lo de la PC (listas y cambios) y empezar de cero? Lo que ya exportaste no se toca.'))) return;
    setConfig(emptyConfig());
    setLoaded({});
    setDraft(null);
    setSelId(null);
  };

  return (
    <div className="app">
      <aside className="side">
        <div className="brand">
          <h1>T-Max <span>PC</span></h1>
          <p>Configura aquí y pasa el archivo a la TV o al celular · v{PC_VERSION}</p>
        </div>
        <div className="side-title">Listas</div>
        <div className="src-list">
          {sources.map((s, i) => (
            <div key={s.id} className="src-row">
              <button className={`src${!draft && selId === s.id ? ' on' : ''}`} onClick={() => { setDraft(null); setSelId(s.id); }}>
                <span className="name">{s.name}</span>
                {!s.enabled && <span className="off">apagada</span>}
                <span className="type">{TYPE_LABEL[s.type]}</span>
              </button>
              <button className="btn icon small" title="Subir" disabled={i === 0} onClick={() => moveSource(s.id, -1)}>↑</button>
              <button className="btn icon small" title="Bajar" disabled={i === sources.length - 1} onClick={() => moveSource(s.id, 1)}>↓</button>
            </div>
          ))}
          <button className={`src${draft ? ' on' : ''}`} onClick={newDraft}><span className="name" style={{ color: 'var(--accent)' }}>+ Agregar lista</span></button>
        </div>
        <div className="side-actions">
          <button className="btn primary" onClick={() => doExport('tv')}>Exportar para la TV…</button>
          <button className="btn primary" onClick={() => doExport('mobile')}>Exportar para iPhone, iPad y Android…</button>
          <button className="btn" onClick={doImport}>Abrir un respaldo…</button>
          <button className="btn small danger" onClick={resetAll}>Empezar de cero</button>
        </div>
      </aside>

      <main className="main">
        {!source ? (
          <div className="empty">
            <div style={{ maxWidth: 560 }}>
              <h3>Bienvenido a T-Max PC</h3>
              <p>Arma aquí tus listas con calma (teclado y mouse) y pásalas a tus aparatos con un archivo.</p>
              <ol className="steps" style={{ textAlign: 'left' }}>
                <li><b>Agrega tus listas</b> o abre un respaldo que ya tengas de la TV o del iPad.</li>
                <li>Carga los canales y oculta, renombra u ordena grupos y canales; marca favoritos.</li>
                <li><b>Exporta</b> el archivo para la TV o para iPhone/iPad/Android.</li>
                <li>En la TV: abre en esta PC la página de "Configurar desde el celular" de la TV y sube el archivo. En el iPad, iPhone o Android: Ajustes → Respaldo → Restaurar.</li>
              </ol>
              <div className="row" style={{ justifyContent: 'center', marginTop: 16 }}>
                <button className="btn primary" onClick={newDraft}>+ Agregar lista</button>
                <button className="btn" onClick={doImport}>Abrir un respaldo…</button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="head">
              <h2>{draft ? 'Nueva lista' : source.name}</h2>
              {!draft && <span className="pill">{TYPE_LABEL[source.type]}</span>}
            </div>
            {!draft && (
              <div className="tabs">
                <button className={`tab${tab === 'groups' ? ' on' : ''}`} onClick={() => setTab('groups')}>Grupos y canales</button>
                <button className={`tab${tab === 'conn' ? ' on' : ''}`} onClick={() => setTab('conn')}>Conexión</button>
                <button className={`tab${tab === 'settings' ? ' on' : ''}`} onClick={() => setTab('settings')}>Ajustes</button>
              </div>
            )}
            {(draft || tab === 'conn') && (
              <SourceForm
                key={source.id}
                source={source}
                isNew={!!draft}
                testing={!!loading[source.id]}
                onSave={(s) => {
                  saveSource(s);
                  setTab('groups');
                }}
                onTest={async (s) => {
                  if (await load(s)) {
                    saveSource(s);
                    setTab('groups');
                  }
                }}
                onDelete={() => void deleteSource(source)}
              />
            )}
            {!draft && tab === 'groups' && (
              <GroupsView
                key={source.id}
                config={config}
                setConfig={setConfig}
                source={source}
                loaded={loaded[source.id]}
                loading={loading[source.id] ?? null}
                error={errors[source.id] || null}
                onLoad={() => void load(source)}
              />
            )}
            {!draft && tab === 'settings' && <SourceSettings source={source} onSave={(s) => saveSource(s)} />}
          </>
        )}
      </main>
      {toast && <div className={`toast${toast.err ? ' err' : ''}`}>{toast.msg}</div>}
    </div>
  );
}
