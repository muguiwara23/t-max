// Observa eventos existentes. No consulta el motor ni recibe URLs, nombres o posiciones.
export class PluginPlaybackMeter {
  private playing = false;
  private ignoreUntil = 0;
  private sample?: { at: number; seconds: number };
  private wait?: { at: number; seconds?: number };
  private lines = 0;
  private readonly report: (message: string) => void;

  constructor(report: (message: string) => void) {
    this.report = report;
  }

  progress(seconds: number, now = Date.now()) {
    this.sample = Number.isFinite(seconds) && seconds >= 0 ? { at: now, seconds } : undefined;
  }

  seek(now = Date.now()) {
    this.ignoreUntil = now + 3000;
    this.sample = undefined;
    this.wait = undefined;
  }

  state(state: string, now = Date.now()) {
    if (state === 'buffering') {
      if (this.playing && !this.wait && now >= this.ignoreUntil) {
        const seconds = this.sample && now - this.sample.at <= 2000 ? this.sample.seconds : undefined;
        this.wait = { at: now, seconds };
      }
      return;
    }
    if (state === 'playing') {
      this.finish(now, true);
      this.playing = true;
      return;
    }
    if (state === 'ended' || state === 'idle') this.finish(now, false);
    this.playing = false;
    this.wait = undefined;
    this.sample = undefined;
  }

  close(now = Date.now()) {
    this.state('idle', now);
  }

  private finish(now: number, resumed: boolean) {
    const wait = this.wait;
    this.wait = undefined;
    if (!wait || now - wait.at < 250 || this.lines >= 20) return;
    this.lines++;
    const duration = ((now - wait.at) / 1000).toFixed(2);
    const buffer = wait.seconds === undefined ? 'sin lectura reciente' : wait.seconds.toFixed(1) + ' s precargados';
    this.report('Espera ' + (resumed ? '' : 'interrumpida tras ') + duration + ' s · ' + buffer + ' al inicio');
  }
}
