// Puente JS del módulo nativo de T-Max TV (opcional: sin él, la app sigue funcionando).
import type { ComponentType } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';

type Sub = { remove(): void };
export interface KeyEventNative { key: string; action: 'down' | 'up'; repeat: number }
interface TmaxTvNative {
  localIp(): string;
  startServer(port: number, pin: string, html: string): boolean;
  setPage(html: string): void;
  /** Página del control desde el celular (/control); solo en versiones nativas 1.1.0 o más nuevas. */
  setRemotePage?(html: string): void;
  /** Claves de los celulares vinculados como control (1.2.0 o más nuevo). */
  setRemoteTokens?(tokens: string[]): void;
  /** 1.3.0 o más nuevo: cuadros automáticos (AFR). */
  displayModes?(): string[];
  setFrameRate?(fps: number): boolean;
  /** 1.3.0 o más nuevo: grabaciones en la memoria de la TV o en USB. */
  recStorages?(): { path: string; removable: boolean; free: number; total: number }[];
  recStart?(id: string, url: string, headers: Record<string, string>, path: string): boolean;
  recStop?(id: string): void;
  recInfo?(id: string): { state: 'none' | 'recording' | 'done' | 'failed'; bytes?: number; error?: string | null; reconnects?: number };
  recForget?(id: string): void;
  deleteFile?(path: string): boolean;
  /** 1.4.0 o más nuevo: respaldo para el celular. */
  setBackup?(json: string): void;
  /** 1.5.0 o más nuevo: audio por software en los reproductores nuevos. */
  setAudioSoftware?(on: boolean): void;
  /** 1.10.0 o más nuevo: subtítulos con estilo propio (ver TmaxSubs.kt). */
  setSubStyle?(json: string): void;
  subsAttach?(): boolean;
  setSubDelay?(ms: number): void;
  subFonts?(): string[];
  /** 1.12.0 o más nuevo: "Continuar viendo" en la pantalla de inicio, abrir al encender y voz (ver TmaxHome.kt). */
  watchNextUpsert?(json: string): boolean;
  watchNextRemove?(id: string): boolean;
  watchNextClear?(): boolean;
  takeLaunchCont?(): string | null;
  setBootLaunch?(on: boolean): boolean;
  bootLaunchAllowed?(): boolean;
  openOverlaySettings?(): boolean;
  voiceSearch?(prompt: string): Promise<string | null>;
  deleteSubFont?(name: string): boolean;
  stopServer(): void;
  setCapture(mode: number): void;
  epgDownload(url: string, headers: Record<string, string>, timeoutMs: number): Promise<string>;
  epgOpen(path: string): number;
  epgRead(id: number, max: number): Promise<string | null>;
  epgClose(id: number): void;
  addListener(event: 'onKey', cb: (e: KeyEventNative) => void): Sub;
  addListener(event: 'onPhoneForm', cb: (e: Record<string, string>) => void): Sub;
  addListener(event: 'onCont', cb: (e: { key: string }) => void): Sub;
}

export const TmaxTv = requireOptionalNativeModule<TmaxTvNative>('TmaxTv');

/** Vista previa nativa de los subtítulos (mismo pintor que el reproductor). null si la app nativa es más vieja. */
export const SubPreviewView: ComponentType<{ styleJson: string; text?: string; style?: StyleProp<ViewStyle> }> | null = (() => {
  try {
    return TmaxTv?.setSubStyle ? requireNativeViewManager('TmaxTv') : null;
  } catch {
    return null;
  }
})();
