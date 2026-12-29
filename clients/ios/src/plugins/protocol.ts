// Validación en la app. El módulo invitado nunca elige el método que se ejecuta en otra caja.
type Dict = Record<string, unknown>;
const record = (o: unknown): o is Dict => !!o && typeof o === 'object' && !Array.isArray(o);
const own = (o: unknown, key: string): unknown =>
  record(o) && Object.prototype.hasOwnProperty.call(o, key) && !(key in Object.prototype) ? o[key] : undefined;
const name = (s: unknown): s is string => typeof s === 'string' && /^[a-zA-Z][a-zA-Z0-9]{0,31}$/.test(s) && !(s in Object.prototype);

export function repoOf(url: string): string | null {
  const match = /^https:\/\/raw\.githubusercontent\.com\/([\w.-]+\/[\w.-]+)\/(?:refs\/heads\/)?[\w.-]+\/[\w.-]+$/.exec(url);
  return match?.[1]?.toLowerCase() ?? null;
}

export function destination(consumes: unknown, alias: unknown, method: unknown) {
  if (!name(alias) || !name(method)) throw Error('not_declared');
  const spec = own(consumes, alias);
  if (!record(spec) || spec.author !== undefined || !name(spec.door) || !Array.isArray(spec.calls) || spec.calls.length > 16 ||
      !spec.calls.includes(method) || typeof spec.repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(spec.repo)) throw Error('not_declared');
  return { repo: spec.repo.toLowerCase(), door: spec.door, method };
}

export function contract(provides: unknown, door: string, method: string) {
  const spec = own(provides, door);
  const call = own(own(spec, 'calls'), method);
  if (!name(door) || !name(method) || !record(call) || !call.out) throw Error('provider_missing');
  return { input: call.in ?? {}, output: call.out, types: own(spec, 'types'), fn: 'proto_' + door + '_' + method };
}

export function checked(value: unknown, schema: unknown, types: unknown, input: boolean): unknown {
  const fail = (): never => { throw Error(input ? 'bad_input' : 'bad_output'); };
  const json = JSON.stringify(value);
  if (!json || json.length > 65536 || encodeURIComponent(json).replace(/%../g, '.').length > 65536) fail();
  let budget = 16000;
  function visit(v: unknown, type: unknown, depth: number): unknown {
    if (--budget < 0 || depth > 16) return fail();
    if (typeof type === 'string') {
      if (type.endsWith('?')) return v == null ? v : visit(v, type.slice(0, -1), depth + 1);
      if (type.endsWith('[]')) return Array.isArray(v) ? v.map(x => visit(x, type.slice(0, -2), depth + 1)) : fail();
      if (['string', 'number', 'boolean'].includes(type)) {
        if (typeof v !== type || (type === 'number' && !Number.isFinite(v))) return fail();
        return v;
      }
      if (/^[A-Z][A-Za-z0-9]{0,31}$/.test(type)) return visit(v, own(types, type), depth + 1);
      return fail();
    }
    if (!record(type) || !record(v)) return fail();
    if (input && Object.keys(v).some(k => own(type, k) === undefined)) return fail();
    const result: Dict = {};
    for (const [k, t] of Object.entries(type)) {
      if (k in Object.prototype) return fail();
      const field = visit(own(v, k), t, depth + 1);
      if (field !== undefined) result[k] = field;
    }
    return result;
  }
  return visit(value, schema, 0);
}

// Ventana deslizante independiente por plugin, servicio y puerta.
export class RequestBudget {
  private events = new Map<string, number[]>();
  take(key: string, max: number, ms: number, now = Date.now()): boolean {
    const recent = (this.events.get(key) ?? []).filter(t => t > now - ms);
    if (recent.length >= max) return false;
    recent.push(now);
    this.events.set(key, recent);
    return true;
  }
}

// Solo se buscan proveedores instalados. Ni las descripciones ni el autor
// indicado en texto libre sustituyen el origen real del manifiesto y del código.
export function authorDoor(consumes: unknown, alias: unknown, method?: unknown) {
  const spec = own(consumes, String(alias));
  if (!name(alias) || !record(spec) || spec.repo !== undefined ||
      typeof spec.author !== 'string' || !/^[\w-]{1,39}$/.test(spec.author) || !name(spec.door) ||
      !Array.isArray(spec.calls) || !spec.calls.length || spec.calls.length > 16 || !spec.calls.every(name) ||
      (method !== undefined && (!name(method) || !spec.calls.includes(method)))) throw Error('not_declared');
  return { author: spec.author.toLowerCase(), door: spec.door, calls: spec.calls as string[] };
}

export function declaredRepos(consumes: unknown): string[] {
  if (!record(consumes)) return [];
  return [...new Set(Object.values(consumes).flatMap(s => record(s) && typeof s.repo === 'string' &&
    /^[\w.-]+\/[\w.-]+$/.test(s.repo) ? [s.repo.toLowerCase()] : []))];
}

export function providerInfo(provides: unknown, door: string, methods: string[]) {
  return methods.every(method => {
    try { contract(provides, door, method); return true; } catch { return false; }
  });
}

export function failureCategory(code: unknown): string {
  switch (code) {
    case 'needs_browser': return 'requiere navegador';
    case 'dead': return 'enlace inactivo';
    case 'bad_request': return 'solicitud inválida';
    case 'not_found': return 'recurso no encontrado';
    case 'unavailable': return 'servicio no disponible';
    case 'timeout': return 'tiempo agotado';
    case 'missing_hash': return 'función crypto.hash no disponible';
    case 'missing_decrypt': return 'función crypto.decrypt no disponible';
    case 'missing_method': return 'función no disponible';
    case 'TypeError': return 'tipo de dato o función incompatible';
    case 'ReferenceError': return 'referencia no disponible';
    case 'SyntaxError': return 'formato inválido';
    default: return 'indicó error';
  }
}

// Nunca incluir valores, URL, mensajes ni nombres recibidos del plugin en el registro.
export function streamSummary(value: unknown, provider: boolean): string | null {
  if (!record(value)) return null;
  const list = provider ? value.streams : [value];
  if (!Array.isArray(list)) return null;
  const valid = list.filter(record);
  const urls = valid.filter(item => typeof item.url === 'string' && item.url.trim()).length;
  const withHeaders = valid.some(item => record(item.headers) ? Object.keys(item.headers).length : Array.isArray(item.headers) && item.headers.length);
  const count = (items: unknown) => Array.isArray(items) ? items.length : 0;
  const info = 'enlaces ' + urls + ' · cabeceras ' + (withHeaders ? 'sí' : 'no') + ' · subtítulos ' + count(value.subtitles);
  return provider ? 'Proveedor · ' + info + (value.error ? ' · ' + failureCategory(value.error) : '') :
    'Antes de validar · ' + info + ' · audios ' + count(value.audioTracks) + ' · alternativas ' + count(value.alternatives);
}

// Las consultas de prueba solo pueden pedir un prefijo, nunca múltiples rangos.
export function prefixEnd(headers: unknown, limit: number): number | null {
  if (!record(headers)) return null;
  const pairs = Object.entries(headers).filter(([k]) => k.toLowerCase() === 'range');
  const raw = pairs[0]?.[1];
  if (pairs.length !== 1 || typeof raw !== 'string' || !/^bytes=0-[0-9]{1,10}$/.test(raw)) return null;
  return Math.min(Number(raw.slice(8)), limit - 1);
}
