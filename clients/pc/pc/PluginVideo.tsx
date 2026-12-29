// Otra instancia de libmpv sobre el mismo destino nativo. El identificador de la
// sesión se usa únicamente para comandos y eventos, nunca para crear una ventana.
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useEffect } from 'react';
import { View } from 'react-native';
import { invoke } from '@tauri-apps/api/core';
import { command, destroy, getProperty, init, listenEvents, setProperty } from 'tauri-plugin-libmpv-api';
import type { ExpoMpvViewProps, ExpoMpvViewRef, TrackInfo, MediaInfo, PlaybackState } from 'expo-mpv';
import { logEvent } from '@shared/data/diag';
import { embeddedOptions } from '../src/pluginSurface';

async function trackList(label: string): Promise<TrackInfo[]> {

  let list: Record<string, unknown>[] = [];
  try {
    const raw = await getProperty('track-list', 'string', label);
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

async function mediaInfo(label: string): Promise<MediaInfo> {
  const gp = (name: string, format: 'string' | 'int64' | 'double') => getProperty(name, format, label);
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


let serial = 0;
let released = Promise.resolve();
function session(props: () => ExpoMpvViewProps) {
  const label = 'plugin-video-' + (++serial);
  let live = true, created = false, loaded = false, paused = false, buffering = false;
  let position = 0, duration = 0, buffer = 0, last = 0;
  let state: PlaybackState = 'idle';
  const parent = document.getElementById('tmax-main');
  const previous = parent?.style.visibility ?? '';
  let unsubscribe: (() => void) | undefined;
  const predecessor = released;
  let release!: () => void;
  released = new Promise<void>(resolve => { release = resolve; });

  function update(next: PlaybackState) {
    if (!live || state === next) return;
    state = next;
    props().onPlaybackStateChange?.({ nativeEvent: { state, isPlaying: state === 'playing' } });
  }
  function fail(code?: unknown) {
    if (!live) return;
    logEvent({ kind: 'info', source: 'Video de plugin', msg: 'mpv no pudo abrir el video integrado.' + (typeof code === 'number' ? ' Código ' + code : '') });
    props().onError?.({ nativeEvent: { error: 'Error de reproducción' } });
  }
  async function start() {
    await predecessor;
    if (!live) return;
    const options = embeddedOptions(await invoke<string>('plugin_surface'));
    if (!live) return;
    unsubscribe = await listenEvents(e => {
      if (!live) return;
      if (e.event === 'property-change') {
        if (e.name === 'pause') paused = !!e.data;
        if (e.name === 'paused-for-cache') buffering = !!e.data;
        if (e.name === 'duration') duration = Number(e.data) || 0;
        if (e.name === 'demuxer-cache-duration') buffer = Number(e.data) || 0;
        if (e.name === 'time-pos' && typeof e.data === 'number') {
          position = e.data;
          if (loaded && Date.now() - last >= 400) {
            last = Date.now();
            props().onProgress?.({ nativeEvent: { position, duration, bufferedDuration: buffer,
              bufferedPosition: position + buffer, bufferRate: 0, bufferingPercent: 100 } });
          }
        }
      } else if (e.event === 'file-loaded' || e.event === 'playback-restart') {
        if (!loaded) logEvent({ kind: 'info', source: 'Video de plugin', msg: 'mpv abrió el archivo en la ventana principal.' });
        loaded = true;
      } else if (e.event === 'end-file') {
        loaded = false;
        if (e.reason === 'error') fail(e.error);
        if (e.reason === 'eof') {
          update('ended');
          props().onEnd?.({ nativeEvent: { reason: 'ended' } });
        }
      }
      if (loaded) update(paused ? 'paused' : buffering ? 'buffering' : 'playing');
    }, label);
    if (!live) return;
    await init({ initialOptions: options, observedProperties: [
      ['pause', 'flag'], ['paused-for-cache', 'flag'], ['duration', 'double'],
      ['demuxer-cache-duration', 'double'], ['time-pos', 'double'],
    ] }, label);
    created = true;
  }
  let ready: Promise<void> | undefined;
  const ensure = () => ready ??= start().catch(() => { fail(); throw Error('No se pudo iniciar mpv'); });
  async function set(name: string, value: string | number | boolean) {
    if (!live) return;
    await ensure();
    if (live) await setProperty(name, value, label);
  }
  async function cmd(name: string, args: (number | string)[]) {
    if (created && live) await command(name, args.map(String), label);
  }
  const controls: ExpoMpvViewRef = {
    enterPictureInPicture: async () => false, prepareForExit: async () => {},
    play: () => set('pause', false), pause: () => set('pause', true), togglePlay: () => set('pause', !paused),
    stop: () => cmd('stop', []), seekTo: t => cmd('seek', [t, 'absolute']), seekBy: t => cmd('seek', [t, 'relative']),
    setSpeed: v => set('speed', v), setVolume: v => set('volume', v), setMuted: v => set('mute', v),
    setSubtitleTrack: id => set('sid', id), setAudioTrack: id => set('aid', id),
    addSubtitle: (path, flag = 'select', title = '', lang = '') => cmd('sub-add', [path, flag, title, lang]),
    removeSubtitle: id => cmd('sub-remove', [id]), addAudio: (path: string, flag = 'select') => cmd('audio-add', [path, flag]),
    removeAudio: id => cmd('audio-remove', [id]), reloadSubtitles: () => cmd('sub-reload', []),
    setSubtitleDelay: t => set('sub-delay', t), setPropertyString: set,
    getPlaybackInfo: async () => ({ position, duration, isPlaying: state === 'playing', speed: 1, volume: 100, muted: false }),
    getTrackList: () => trackList(label), getMediaInfo: () => mediaInfo(label),
    getCurrentTrackIds: async () => {
      const id = async (n: string) => Number(await getProperty(n, 'int64', label).catch(() => -1));
      return { vid: await id('vid'), aid: await id('aid'), sid: await id('sid') };
    },
  };
  return {
    controls,
    async load(url: string, from?: number) {
      // Al cambiar de capítulo React aún puede tener la URL del elemento anterior.
      if (!ready || !live) return;
      await ready;
      if (!live || props().source !== url) return;
      if (parent) parent.style.visibility = 'hidden';
      update('loading');
      const args = from && from > 0 ? [url, 'replace', '-1', 'start=' + from] : [url, 'replace'];
      await cmd('loadfile', args).catch(fail);
    },
    async close() {
      live = false;
      if (parent) parent.style.visibility = previous;
      try {
        await predecessor;
        await ready?.catch(() => {});
        unsubscribe?.();
        if (created) await destroy(label);
      } finally { release(); }
    },
  };
}

const PluginVideo = forwardRef<ExpoMpvViewRef, ExpoMpvViewProps>(function PluginVideo(props, ref) {
  const latest = useRef(props);
  latest.current = props;
  const active = useRef<ReturnType<typeof session> | null>(null);
  useLayoutEffect(() => {
    const owner = session(() => latest.current);
    active.current = owner;
    return () => { active.current = null; void owner.close().catch(() => {}); };
  }, []);
  useImperativeHandle(ref, () => active.current!.controls, []);
  useEffect(() => {
    if (props.source) void active.current?.load(props.source, props.startPosition).catch(() => {});
  }, [props.source, props.startPosition]);
  return <View style={props.style} />;
});
export default PluginVideo;
