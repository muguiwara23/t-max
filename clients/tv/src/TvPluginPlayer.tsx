// Solo se monta desde la pestaña de plugins. El reproductor de canales y el de VOD no participan.
import { ExpoMpvView, type ExpoMpvViewRef } from 'expo-mpv';
import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { saveProgress, type VodPlayRequest } from '@shared/data/vod';
import { clock } from '@shared/data/vod-mapping';
import { T } from '@shared/ui/kit';
import { isPluginQueue, PlaybackChoices } from '@shared/plugins/playback-session';
import { pluginResolve, type PlaybackSource } from '@shared/plugins/runtime';

import { setCapture, useRemote } from './remote';

type Props = { req: VodPlayRequest; onClose: () => void };

export default function TvPluginPlayer({ req, onClose }: Props) {
  const [index, move] = useState(req.index);
  const [attempt, retry] = useState(0);
  const choices = useMemo(() => new PlaybackChoices<PlaybackSource>(), [index]);
  const resume = useMemo(() => ({ at: index === req.index ? req.startAt ?? undefined : undefined }), [index, req]);
  const valid = isPluginQueue(req);
  useEffect(() => { if (!valid) onClose(); }, [valid, onClose]);
  if (!valid) return null;
  return <Session key={index + '-' + attempt} req={req} index={index} choices={choices} resume={resume} onClose={onClose}
    retry={() => retry(n => n + 1)} next={() => index + 1 < req.queue.length ? move(index + 1) : onClose()} />;
}

function Session({ req, index, onClose, next, retry, choices, resume }: Props & { choices: PlaybackChoices<PlaybackSource>; resume: { at: number | undefined }; index: number; next: () => void; retry: () => void }) {
  useKeepAwake();
  const item = req.queue[index]!;
  const player = useRef<ExpoMpvViewRef>(null);
  const [stream, setStream] = useState<PlaybackSource>();
  const [failed, fail] = useState(false);
  const [state, setState] = useState('loading');
  const [pos, setPos] = useState(0);
  const [hint, notify] = useState('');
  const current = useRef({ pos: 0, dur: 0, last: 0, done: false, subs: false, alive: true });
  const save = async (ended = false) => {
    const s = current.current;
    if (!ended && s.pos < 5) return;
    s.last = Date.now();
    await saveProgress({ key: item.key, kind: item.kind, position: ended ? s.dur : s.pos,
      duration: s.dur || item.durationSec || 0, parentKey: item.parentKey, title: item.title,
      subtitle: item.subtitle, poster: item.poster, ended,
      extra: JSON.stringify({ plugin: item.plugin, season: item.season, episode: item.episode }) }).catch(() => {});
  };
  useEffect(() => {
    const s = current.current;
    s.alive = true;
    setCapture('all');
    const back = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    const m = player.current;
    void (async () => {
      const data = await choices.open(() => pluginResolve(item.plugin!.id, item.plugin!.item));
      if (!s.alive || !m || !data) return;
      const fields = Object.entries(data.headers);
      const ua = fields.find(([k]) => k.toLowerCase() === 'user-agent')?.[1];
      const rest = fields.filter(([k]) => k.toLowerCase() !== 'user-agent')
        .map(([k, v]) => k + ': ' + v.replace(/,/g, '\\,')).join(',');
      if (ua) await m.setPropertyString('user-agent', ua);
      if (s.alive && rest) await m.setPropertyString('http-header-fields', rest);
      if (s.alive) setStream(data);
    })().catch(() => { if (s.alive) fail(true); });
    return () => {
      choices.cancel();
      s.alive = false;
      back.remove();
      setCapture('none');
      if (!s.done) void save();
    };
  }, []);
  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => notify(''), 3500);
    return () => clearTimeout(t);
  }, [hint]);

  const cycle = async (type: 'audio' | 'sub') => {
    const m = player.current;
    if (!m) return;
    const list = (await m.getTrackList()).filter(t => t.type === type);
    if (!current.current.alive) return;
    if (!list.length) return notify('Sin pistas disponibles');
    const i = list.findIndex(t => t.selected) + 1;
    if (type === 'sub' && i === list.length) {
      await m.setPropertyString('sid', 'no');
      return notify('Subtítulos desactivados');
    }
    const track = list[i % list.length]!;
    if (type === 'sub') await m.setSubtitleTrack(track.id);
    else await m.setAudioTrack(track.id);
    notify(track.title || track.lang || 'Pista ' + track.id);
  };
  const change = (manual = false) => {
    if (!current.current.alive || !choices.advance(manual)) return false;
    if (current.current.pos > 0) resume.at = current.current.pos;
    retry();
    return true;
  };
  useRemote(({ action, key, repeat }) => {
    if (action !== 'down' || (repeat && key !== 'left' && key !== 'right')) return;
    if (failed) { if (key === 'select') retry(); return; }
    const m = player.current;
    if (!m || !stream) return;
    if (key === 'chDown' && change(true)) return;
    if (key === 'chUp' && index + 1 < req.queue.length) { next(); return; }
    if (key === 'up' || key === 'down') { void cycle(key === 'up' ? 'audio' : 'sub').catch(() => notify('Pista no disponible')); return; }
    if (key === 'left' || key === 'right') {
      const t = Math.max(0, current.current.pos + (key === 'left' ? -10 : 30));
      void m.seekTo(t).catch(() => {});
      notify(clock(t)); return;
    }
    if (key === 'menu' || key === 'info') notify(item.title);
    if (['select', 'playPause', 'play', 'pause'].includes(key)) {
      const play = key === 'play' || (key !== 'pause' && state === 'paused');
      void (play ? m.play() : m.pause()).catch(() => {});
    }
  });
  return <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }]}>
    <ExpoMpvView ref={player} style={StyleSheet.absoluteFill} source={stream?.url}
      startPosition={resume.at}
      onPlaybackStateChange={({ nativeEvent: e }) => {
        setState(e.state);
        if (e.state === 'paused') void save();
        if (e.state === 'playing' && !current.current.subs && stream) {
          current.current.subs = true;
          for (const t of stream.subtitles) void player.current?.addSubtitle(t.url, 'auto', t.label ?? '', t.lang ?? '').catch(() => {});
          for (const url of stream.audioUrls ?? []) void player.current?.addAudio(url, 'auto').catch(() => {});
          notify(item.title);
        }
      }}
      onProgress={({ nativeEvent: e }) => {
        const s = current.current;
        if (s.done || !s.alive) return;
        s.pos = e.position;
        if (e.duration > 0) s.dur = e.duration;
        setPos(e.position);
        if (Date.now() - s.last > 15000) void save();
      }}
      onError={() => { if (!change()) fail(true); }}
      onEnd={({ nativeEvent: e }) => {
        if (e.reason === 'error' && !change()) fail(true);
        const s = current.current;
        if (e.reason !== 'ended' || s.done || !s.alive) return;
        s.done = true;
        void save(true).then(() => { if (s.alive) next(); });
      }} />
    {(failed || state !== 'playing' || !!hint) && <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 24, backgroundColor: '#101217ED', gap: 8 }}>
      <T weight="bold">{hint || item.title} · {clock(pos)} / {clock(current.current.dur)}</T>
      <T>{failed ? 'No se pudo abrir el video. OK para reintentar · Atrás para salir' :
        'OK pausa · ← −10 s · → +30 s · ↑ audio · ↓ subtítulos · Menú información · Atrás salir' + (choices.hasNext ? ' · CH− cambiar servidor' : '')}</T>
    </View>}
  </View>;
}
