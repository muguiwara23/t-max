// Una instancia por caja. No persiste decisiones ni comparte permisos entre plugins.
export type PermissionKind = 'consulta' | 'envío de formulario' | 'reproducción' | 'RSS' | 'audio' | 'metadatos' | 'comunicación' | 'cabeceras de consulta' | 'cabeceras de video' | 'pistas adicionales';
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
  // Solo decisiones terminadas. No trasladar diálogos pendientes ni permisos de escritura.
  suspend(): DomainPermissions {
    const next = new DomainPermissions();
    for (const [key, decision] of this.decisions) {
      if (decision.kind !== 'envío de formulario' && decision.kind !== 'comunicación' &&
          decision.kind !== 'cabeceras de consulta') next.decisions.set(key, decision);
    }
    this.close();
    return next;
  }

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

// Una consulta de lectura nunca autoriza a enviar datos. Solo formularios pequeños
// codificados en ASCII, sin archivos ni cookies. Las cabeceras públicas se autorizan aparte.
export function formProblem(declared: boolean, desktop: boolean, body: unknown, headers: unknown): string | null {
  if (!declared) return 'POST bloqueado. El dominio no figura en el manifiesto.';
  if (!desktop) return 'POST con permiso temporal disponible solo en PC.';
  const type = Object.entries(headers && typeof headers === 'object' ? headers : {})
    .find(([key]) => key.toLowerCase() === 'content-type')?.[1];
  if (typeof type !== 'string' || !/^application\/x-www-form-urlencoded(?:;\s*charset=utf-8)?$/i.test(type)) {
    return 'POST bloqueado. Solo se admiten formularios.';
  }
  if (typeof body !== 'string' || body.length > 65536 || !/^[\x20-\x7e]*$/.test(body) || /%(?![a-f0-9]{2})/i.test(body)) {
    return 'POST bloqueado. Formulario inválido o mayor de 64 KiB.';
  }
  return null;
}
