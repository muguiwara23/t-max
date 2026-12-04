// Puente JS del módulo nativo de T-Max TV (opcional: sin él, la app sigue funcionando).
import { requireOptionalNativeModule } from 'expo-modules-core';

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
  stopServer(): void;
  setCapture(mode: number): void;
  epgDownload(url: string, headers: Record<string, string>, timeoutMs: number): Promise<string>;
  epgOpen(path: string): number;
  epgRead(id: number, max: number): Promise<string | null>;
  epgClose(id: number): void;
  addListener(event: 'onKey', cb: (e: KeyEventNative) => void): Sub;
  addListener(event: 'onPhoneForm', cb: (e: Record<string, string>) => void): Sub;
}

export const TmaxTv = requireOptionalNativeModule<TmaxTvNative>('TmaxTv');
