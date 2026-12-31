// "Configurar desde el celular": página que sirve el módulo nativo en la red local (con PIN)
// y lo que se hace con el formulario que llega. Nunca se muestran datos ya guardados.
import { getSetting, setSetting } from '@shared/data/db';
import { saveJellyfin } from '@shared/data/jellyfin';
import { IS_PRO } from '@shared/edition';
import { listSources, saveSource, type SourceType } from '@shared/data/sources';
import { installPlugin } from '@shared/data/plugins';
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
<div class="tabs"><a href="#" data-k="xtream" onclick="t('xtream');return false">Xtream</a><a href="#" data-k="m3u" onclick="t('m3u');return false">Lista M3U</a><a href="#" data-k="stalker" onclick="t('stalker');return false">Stalker</a><a href="#" data-k="jellyfin" onclick="t('jellyfin');return false">Jellyfin</a><a href="#" data-k="plugin" onclick="t('plugin');return false">Plugin</a></div>
<div data-t="xtream,m3u,stalker,jellyfin"><label>Nombre</label><input name="name" placeholder="Ej. Mi servidor"></div>
<div data-t="plugin"><label>Dirección del manifiesto del plugin</label><input name="plugin" inputmode="url" autocapitalize="off" placeholder="https://.../manifest.json"><br><small>Aparece en la pestaña Plugins de la TV. Instala solo plugins de quien confíes.</small></div>
<div data-t="xtream,stalker,jellyfin"><label>Servidor (o URL del portal)</label><input name="server" inputmode="url" autocapitalize="off" placeholder="http://servidor:puerto"></div>
<div data-t="xtream,jellyfin"><label>Usuario</label><input name="user" autocapitalize="off"><label>Contraseña</label><input name="pass" type="password"></div>
<div data-t="jellyfin"><label>Compartir lo visto con Jellyfin</label><select name="share"><option value="">No</option><option value="1">Sí</option></select><br><small>Lo que veas, dónde te quedaste y tus favoritos se mandan a tu servidor, y se traen los de tus otros aparatos. La contraseña se usa una vez y no se guarda.</small></div>
<div data-t="m3u"><label>URL de la lista M3U</label><input name="url" inputmode="url" autocapitalize="off" placeholder="https://.../lista.m3u"></div>
<div data-t="stalker"><label>MAC</label><input name="mac" autocapitalize="characters" placeholder="00:1A:79:XX:XX:XX"></div>
<div data-t="xtream,m3u"><label>Guía XMLTV (opcional)</label><input name="epg" inputmode="url" autocapitalize="off" placeholder="Vacío = la que indique la fuente"></div>
<label>PIN que se ve en la TV</label><input name="pin" inputmode="numeric" maxlength="4" required>
<button>Guardar en la TV</button></form></div>
<div class="card"><a href="/control" style="color:#D7F36A;font-weight:700">Usar el celular como control remoto →</a><br><br><small>Para cambiar o borrar una fuente usa Ajustes en la TV.</small></div>
</main></body></html>`;

// Control remoto desde el celular: cada botón manda una tecla a la TV (con el PIN, que el celular
// recuerda en su navegador). "Escribir" manda texto al buscador de la TV.
const REMOTE = `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no"><title>Control T-Max TV</title>
<style>
body{margin:0;background:#0A0B0D;color:#F4F5F7;font:16px -apple-system,Roboto,sans-serif;-webkit-user-select:none;user-select:none}
main{max-width:420px;margin:auto;padding:16px}h1{color:#D7F36A;margin:6px 0;font-size:22px}
.card{background:#14161A;border-radius:18px;padding:14px;margin:12px 0}
.g{display:grid;gap:10px}.g3{grid-template-columns:repeat(3,1fr)}
b,button{display:flex;align-items:center;justify-content:center;min-height:58px;border:0;border-radius:16px;background:#262A31;color:#F4F5F7;font-size:20px;font-weight:700;-webkit-tap-highlight-color:transparent}
b:active,button:active{background:#3A3F48}.ok{background:#D7F36A;color:#0A0B0D;border-radius:50%;min-height:84px}
.x{visibility:hidden}small{color:#8A9099}input{width:100%;box-sizing:border-box;padding:12px 14px;border-radius:12px;border:0;background:#262A31;color:#F4F5F7;font-size:17px}
#st{min-height:20px;color:#A4AAB4;margin:6px 0}a{color:#D7F36A}
</style></head><body><main>
<h1>Control T-Max TV</h1><div id="st"></div>
<div class="card" id="pinbox"><small>Vincula este celular una sola vez con el PIN que se ve en la TV (Ajustes → Configurar desde el celular)</small><br><br>
<input id="pin" inputmode="numeric" maxlength="4" placeholder="PIN"><button id="pair" style="width:100%;margin-top:10px;font-size:17px">Vincular</button></div>
<div class="card"><div class="g g3">
<b class="x"></b><b data-k="up">▲</b><b class="x"></b>
<b data-k="left">◀</b><b data-k="ok" class="ok">OK</b><b data-k="right">▶</b>
<b class="x"></b><b data-k="down">▼</b><b class="x"></b>
</div></div>
<div class="card"><div class="g g3">
<b data-k="back">Atrás</b><b data-k="ok" data-h="1" style="font-size:15px">Mantener OK</b><b data-k="playPause">⏯</b>
<b data-k="chUp">CH +</b><b data-k="info">Info</b><b data-k="chDown">CH −</b>
</div></div>
<div class="card"><div class="g g3">
<b data-k="1">1</b><b data-k="2">2</b><b data-k="3">3</b><b data-k="4">4</b><b data-k="5">5</b><b data-k="6">6</b>
<b data-k="7">7</b><b data-k="8">8</b><b data-k="9">9</b><b class="x"></b><b data-k="0">0</b><b class="x"></b>
</div></div>
<div class="card"><small>Buscar en la TV</small><br><br><input id="txt" placeholder="Canal, película o serie" autocapitalize="off">
<button id="send" style="width:100%;margin-top:10px;font-size:17px">Buscar en la TV</button></div>
<div class="card"><small>Respaldo de la TV: listas (con sus contraseñas), favoritos, perfiles, bloqueos y ajustes. Guárdalo en un lugar privado.</small><br><br>
<button id="bk" style="width:100%;font-size:17px">Descargar respaldo</button><br>
<small>Restaurar (reemplaza lo de la TV y la app se reinicia):</small><br><br>
<input id="rf" type="file" accept=".json,application/json" style="padding:8px"></div>
<div class="card"><small>Fuente para los subtítulos (archivo .ttf u .otf). Llega a la TV y queda elegida en Ajustes → Películas y series → Subtítulos.</small><br><br>
<input id="ff" type="file" accept=".ttf,.otf,font/ttf,font/otf" style="padding:8px"></div>
<small><a href="/">← Agregar fuentes</a></small>
<script>
var pin=document.getElementById('pin'),st=document.getElementById('st'),box=document.getElementById('pinbox'),tok='';
try{tok=localStorage.getItem('tmaxRemote')||''}catch(e){}
function say(m){st.textContent=m}
function show(){box.style.display=tok?'none':'block';say(tok?'Conectado a la TV ✓':'')}
show();
function send(path,body,cb){
 fetch(path,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:body})
 .then(function(r){return r.text()}).then(cb).catch(function(){say('Sin conexión con la TV (¿misma red Wi-Fi? ¿T-Max abierta?)')});
}
document.getElementById('pair').onclick=function(){
 if(!/^\\d{4}$/.test(pin.value)){say('Escribe los 4 números del PIN');return}
 send('/pair','pin='+pin.value,function(t){
  if(t.indexOf('ok:')===0){tok=t.slice(3);try{localStorage.setItem('tmaxRemote',tok)}catch(e){}show();return}
  say(t==='lock'?'Demasiados intentos; espera un minuto':'El PIN no coincide con el de la TV');
 });
};
function post(path,body){
 if(!tok){say('Primero vincula el celular con el PIN');return}
 send(path,'t='+tok+'&'+body,function(t){
  if(t==='ok'){say('Conectado a la TV ✓');return}
  if(t==='pair'){tok='';try{localStorage.removeItem('tmaxRemote')}catch(e){}show();say('La TV olvidó este celular; vincúlalo otra vez');return}
  say(t==='app'?'Abre T-Max en la TV (debe estar al frente)':'No se pudo');
 });
}
document.querySelectorAll('[data-k]').forEach(function(e){
 e.addEventListener('click',function(){if(navigator.vibrate)navigator.vibrate(15);post('/key','k='+e.dataset.k+(e.dataset.h?'&hold=1':''))});
});
document.getElementById('bk').onclick=function(){
 if(!tok){say('Primero vincula el celular con el PIN');return}
 say('Preparando respaldo…');
 send('/backup','t='+tok,function(t){
  if(t!=='ok'){say(t==='pair'?'Vuelve a vincular el celular':'No se pudo');return}
  var n=0;(function poll(){
   fetch('/backup.json?t='+tok).then(function(r){return r.text()}).then(function(x){
    if(x==='wait'){if(++n<30)return setTimeout(poll,1000);say('La TV no respondió');return}
    if(x==='pair'){say('Vuelve a vincular el celular');return}
    var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([x],{type:'application/json'}));
    var d=new Date();a.download='t-max-tv-respaldo-'+d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate()+'.json';
    document.body.appendChild(a);a.click();a.remove();say('Respaldo descargado ✓');
   }).catch(function(){say('Sin conexión con la TV')});
  })();
 });
};
document.getElementById('rf').onchange=function(e){
 var f=e.target.files&&e.target.files[0];if(!f)return;
 if(!tok){say('Primero vincula el celular con el PIN');return}
 if(!confirm('¿Restaurar este respaldo en la TV? Se reemplazan listas y ajustes.'))return;
 var r=new FileReader();r.onload=function(){
  say('Enviando…');
  fetch('/restore?t='+tok,{method:'POST',headers:{'Content-Type':'text/plain'},body:r.result})
  .then(function(x){return x.text()}).then(function(t){say(t==='ok'?'Respaldo enviado; la TV se reinicia ✓':t==='pair'?'Vuelve a vincular el celular':'No se pudo')})
  .catch(function(){say('Sin conexión con la TV')});
 };r.readAsText(f);
};
document.getElementById('ff').onchange=function(e){
 var f=e.target.files&&e.target.files[0];if(!f)return;
 if(!tok){say('Primero vincula el celular con el PIN');return}
 if(!/\\.(ttf|otf)$/i.test(f.name)){say('Elige un archivo .ttf u .otf');return}
 if(f.size>15000000){say('La fuente es demasiado grande (máximo 15 MB)');return}
 var r=new FileReader();r.onload=function(){
  say('Enviando fuente…');
  fetch('/font?t='+tok+'&name='+encodeURIComponent(f.name),{method:'POST',headers:{'Content-Type':'text/plain'},body:r.result})
  .then(function(x){return x.text()}).then(function(t){say(t==='ok'?'Fuente enviada a la TV ✓':t==='pair'?'Vuelve a vincular el celular':'Ese archivo no es una fuente válida')})
  .catch(function(){say('Sin conexión con la TV')});
 };r.readAsDataURL(f);
};
document.getElementById('send').onclick=function(){var v=document.getElementById('txt').value.trim();if(v)post('/text','text='+encodeURIComponent(v))};
</script></main></body></html>`;

// T-MaxPro: la página del celular solo lleva al control remoto (las listas ya vienen puestas).
const PRO_PAGE = `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>T-MaxPro</title>
<style>body{font-family:system-ui,sans-serif;background:#0b0d12;color:#eef;margin:0;padding:32px;text-align:center}
a{display:inline-block;margin-top:24px;padding:16px 28px;border-radius:14px;background:#4C8DFF;color:#fff;text-decoration:none;font-size:20px}</style>
</head><body><h1>T-MaxPro</h1><p>Usa tu celular como control remoto de la TV.</p><a href="/control">Abrir el control</a></body></html>`;

export function startPhoneServer(pin: string): { ok: boolean; ip: string } {
  if (!TmaxTv) return { ok: false, ip: '' };
  const ok = TmaxTv.startServer(PHONE_PORT, pin, IS_PRO ? PRO_PAGE : PAGE);
  try {
    TmaxTv.setRemotePage?.(REMOTE);
    void remoteTokens().then((t) => TmaxTv?.setRemoteTokens?.(t));
  } catch {
    // versión nativa anterior: sin control remoto
  }
  return { ok, ip: TmaxTv.localIp() };
}

// Celulares vinculados como control (se recuerdan aunque se cierre la app; máximo 6).
export async function remoteTokens(): Promise<string[]> {
  try {
    return JSON.parse((await getSetting('tvRemoteTokens')) ?? '[]') as string[];
  } catch {
    return [];
  }
}
export async function addRemoteToken(t: string): Promise<void> {
  const list = [...(await remoteTokens()).filter((x) => x !== t), t].slice(-6);
  await setSetting('tvRemoteTokens', JSON.stringify(list));
  TmaxTv?.setRemoteTokens?.(list);
}
export async function forgetRemotes(): Promise<void> {
  await setSetting('tvRemoteTokens', '[]');
  TmaxTv?.setRemoteTokens?.([]);
}

/** Valida y guarda lo que llegó del celular. Devuelve un texto para mostrar en la TV. */
export async function handlePhoneForm(f: Record<string, string>, progress: (m: string) => void): Promise<string> {
  if (f.type === 'plugin') {
    if (IS_PRO) return 'Desde el celular: esta app ya trae sus plugins.';
    const url = (f.plugin ?? '').trim();
    if (!/^https?:\/\//i.test(url)) return 'Desde el celular: la dirección del plugin debe empezar con http:// o https://';
    progress('Instalando el plugin…');
    try {
      const p = await installPlugin(url);
      return `Plugin agregado desde el celular: ${p.manifest.name} (pestaña Plugins)`;
    } catch (e) {
      return `Desde el celular: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  const type = (f.type ?? '') as SourceType;
  const name = (f.name ?? '').trim();
  const server = (f.server ?? '').trim();
  if (type === 'xtream' && (!server || !f.user || !f.pass)) return 'Desde el celular: faltan servidor, usuario o contraseña.';
  if (type === 'm3u' && !/^https?:\/\//i.test(f.url ?? '')) return 'Desde el celular: la URL de la lista debe empezar con http:// o https://';
  if (type === 'stalker' && (!server || !/^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test((f.mac ?? '').trim()))) return 'Desde el celular: falta la URL del portal o la MAC no tiene el formato correcto.';
  if (type !== 'xtream' && type !== 'm3u' && type !== 'stalker' && type !== 'jellyfin') return 'Desde el celular: tipo de fuente desconocido.';
  let id: string;
  if (type === 'jellyfin') {
    progress('Entrando a Jellyfin…');
    try {
      id = await saveJellyfin({ name, server, username: f.user ?? '', password: f.pass ?? '', share: f.share === '1' });
    } catch (e) {
      return `Desde el celular: ${e instanceof Error ? e.message : String(e)}`;
    }
  } else id = await saveSource({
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
