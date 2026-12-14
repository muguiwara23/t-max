// Un solo reproductor para la ventanita y la pantalla completa.
// Antes eran dos reproductores: al agrandar se cerraba uno y se abría otro (el video volvía a cargar y,
// con Stalker, se le pedía al portal un enlace nuevo en menos de un segundo; muchos portales lo rechazan).
// Ahora hay UN <Video> en la raíz de la app (VideoStageHost) que solo cambia de lugar y de tamaño:
// - <VideoSlot>: hueco en la pantalla de TV en vivo; el video se dibuja encima, en el mismo lugar.
// - <FullVideo>: la pantalla completa lo toma; al salir regresa a la ventanita sin cortar.
import { forwardRef, useEffect, useImperativeHandle, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import type { PlaybackState, ProgressEvent } from 'expo-mpv';

import { logEvent } from '../data/diag';
import type { ChannelItem } from '../data/queries';
import Video, { type VideoHandle } from './Video';

type Rect = { x: number; y: number; w: number; h: number };
interface Slot { channel: ChannelItem | null; lastKey: string | null; prev: ChannelItem | null; nullSince: number; rect: Rect | null; overlay: ReactNode; radius: number }
interface FullProps {
  channel: ChannelItem;
  onState?: (s: PlaybackState) => void;
  onStarted?: (ms: number, format: string) => void;
  onProgress?: (e: ProgressEvent) => void;
  onBeforeReconnect?: () => Promise<void>;
}

// ---- Estado compartido (hay un solo escenario en toda la app) ----
const slots = new Map<number, Slot>();
const order: number[] = [];
let full: FullProps | null = null;
/** Canal que se veía en pantalla completa al salir: se sigue viendo hasta que la ventanita pida otro. */
let handoff: { channel: ChannelItem; slotKey: string | null; until: number } | null = null;
let last: { key: string; state: PlaybackState } | null = null;
let started: { key: string; ms: number; format: string } | null = null;
const player: { current: VideoHandle | null } = { current: null };
let version = 0;
const listeners = new Set<() => void>();
const bump = () => {
  version++;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const activeSlot = (): Slot | undefined => (order.length ? slots.get(order[order.length - 1]!) : undefined);
const sameRect = (a: Rect | null, b: Rect | null) => !!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

function currentChannel(): ChannelItem | null {
  if (full) return full.channel;
  const s = activeSlot();
  if (s && !s.channel && s.prev && Date.now() - s.nullSince < GRACE_MS) return s.prev;
  if (!s?.channel) return null;
  if (handoff) {
    // La ventanita ya eligió otro canal (o el mismo), o pasó el tiempo de espera: manda ella.
    if (s.channel.key !== handoff.slotKey || s.channel.key === handoff.channel.key || Date.now() > handoff.until) handoff = null;
    else return handoff.channel;
  }
  return s.channel;
}

let nextId = 1;
const GRACE_MS = 250;

/** El único reproductor. Va en la raíz de la app, encima del contenido y debajo de las pantallas completas. */
export function VideoStageHost() {
  useSyncExternalStore(subscribe, () => version);
  const channel = currentChannel();
  const slot = activeSlot();
  const r = slot?.rect;
  // Siempre las MISMAS propiedades (solo cambian los números): si el contenedor cambiara de "forma", React Native
  // podría aplanarlo o desaplanarlo y mover la vista de mpv a otro padre al agrandar (y el video recargaría).
  const box: ViewStyle = full
    ? { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', borderRadius: 0, overflow: 'hidden', opacity: 1 }
    : channel && r && r.w > 0 && r.h > 0
      ? { position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, borderRadius: slot!.radius, overflow: 'hidden', opacity: 1 }
      : { position: 'absolute', left: 0, top: 0, width: 1, height: 1, borderRadius: 0, overflow: 'hidden', opacity: 0 };
  return (
    <>
      <View style={box} pointerEvents="none" collapsable={false}>
        <Video
          ref={(h) => { player.current = h; }}
          channel={channel}
          style={StyleSheet.absoluteFill}
          onState={(s) => {
            if (channel) last = { key: channel.key, state: s };
            full?.onState?.(s);
          }}
          onStarted={(ms, format) => {
            if (channel) started = { key: channel.key, ms, format };
            full?.onStarted?.(ms, format);
          }}
          onProgress={(e) => full?.onProgress?.(e)}
          onBeforeReconnect={() => full?.onBeforeReconnect?.() ?? Promise.resolve()}
        />
      </View>
      {!full && channel && r && r.w > 0 && slot?.overlay ? (
        <View style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h }} pointerEvents="box-none">
          {slot.overlay}
        </View>
      ) : null}
    </>
  );
}

/** Hueco donde se ve el video chico. Los hijos (letreros, botón de agrandar) se dibujan encima del video. */
export function VideoSlot({ channel, style, children }: { channel: ChannelItem | null; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const id = useRef(nextId++).current;
  const view = useRef<View>(null);
  const radius = Number(StyleSheet.flatten(style)?.borderRadius ?? 0);

  const measure = () => {
    view.current?.measureInWindow((x, y, w, h) => {
      const s = slots.get(id);
      if (!s) return;
      const rect = { x, y, w, h };
      if (sameRect(s.rect, rect)) return;
      s.rect = rect;
      bump();
    });
  };

  useEffect(() => {
    slots.set(id, { channel: null, lastKey: null, prev: null, nullSince: 0, rect: null, overlay: null, radius });
    order.push(id);
    return () => {
      slots.delete(id);
      const i = order.indexOf(id);
      if (i >= 0) order.splice(i, 1);
      bump();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // En cada dibujo de la pantalla: canal, letreros y posición al día.
  useEffect(() => {
    const s = slots.get(id);
    if (!s) return;
    if (!channel && s.channel) {
      // Se apagó (p. ej. porque se abre la pantalla completa): un instante de gracia para que la pantalla
      // completa tome el video sin cortarlo. Si nadie lo toma, se detiene al terminar la gracia.
      s.prev = s.channel;
      s.nullSince = Date.now();
      setTimeout(bump, GRACE_MS + 20);
    }
    s.channel = channel;
    if (channel) s.lastKey = channel.key;
    s.overlay = children ?? null;
    s.radius = radius;
    bump();
    measure();
  });

  // Por si algo de arriba se movió sin que este hueco se enterara (un aviso que aparece o se cierra).
  useEffect(() => {
    if (!channel) return;
    const t = setInterval(measure, 700);
    return () => clearInterval(t);
  }, [channel?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  return <View ref={view} style={style} onLayout={measure} collapsable={false} />;
}

/** La pantalla completa toma el reproductor. Mismo manejo que <Video> (pistas, grabar, pausa…). */
export const FullVideo = forwardRef<VideoHandle, FullProps>(function FullVideo(props, ref) {
  useImperativeHandle(ref, () => ({
    play: () => player.current?.play(),
    pause: () => player.current?.pause(),
    tracks: () => player.current?.tracks() ?? Promise.resolve([]),
    setAudio: (id) => player.current?.setAudio(id),
    setSubtitle: (id) => player.current?.setSubtitle(id),
    setProp: (n, v) => player.current?.setProp(n, v) ?? Promise.resolve(),
    media: () => player.current?.media() ?? Promise.resolve(null),
    pip: () => player.current?.pip(),
  }), []);

  // Avisos siempre a la versión más nueva de las funciones de la pantalla.
  const mine = useRef(props);
  mine.current = props;
  useEffect(() => {
    if (full) full = props;
  });

  useEffect(() => {
    full = props;
    handoff = null;
    bump();
    logEvent({ kind: 'info', channel: props.channel.name, msg: last?.key === props.channel.key ? 'Pantalla completa con el mismo video (sin recargar)' : 'Pantalla completa: canal nuevo' });
    // Si el video ya estaba corriendo (venía de la ventanita), la pantalla completa se entera de cómo va.
    const key = props.channel.key;
    const t = setTimeout(() => {
      const p = mine.current;
      if (last?.key === key && p.channel.key === key) p.onState?.(last.state);
      if (started?.key === key && p.channel.key === key) p.onStarted?.(started.ms, started.format);
    }, 0);
    return () => clearTimeout(t);
  }, [props.channel.key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => {
    if (full) {
      const s = activeSlot();
      // Mientras estaba la pantalla completa la ventanita estaba apagada: se compara con su último canal.
      handoff = { channel: full.channel, slotKey: s?.lastKey ?? null, until: Date.now() + 3000 };
    }
    full = null;
    bump();
  }, []);

  return null;
});

