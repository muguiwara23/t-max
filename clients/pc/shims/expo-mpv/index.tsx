// expo-mpv en la PC: el mismo mpv que usa el iPad, dentro de la ventana de Tauri (plugin libmpv, MPL-2.0,
// github.com/nini22P/tauri-plugin-libmpv). Hay UN mpv para toda la ventana, dibujado DETRÁS de la página:
//  - el video se acomoda en el rectángulo de la vista con video-margin-ratio-* (mpv);
//  - en la página se abre un "hueco" con clip-path en #tmax-main para que se vea (la ventana es transparente).
// Si varias vistas piden video, manda la última que se abrió; al cerrarse, regresa a la anterior.
// Motor alternativo: "Abrir en VLC" o "mpv aparte" (Ajustes → Computadora), para canales que fallen.
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { invoke } from '@tauri-apps/api/core';
import { command, getProperty, init, listenEvents, observeProperties, setProperty, setVideoMarginRatio } from 'tauri-plugin-libmpv-api';

export type PlaybackState = 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'ended';
export type ProgressEvent = { position: number; duration: number; bufferedDuration: number; bufferedPosition: number; bufferRate: number; bufferingPercent: number };
export type TrackInfo = {
  id: number; type: 'video' | 'audio' | 'sub' | string; title: string; lang: string; codec: string; selected: boolean; isDefault: boolean; isExternal: boolean;
  channelCount?: number; sampleRate?: number; width?: number; height?: number; fps?: number;
};
export type MediaInfo = {
  hwdec: string; hwdecCurrent: string; videoCodec: string; audioCodec: string; width: number; height: number; fps: number;
  videoBitrate: number; audioBitrate: number; pixelFormat: string; colorspace: string; isHdr: boolean; hdrFormat: string;
};
type Ev<T> = (e: { nativeEvent: T }) => void;

export interface ExpoMpvViewProps {
  source?: string;
  startPosition?: number;
  paused?: boolean;
  speed?: number;
  volume?: number;
  muted?: boolean;
  hwdec?: string;
  pictureInPictureEnabled?: boolean;
  style?: StyleProp<ViewStyle>;
  onPlaybackStateChange?: Ev<{ state: PlaybackState; isPlaying: boolean }>;
  onProgress?: Ev<ProgressEvent>;
  onLoad?: Ev<{ duration: number; width: number; height: number }>;
  onError?: Ev<{ error: string }>;
  onEnd?: Ev<{ reason: 'ended' | 'error' | 'stopped' | 'unknown' }>;
  onBuffer?: Ev<{ isBuffering: boolean }>;
  onSeek?: Ev<Record<string, never>>;
  onPictureInPictureChange?: Ev<{ isActive: boolean }>;
  pictureInPictureOverlay?: unknown;
  showNotificationControls?: boolean;
  metadata?: { title?: string; artist?: string; albumTitle?: string; artwork?: string };
  loop?: boolean;
}

export interface ExpoMpvViewRef {
  enterPictureInPicture: () => Promise<boolean>;
  play: () => Promise<void>;
  pause: () => Promise<void>;
  togglePlay: () => Promise<void>;
  stop: () => Promise<void>;
  prepareForExit: () => Promise<void>;
  seekTo: (position: number) => Promise<void>;
  seekBy: (offset: number) => Promise<void>;
  setSpeed: (speed: number) => Promise<void>;
  setVolume: (volume: number) => Promise<void>;
  setMuted: (muted: boolean) => Promise<void>;
  setSubtitleTrack: (trackId: number) => Promise<void>;
  setAudioTrack: (trackId: number) => Promise<void>;
  addSubtitle: (path: string, flag?: string, title?: string, lang?: string) => Promise<void>;
  removeSubtitle: (trackId: number) => Promise<void>;
  addAudio: (path: string) => Promise<void>;
  removeAudio: (trackId: number) => Promise<void>;
  reloadSubtitles: () => Promise<void>;
  setSubtitleDelay: (seconds: number) => Promise<void>;
  setPropertyString: (name: string, value: string) => Promise<void>;
  getPlaybackInfo: () => Promise<{ position: number; duration: number; isPlaying: boolean; speed: number; volume: number; muted: boolean }>;
  getTrackList: () => Promise<TrackInfo[]>;
  getCurrentTrackIds: () => Promise<{ vid: number; aid: number; sid: number }>;
  getMediaInfo: () => Promise<MediaInfo>;
}

// ---------------- mpv único ----------------

export type PcEngine = 'mpv' | 'vlc' | 'mpv-ext';
export function pcEngine(): PcEngine {
  try {
    const v = localStorage.getItem('tmax.pcEngine');
    return v === 'vlc' || v === 'mpv-ext' ? v : 'mpv';
  } catch {
    return 'mpv';
  }
}

/** Opciones extra de mpv escritas por la persona (Ajustes → Computadora), una por línea: nombre=valor. */
export function pcMpvExtra(): [string, string][] {
  let text = '';
  try {
    text = localStorage.getItem('tmax.pcMpvExtra') ?? '';
  } catch {
    /* vacío */
  }
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')).trim().replace(/^--/, ''), l.slice(l.indexOf('=') + 1).trim()] as [string, string]);
}

interface Owner {
  id: number;
  props: () => ExpoMpvViewProps;
  rect: () => DOMRect | null;
  source?: string;
}

const owners: Owner[] = [];
let ready: Promise<boolean> | null = null;
let mpvOk = false;
const st = { pause: false, cache: false, coreIdle: true, idle: true, loaded: false, time: 0, duration: 0, cacheDur: 0, lastState: 'idle' as PlaybackState };
let lastUa = '';
let mpvLogPath = '';
/** Activa el registro detallado de mpv (lo pide bootstrap.ts si la sesión anterior se cerró de golpe). */
export function setMpvLog(path: string): void {
  mpvLogPath = path;
}
let lastProgress = 0;

const current = () => owners[owners.length - 1];

function emitState() {
  const o = current();
  if (!o) return;
  let s: PlaybackState;
  if (!o.source || st.idle) s = o.source && !st.loaded ? 'loading' : 'idle';
  else if (!st.loaded) s = 'loading';
  else if (st.pause) s = 'paused';
  else if (st.cache || st.coreIdle) s = 'buffering';
  else s = 'playing';
  if (s === st.lastState) return;
  st.lastState = s;
  o.props().onPlaybackStateChange?.({ nativeEvent: { state: s, isPlaying: s === 'playing' } });
}

function ensureMpv(): Promise<boolean> {
  if (ready) return ready;
  ready = (async () => {
    try {
      step('mpv: arrancando');
      await init({
        initialOptions: {
          vo: 'gpu-next',
          // Sin tarjeta de video (o sin su controlador) dibuja con el procesador, en vez de no mostrar nada.
          'gpu-sw': 'yes',
          hwdec: localStorage.getItem('tmax.pcHwdec') || 'auto-safe',
          ...(localStorage.getItem('tmax.pcCacheSecs') ? { 'cache-secs': localStorage.getItem('tmax.pcCacheSecs')!, 'demuxer-readahead-secs': localStorage.getItem('tmax.pcCacheSecs')! } : {}),
          'keep-open': 'no',
          'force-window': 'yes',
          idle: 'yes',
          'input-default-bindings': 'no',
          'input-vo-keyboard': 'no',
          osc: 'no',
          cache: 'yes',
          // Registro detallado de mpv: solo en la sesión que sigue a un cierre inesperado.
          ...(mpvLogPath ? { 'log-file': mpvLogPath } : {}),
          'demuxer-max-bytes': '64MiB',
          ...Object.fromEntries(pcMpvExtra()),
        },
        observedProperties: [
          ['pause', 'flag'],
          ['paused-for-cache', 'flag'],
          ['core-idle', 'flag'],
          ['idle-active', 'flag'],
          ['time-pos', 'double', 'none'],
          ['duration', 'double', 'none'],
          ['demuxer-cache-duration', 'double', 'none'],
        ],
      });
      await observeProperties(
        [
          ['pause', 'flag'],
          ['paused-for-cache', 'flag'],
          ['core-idle', 'flag'],
          ['idle-active', 'flag'],
          ['time-pos', 'double', 'none'],
          ['duration', 'double', 'none'],
          ['demuxer-cache-duration', 'double', 'none'],
        ] as const,
        ({ name, data }) => {
          if (name === 'pause') st.pause = !!data;
          else if (name === 'paused-for-cache') st.cache = !!data;
          else if (name === 'core-idle') st.coreIdle = !!data;
          else if (name === 'idle-active') st.idle = !!data;
          else if (name === 'duration') st.duration = typeof data === 'number' ? data : 0;
          else if (name === 'demuxer-cache-duration') st.cacheDur = typeof data === 'number' ? data : 0;
          else if (name === 'time-pos') {
            st.time = typeof data === 'number' ? data : 0;
            const now = Date.now();
            if (now - lastProgress > 500) {
              lastProgress = now;
              current()?.props().onProgress?.({
                nativeEvent: { position: st.time, duration: st.duration, bufferedDuration: st.cacheDur, bufferedPosition: st.time + st.cacheDur, bufferRate: 0, bufferingPercent: 0 },
              });
            }
          }
          emitState();
        },
      );
      await listenEvents((e) => {
        const o = current();
        if (e.event === 'start-file') {
          st.loaded = false;
          emitState();
        } else if (e.event === 'file-loaded' || e.event === 'playback-restart') {
          st.loaded = true;
          step('video abierto');
          if (e.event === 'file-loaded') o?.props().onLoad?.({ nativeEvent: { duration: st.duration, width: 0, height: 0 } });
          emitState();
        } else if (e.event === 'end-file') {
          st.loaded = false;
          if (e.reason === 'error') o?.props().onError?.({ nativeEvent: { error: `loading failed (${e.error})` } });
          else if (e.reason === 'eof') o?.props().onEnd?.({ nativeEvent: { reason: 'ended' } });
          emitState();
        }
      });
      mpvOk = true;
      step('mpv: listo');
      return true;
    } catch (err) {
      console.error('mpv no disponible', err);
      mpvOk = false;
      return false;
    }
  })();
  return ready;
}

/**
 * Pistas del video. Se piden como TEXTO (JSON) y se leen aquí.
 *
 * NUNCA pedir una propiedad con formato 'node': libmpv-wrapper le da a mpv un espacio de 8 bytes para un dato de
 * 16, rompe la memoria y se cierra todo el programa sin aviso (pasaba al entrar a pantalla completa y al abrir una
 * película, 0.3.2). Revisado en github.com/nini22P/libmpv-wrapper, src/property.rs, get_property_node.
 */
async function trackList(): Promise<TrackInfo[]> {
  if (!mpvOk) return [];
  let list: Record<string, unknown>[] = [];
  try {
    const raw = await getProperty('track-list', 'string');
    const v = JSON.parse(String(raw ?? '[]')) as unknown;
    if (Array.isArray(v)) list = v as Record<string, unknown>[];
  } catch {
    return [];
  }
  return list.map((t) => ({
    id: Number(t.id),
    type: String(t.type),
    title: String(t.title ?? ''),
    lang: String(t.lang ?? ''),
    codec: String(t.codec ?? ''),
    selected: !!t.selected,
    isDefault: !!t.default,
    isExternal: !!t.external,
    channelCount: t['demux-channel-count'] as number | undefined,
    sampleRate: t['demux-samplerate'] as number | undefined,
    width: t['demux-w'] as number | undefined,
    height: t['demux-h'] as number | undefined,
    fps: t['demux-fps'] as number | undefined,
  }));
}

async function mediaInfo(): Promise<MediaInfo> {
  const gp = getProperty as (n: string, t: string) => Promise<unknown>;
  const s = async (n: string) => String((await gp(n, 'string').catch(() => '')) ?? '');
  const d = async (n: string) => Number((await gp(n, 'double').catch(() => 0)) ?? 0);
  const i = async (n: string) => Number((await gp(n, 'int64').catch(() => 0)) ?? 0);
  const gamma = await s('video-params/gamma');
  return {
    hwdec: await s('hwdec'),
    hwdecCurrent: await s('hwdec-current'),
    videoCodec: await s('video-format'),
    audioCodec: await s('audio-codec-name'),
    width: await i('width'),
    height: await i('height'),
    fps: await d('container-fps'),
    videoBitrate: await d('video-bitrate'),
    audioBitrate: await d('audio-bitrate'),
    pixelFormat: await s('video-params/pixelformat'),
    colorspace: await s('video-params/colormatrix'),
    isHdr: gamma === 'pq' || gamma === 'hlg',
    hdrFormat: gamma === 'pq' ? 'HDR10' : gamma === 'hlg' ? 'HLG' : '',
  };
}

/** Paso importante, escrito al disco en el momento (ver src-tauri/src/session.rs). Sin direcciones ni nombres. */
let lastStep = '';
function step(text: string) {
  if (text === lastStep) return;
  lastStep = text;
  void invoke('session_step', { text: `${new Date().toLocaleTimeString('es-MX', { hour12: false })} ${text}` }).catch(() => {});
}

/** Prueba automática (scripts/smoke.py): reproduce, cambia de tamaño y lee pistas. Lanza un error si algo falla. */
export async function selfTest(url: string, setFullscreen: (on: boolean) => Promise<void>): Promise<string> {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  if (!(await ensureMpv())) throw new Error('mpv no arrancó');
  // Las máquinas de prueba no tienen tarjeta gráfica.
  await setProperty('gpu-sw', 'yes').catch(() => {});
  await setVideoMarginRatio({ left: 0.6, right: 0.05, top: 0.1, bottom: 0.5 });
  await command('loadfile', [url, 'replace']);
  for (let i = 0; i < 100 && !(st.loaded && st.time > 0); i++) await wait(200);
  if (!st.loaded || st.time <= 0) throw new Error(`el video no avanzó (cargado: ${st.loaded}, tiempo: ${st.time})`);
  for (let i = 0; i < 3; i++) {
    await setVideoMarginRatio({ left: 0, right: 0, top: 0, bottom: 0 });
    await setFullscreen(true);
    for (let k = 0; k < 5; k++) if ((await trackList()).length === 0) throw new Error('sin pistas');
    await mediaInfo();
    await wait(1000);
    await setFullscreen(false);
    await setVideoMarginRatio({ left: 0.6, right: 0.05, top: 0.1, bottom: 0.5 });
    await wait(700);
  }
  const m = await mediaInfo();
  const at = st.time;
  await command('stop', []);
  return `video ${m.width}x${m.height} ${m.videoCodec}, ${at.toFixed(1)} s reproducidos`;
}

// ---------------- hueco en la página y lugar del video ----------------

let lastClip = '';
function place() {
  const o = current();
  const main = document.getElementById('tmax-main');
  const r = o?.source ? o.rect() : null;
  const W = window.innerWidth;
  const H = window.innerHeight;
  if (!r || r.width < 2 || r.height < 2 || pcEngine() !== 'mpv') {
    if (main && lastClip) {
      main.style.clipPath = '';
      lastClip = '';
    }
    if (mpvOk) void setVideoMarginRatio({ left: 0, right: 0.999, top: 0, bottom: 0.999 }).catch(() => {});
    return;
  }
  const x = Math.max(0, r.left);
  const y = Math.max(0, r.top);
  const w = Math.min(W - x, r.width);
  const h = Math.min(H - y, r.height);
  const clip = `path(evenodd, "M0 0 H${W} V${H} H0 Z M${x} ${y} h${w} v${h} h${-w} Z")`;
  if (clip !== lastClip) step(w >= W - 2 && h >= H - 2 ? 'video a pantalla completa' : `video en cuadro ${Math.round(w)}x${Math.round(h)}`);
  if (main && clip !== lastClip) {
    main.style.clipPath = clip;
    lastClip = clip;
  }
  if (mpvOk) void setVideoMarginRatio({ left: x / W, right: Math.max(0, (W - x - w) / W), top: y / H, bottom: Math.max(0, (H - y - h) / H) }).catch(() => {});
}
if (typeof window !== 'undefined') {
  window.addEventListener('resize', place);
  setInterval(place, 400);
}

async function load(o: Owner) {
  if (o !== current()) return;
  const p = o.props();
  place();
  if (!o.source) {
    if (mpvOk) await command('stop', []).catch(() => {});
    st.loaded = false;
    emitState();
    return;
  }
  const engine = pcEngine();
  if (engine !== 'mpv') {
    if (mpvOk) await command('stop', []).catch(() => {});
    try {
      await invoke('open_external', { player: engine === 'vlc' ? 'vlc' : 'mpv', url: o.source, userAgent: lastUa || null, title: null });
      st.loaded = true;
      st.idle = false;
      st.pause = false;
      st.cache = false;
      st.coreIdle = false;
      emitState();
    } catch (e) {
      p.onError?.({ nativeEvent: { error: String(e) } });
    }
    return;
  }
  if (!(await ensureMpv())) {
    p.onError?.({ nativeEvent: { error: 'No se encontró mpv en esta computadora. En Ajustes → Computadora puedes usar VLC.' } });
    return;
  }
  step('abriendo video');
  const opts: string[] = [];
  if (p.startPosition && p.startPosition > 0) opts.push(`start=${p.startPosition}`);
  st.loaded = false;
  st.lastState = 'idle';
  await command('loadfile', opts.length ? [o.source, 'replace', '-1', opts.join(',')] : [o.source, 'replace']).catch((e) => {
    p.onError?.({ nativeEvent: { error: String(e) } });
  });
  emitState();
}

let nextId = 1;

export const ExpoMpvView = forwardRef<ExpoMpvViewRef, ExpoMpvViewProps>(function ExpoMpvView(props, ref) {
  const el = useRef<View>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const owner = useRef<Owner | null>(null);
  if (!owner.current) {
    owner.current = {
      id: nextId++,
      props: () => propsRef.current,
      rect: () => {
        const n = el.current as unknown as HTMLElement | null;
        return n && typeof n.getBoundingClientRect === 'function' ? n.getBoundingClientRect() : null;
      },
    };
  }

  // Al montarse toma el video; al quitarse, lo regresa a la vista anterior.
  useEffect(() => {
    const o = owner.current!;
    return () => {
      const i = owners.indexOf(o);
      const wasTop = i === owners.length - 1;
      if (i >= 0) owners.splice(i, 1);
      if (wasTop) {
        const prev = current();
        if (prev) void load(prev);
        else {
          if (mpvOk) void command('stop', []).catch(() => {});
          place();
        }
      }
    };
  }, []);

  useEffect(() => {
    const o = owner.current!;
    o.source = props.source;
    if (props.source) {
      const i = owners.indexOf(o);
      if (i >= 0) owners.splice(i, 1);
      owners.push(o);
    }
    void load(o);
  }, [props.source]);

  useEffect(() => {
    if (owner.current === current() && mpvOk) void setProperty('pause', !!props.paused).catch(() => {});
  }, [props.paused]);
  useEffect(() => {
    if (owner.current === current() && mpvOk && props.muted !== undefined) void setProperty('mute', !!props.muted).catch(() => {});
  }, [props.muted]);
  useEffect(() => {
    if (owner.current === current() && mpvOk && props.speed) void setProperty('speed', props.speed).catch(() => {});
  }, [props.speed]);
  useEffect(() => {
    if (owner.current === current() && mpvOk && props.volume !== undefined) void setProperty('volume', props.volume).catch(() => {});
  }, [props.volume]);

  const mine = () => owner.current === current() && mpvOk;
  const set = async (name: string, value: string | number | boolean) => {
    if (mine()) await setProperty(name, value).catch(() => {});
  };
  const cmd = async (name: string, args: (string | number)[]) => {
    if (mine()) await command(name, args.map(String)).catch(() => {});
  };

  useImperativeHandle(ref, () => ({
    enterPictureInPicture: async () => false,
    play: () => set('pause', false),
    pause: () => set('pause', true),
    togglePlay: () => set('pause', !st.pause),
    stop: () => cmd('stop', []),
    prepareForExit: async () => {},
    seekTo: (p) => cmd('seek', [p, 'absolute']),
    seekBy: (s) => cmd('seek', [s, 'relative']),
    setSpeed: (v) => set('speed', v),
    setVolume: (v) => set('volume', v),
    setMuted: (m) => set('mute', m),
    setSubtitleTrack: (id) => set('sid', id),
    setAudioTrack: (id) => set('aid', id),
    addSubtitle: (path, flag = 'select', title = '', lang = '') => cmd('sub-add', [path, flag, title, lang]),
    removeSubtitle: (id) => cmd('sub-remove', [id]),
    addAudio: (path) => cmd('audio-add', [path, 'select']),
    removeAudio: (id) => cmd('audio-remove', [id]),
    reloadSubtitles: () => cmd('sub-reload', []),
    setSubtitleDelay: (s) => set('sub-delay', s),
    setPropertyString: async (name, value) => {
      if (name === 'user-agent') lastUa = value;
      // mpv en la PC tiene sus propias opciones de decodificación: no se cambian desde la app del iPad.
      if (name === 'hwdec' && localStorage.getItem('tmax.pcHwdec')) return;
      await ensureMpv();
      if (mpvOk) await setProperty(name, value).catch(() => {});
    },
    getPlaybackInfo: async () => ({ position: st.time, duration: st.duration, isPlaying: st.lastState === 'playing', speed: 1, volume: 100, muted: !!props.muted }),
    getTrackList: trackList,
    getCurrentTrackIds: async () => {
      const gp = getProperty as (n: string, t: string) => Promise<unknown>;
      const g = async (n: string) => Number((await gp(n, 'int64').catch(() => -1)) ?? -1);
      return mpvOk ? { vid: await g('vid'), aid: await g('aid'), sid: await g('sid') } : { vid: -1, aid: -1, sid: -1 };
    },
    getMediaInfo: mediaInfo,
  }));

  return <View ref={el} style={[{ backgroundColor: 'transparent' }, props.style]} pointerEvents="none" />;
});

export default { decodeWoff2: async () => {}, fontFamilies: async () => [] as string[] };
export async function decodeWoff2(): Promise<void> {}
export async function fontFamilies(): Promise<string[]> {
  return [];
}
