// "Configurar desde el celular": página que sirve el módulo nativo en la red local (con PIN)
// y lo que se hace con el formulario que llega. Nunca se muestran datos ya guardados.
import { listSources, saveSource, type SourceType } from '@shared/data/sources';
import { refreshSource } from '@shared/data/sync';
import { invalidatePlaybackCache } from '@shared/data/playback';

import { TmaxTv } from '../modules/tmax-tv';

export const PHONE_PORT = 8888;

export function makePin(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

const PAGE = `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>T-Max TV</title>
<style>
body{margin:0;background:#0A0B0D;color:#F4F5F7;font:16px -apple-system,Roboto,sans-serif}
main{max-width:560px;margin:auto;padding:20px}h1{color:#D7F36A;margin:8px 0}
.card{background:#14161A;border-radius:18px;padding:18px;margin:14px 0}
label{display:block;color:#A4AAB4;margin:12px 0 6px}
input,select{width:100%;box-sizing:border-box;padding:12px 14px;border-radius:12px;border:0;background:#262A31;color:#F4F5F7;font-size:17px}
button{width:100%;margin-top:18px;padding:14px;border:0;border-radius:14px;background:#D7F36A;color:#0A0B0D;font-weight:700;font-size:17px}
.tabs{display:flex;gap:8px}.tabs a{flex:1;text-align:center;padding:10px;border-radius:12px;background:#262A31;color:#F4F5F7;text-decoration:none}
.tabs a.on{background:#D7F36A;color:#0A0B0D;font-weight:700}
.ok{background:#1E3A1E;padding:12px;border-radius:12px}.err{background:#4A1F1F;padding:12px;border-radius:12px}small{color:#8A9099}
</style><script>
function t(k){document.getElementById('type').value=k;for(const e of document.querySelectorAll('[data-t]'))e.style.display=e.dataset.t.includes(k)?'block':'none';
for(const a of document.querySelectorAll('.tabs a'))a.className=a.dataset.k==k?'on':''}window.onload=function(){t('xtream')}
</script></head><body><main>
<h1>T-Max TV</h1><small>Agrega fuentes a tu TV desde el celular. Los datos viajan solo por tu red local, directo a la TV.</small>
{{MSG}}
<div class="card"><form method="post" action="/add" autocomplete="off"><input type="hidden" id="type" name="type" value="xtream">
<div class="tabs"><a href="#" data-k="xtream" onclick="t('xtream');return false">Xtream</a><a href="#" data-k="m3u" onclick="t('m3u');return false">Lista M3U</a><a href="#" data-k="stalker" onclick="t('stalker');return false">Stalker</a></div>
<label>Nombre</label><input name="name" placeholder="Ej. Mi servidor">
<div data-t="xtream,stalker"><label>Servidor (o URL del portal)</label><input name="server" inputmode="url" autocapitalize="off" placeholder="http://servidor:puerto"></div>
<div data-t="xtream"><label>Usuario</label><input name="user" autocapitalize="off"><label>Contraseña</label><input name="pass" type="password"></div>
<div data-t="m3u"><label>URL de la lista M3U</label><input name="url" inputmode="url" autocapitalize="off" placeholder="https://.../lista.m3u"></div>
<div data-t="stalker"><label>MAC</label><input name="mac" autocapitalize="characters" placeholder="00:1A:79:XX:XX:XX"></div>
<div data-t="xtream,m3u"><label>Guía XMLTV (opcional)</label><input name="epg" inputmode="url" autocapitalize="off" placeholder="Vacío = la que indique la fuente"></div>
<label>PIN que se ve en la TV</label><input name="pin" inputmode="numeric" maxlength="4" required>
<button>Guardar en la TV</button></form></div>
<div class="card"><small>Para cambiar o borrar una fuente usa Ajustes en la TV.</small></div>
</main></body></html>`;

export function startPhoneServer(pin: string): { ok: boolean; ip: string } {
  if (!TmaxTv) return { ok: false, ip: '' };
  const ok = TmaxTv.startServer(PHONE_PORT, pin, PAGE);
  return { ok, ip: TmaxTv.localIp() };
}

/** Valida y guarda lo que llegó del celular. Devuelve un texto para mostrar en la TV. */
export async function handlePhoneForm(f: Record<string, string>, progress: (m: string) => void): Promise<string> {
  const type = (f.type ?? '') as SourceType;
  const name = (f.name ?? '').trim();
  const server = (f.server ?? '').trim();
  if (type === 'xtream' && (!server || !f.user || !f.pass)) return 'Desde el celular: faltan servidor, usuario o contraseña.';
  if (type === 'm3u' && !/^https?:\/\//i.test(f.url ?? '')) return 'Desde el celular: la URL de la lista debe empezar con http:// o https://';
  if (type === 'stalker' && (!server || !/^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test((f.mac ?? '').trim()))) return 'Desde el celular: falta la URL del portal o la MAC no tiene el formato correcto.';
  if (type !== 'xtream' && type !== 'm3u' && type !== 'stalker') return 'Desde el celular: tipo de fuente desconocido.';
  const id = await saveSource({
    type,
    name: name || (type === 'xtream' ? 'Xtream' : type === 'm3u' ? 'Lista M3U' : 'Portal Stalker'),
    config: { server: server || undefined, username: (f.user ?? '').trim() || undefined, epgUrl: (f.epg ?? '').trim() || undefined },
    secrets: { password: f.pass || undefined, m3uUrl: (f.url ?? '').trim() || undefined, mac: (f.mac ?? '').trim().toUpperCase() || undefined },
  });
  invalidatePlaybackCache();
  const src = (await listSources()).find((s) => s.id === id);
  if (src) await refreshSource(src, progress).catch(() => {});
  return `Fuente agregada desde el celular: ${src?.name ?? name}`;
}
