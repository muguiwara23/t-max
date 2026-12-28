// Una instancia por caja. No persiste decisiones ni comparte permisos entre plugins.
export type PermissionKind = 'consulta' | 'reproducción' | 'RSS' | 'audio' | 'metadatos' | 'comunicación';
export interface Decision {
  key: string;
  kind: PermissionKind;
  host: string;
  allowed: boolean;
}

export class DomainPermissions {
  private decisions = new Map<string, Decision>();
  private pending = new Map<string, Promise<boolean>>();
  private closed = false;

  list(): Decision[] { return [...this.decisions.values()]; }
  forget(key: string): void { this.decisions.delete(key); }
  close(): void {
    this.closed = true;
    this.decisions.clear();
    this.pending.clear();
  }

  async request(kind: PermissionKind, host: string, ask: () => Promise<boolean>): Promise<boolean> {
    if (this.closed) return false;
    const key = kind + ':' + host;
    const prior = this.decisions.get(key);
    if (prior) return prior.allowed;
    const waiting = this.pending.get(key);
    if (waiting) return waiting;
    if (this.pending.size + this.decisions.size >= 128) return false;
    const answer = Promise.resolve().then(ask).then((allowed) => {
      if (this.closed) return false;
      this.decisions.set(key, { key, host, kind, allowed });
      return allowed;
    }).catch(() => false).finally(() => this.pending.delete(key));
    this.pending.set(key, answer);
    return answer;
  }
}
