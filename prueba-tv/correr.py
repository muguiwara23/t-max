"""Recorre T-Max TV en un Android TV simulado, con un servidor inventado. Uso: correr.py <apk> <video> <salida> [medir]
`medir` = solo la parte que sirve para comparar con la versión anterior."""
import functools, http.server, os, pathlib, re, struct, subprocess, sys, threading, time, urllib.parse, urllib.request, zlib
import xml.etree.ElementTree as ET
apk, video, out = sys.argv[1], pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3]); medir = 'medir' in sys.argv[4:]; ajustes = 'ajustes' in sys.argv[4:]
out.mkdir(parents=True, exist_ok=True)
PKG, N = 'com.muguiwara23.tmax.tv', 1500
UP, DOWN, LEFT, RIGHT, OK, BACK, MENU = 19, 20, 21, 22, 23, 4, 82

def png(i):
    w, h = 400, 260
    c = bytes([60 + i * 37 % 190, 60 + i * 71 % 190, 60 + i * 113 % 190])
    raw = b''.join(b'\0' + c * w for _ in range(h))
    k = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + k(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + k(b'IDAT', zlib.compress(raw)) + k(b'IEND', b'')

class S(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        base = 'http://10.0.2.2:%d' % srv.server_address[1]
        p = urllib.parse.urlsplit(self.path).path
        if p == '/lista.m3u':
            def ch(i, n, g, logo=True): return f'#EXTINF:-1 tvg-id="c{i}"{f" tvg-logo={chr(34)}{base}/logo/{i}.png{chr(34)}" if logo else ""} group-title="{g}",{n}\n{base}/v/c.m3u8?{i}\n'
            t = '#EXTM3U\n' + ''.join(ch(i, f'Canal {i:04}', 'Cine', i % 7 != 3) for i in range(1, N + 1))
            t += ''.join(ch(5000 + i, f'Juego {i:02}', 'Deportes | MX') for i in range(1, 41)) + ch(6000, 'Solito', 'Uno')
            t += ch(6001, 'Repetido', 'Pareja') + ch(6002, 'Repetido', 'Pareja') + ch(6003, 'Otro', 'Pareja')
            b, tipo = t.encode(), 'audio/x-mpegurl'
        elif p == '/guia.xml':
            t0 = int(time.time()) // 1800 * 1800 - 3600
            f = lambda t: time.strftime('%Y%m%d%H%M%S +0000', time.gmtime(t))
            x = ['<tv>'] + [f'<channel id="c{i}"><display-name>c</display-name></channel>' for i in range(1, 301)]
            for i in range(1, 301):
                if i % 5 == 0: continue
                d, t, k = 1800 + (i % 4) * 900, t0 - (i % 3) * 600, 0
                while t < t0 + 8 * 3600: x.append(f'<programme channel="c{i}" start="{f(t)}" stop="{f(t + d)}"><title>Programa {k} del {i}</title></programme>'); t += d; k += 1
            b, tipo = (''.join(x) + '</tv>').encode(), 'text/xml'
        elif p.startswith('/logo/'): b, tipo = png(int(re.search(r'\d+', p)[0])), 'image/png'
        elif p.startswith('/v/') and (video / p[3:]).is_file(): b, tipo = (video / p[3:]).read_bytes(), 'application/vnd.apple.mpegurl' if p.endswith('m3u8') else 'video/mp2t'
        else: self.send_error(404); return
        self.send_response(200); self.send_header('Content-Type', tipo); self.send_header('Content-Length', str(len(b))); self.end_headers()
        try: self.wfile.write(b)
        except (BrokenPipeError, ConnectionResetError): pass
srv = http.server.ThreadingHTTPServer(('0.0.0.0', 0), S); threading.Thread(target=srv.serve_forever, daemon=True).start()

def adb(*a, t=60):
    try: return subprocess.run(['adb', *a], capture_output=True, timeout=t).stdout
    except subprocess.TimeoutExpired: return b''
sh = lambda c, t=60: adb('shell', c, t=t).decode(errors='replace')
key = lambda *k: sh('input keyevent ' + ' '.join(map(str, k)))
largo = lambda k: sh(f'input keyevent --longpress {k}')
def foto(n): (out / f'{n}.png').write_bytes(adb('exec-out', 'screencap', '-p'))
def ver():
    """Lo que hay en pantalla: textos, y la fila elegida en una lista nativa."""
    for _ in range(4):
        sh('uiautomator dump /data/local/tmp/v.xml'); r = sh('cat /data/local/tmp/v.xml')
        if '<hierarchy' in r:
            try: nodos = list(ET.fromstring(r[r.index('<hierarchy'):]).iter('node'))
            except ET.ParseError: continue
            f = [n for n in nodos if n.get('focused') == 'true']
            return [n.get('text') for n in nodos if n.get('text')], (f[-1].get('content-desc') or f[-1].get('class')) if f else None
        time.sleep(.5)
    return [], None
def elegida(): return ver()[1]
def espera(que, cond, s=20):
    fin = time.time() + s
    while True:
        t, e = ver()
        try: r = cond(t, e)
        except Exception as x: r = None
        if r or time.time() > fin: return r, t, e
        time.sleep(.3)
fallas, n = [], 0
def anota(*a):
    x = ' '.join(str(v) for v in a); print(x, flush=True)
    with open(out / 'resultado.txt', 'a') as f: f.write(x + '\n')
def paso(que, cond, s=12):
    global n
    n += 1; r, t, e = espera(que, cond, s)
    anota('✓' if r else '✗', que, '' if r else f'· elegida: {e!r} · textos: {t[:14]}')
    if not r: fallas.append(que); foto(f'falla-{n:02}')
    return r
def teclado():
    for b in re.split(r'(?=add device)', sh('getevent -pl')):
        if 'KEY_DOWN' in b and 'KEY_UP' in b and (m := re.search(r'/dev/input/event\d+', b)): return m[0]
COMO = None
def manten(cod, seg):
    """Mantiene apretada una flecha (103 = ↑, 108 = ↓). Se prueba cada camino hasta que la selección se mueva."""
    global COMO
    d = teclado(); tecla = {103: UP, 108: DOWN}[cod]
    def por_evento(s):
        ev = lambda v: sh(f'sendevent {d} 1 {cod} {v}; sendevent {d} 0 0 0')
        ev(1); time.sleep(s); ev(0)
    def por_consola(s):
        adb('emu', 'event', 'send', f'EV_KEY:{cod}:1', 'EV_SYN:0:0'); time.sleep(s); adb('emu', 'event', 'send', f'EV_KEY:{cod}:0', 'EV_SYN:0:0')
    def por_teclas(s): # sin soltar no se puede: muchas pulsaciones seguidas
        fin = time.time() + s
        while time.time() < fin: key(*[tecla] * 40)
    formas = {c.__name__: c for c in (por_evento, por_consola, por_teclas)}
    if not COMO:
        for c in ([por_evento] if d else []) + [por_consola, por_teclas]:
            donde = lambda: (lambda t, e: (e, num(t)))(*ver())
            a = donde(); c(1); time.sleep(.5)
            if donde() != a: COMO = c.__name__; break
        anota('flecha apretada:', COMO, 'teclado', d, 'permiso', sh(f'id; ls -l {d}').strip()[:200])
        return
    formas[COMO](seg)
def num(t):
    """Número de canal en la información de arriba (igual en la versión anterior y en la nueva)."""
    for x in t:
        if (m := re.match(r'^(\d+)  \S', x)): return int(m[1])

print(adb('install', '-r', '-g', apk, t=240).decode().strip())
sh('settings put global window_animation_scale 0'); sh('logcat -c')
sh(f'monkey -p {PKG} -c android.intent.category.LEANBACK_LAUNCHER 1'); adb('forward', 'tcp:8888', 'tcp:8888')
r, t, e = espera('pin', lambda t, e: re.search(r'PIN\s*(\d{4})', ' '.join(t)), 90); foto('00-bienvenida')
if not r: print('no abrió', t, sh('logcat -d -t 200 *:E')); sys.exit(1)
base = 'http://10.0.2.2:%d' % srv.server_address[1]
urllib.request.urlopen('http://127.0.0.1:8888/add', urllib.parse.urlencode({'type': 'm3u', 'name': 'Casa', 'url': base + '/lista.m3u', 'epg': base + '/guia.xml', 'pin': r[1]}).encode()).read()
if ajustes:
    espera('la lista', lambda t, e: e and any('Este grupo no tiene canales' in x for x in t), 120); time.sleep(8)
    for _ in range(12):
        if elegida() == 'Ajustes': break
        key(DOWN)
    key(OK); paso('se abre en el primer cuadro', lambda t, e: e == 'Listas' and 'Acerca de' in t and 'Al encender' in t); foto('a-cuadros')
    key(RIGHT, RIGHT, RIGHT); paso('→ tres cuadros', lambda t, e: e == 'Reproducción'); key(DOWN, DOWN); paso('↓ dos filas', lambda t, e: e == 'Diagnóstico'); key(UP, UP)
    key(OK); paso('Reproducción: primera fila elegida', lambda t, e: e == 'Motor de video: Automático' and 'Buffer' in t); foto('a-reproduccion')
    key(RIGHT); paso('→ cambia el valor', lambda t, e: e == 'Motor de video: ExoPlayer'); key(LEFT); paso('← lo regresa', lambda t, e: e == 'Motor de video: Automático')
    key(DOWN); paso('↓ otra fila y su explicación', lambda t, e: (e or '').startswith('Buffer:') and any(x.startswith('Más buffer') for x in t))
    antes = elegida(); key(OK); paso('OK pasa al siguiente', lambda t, e: (e or '').startswith('Buffer:') and e != antes); foto('a-buffer')
    key(BACK); paso('Atrás: el mismo cuadro', lambda t, e: e == 'Reproducción' and 'Acerca de' in t)
    orden = ['Listas', 'Canales y grupos', 'Guía', 'Reproducción', 'Subtítulos', 'Películas y series', 'Perfiles', 'Control parental', 'Plugins', 'Apariencia', 'Desde el celular', 'Al encender', 'Espacio', 'Diagnóstico', 'Acerca de']
    for i, c in enumerate(orden):
        for _ in range(8):
            en = elegida(); j = orden.index(en) if en in orden else 0
            if j == i: break
            key(DOWN if i // 5 > j // 5 else UP if i // 5 < j // 5 else RIGHT if i % 5 > j % 5 else LEFT)
        key(OK); paso(f'{c}: abre con algo elegido', lambda t, e: e and e not in orden and c in t and not ('Listas' in t and 'Espacio' in t)); foto(f'a-{i:02}-{re.sub("[^a-z]", "", c.lower())}')
        key(DOWN); time.sleep(.3); key(BACK); paso(f'{c}: regresa a su cuadro', lambda t, e: e == c)
    key(BACK); paso('Atrás otra vez: sale de Ajustes', lambda t, e: any('Elige un canal' in x for x in t)); foto('a-fuera')
    c = sh('logcat -d'); (out / 'registro.txt').write_text(c)
    if 'FATAL EXCEPTION' in c or 'Fatal signal' in c: fallas.append('se cerró'); anota(c[c.find('FATAL EXCEPTION') - 200:][:4000])
    anota(f'{n - len(fallas)} de {n} bien'); sys.exit(1 if fallas else 0)
# La lista recién agregada aparece cerrada y la app se para en los íconos: se abre y se entra a Cine con el control.
r, t, e = espera('la lista', lambda t, e: e and any('Este grupo no tiene canales' in x for x in t), 120); time.sleep(12); foto('01-inicio')
key(RIGHT); time.sleep(1); key(DOWN, DOWN); time.sleep(1); foto('01-casa'); key(OK); time.sleep(3); key(DOWN); time.sleep(3); foto('01-cine'); key(RIGHT); time.sleep(3); foto('01-guia')

if not medir:
    paso('la selección empieza en el primer canal', lambda t, e: e == '1 Canal 0001')
    paso('la información de arriba lo sigue', lambda t, e: num(t) == 1)
    key(DOWN, DOWN, DOWN); paso('↓ tres veces', lambda t, e: e == '4 Canal 0004' and num(t) == 4)
    key(UP, UP, UP, UP); paso('↑ en el primero da la vuelta', lambda t, e: e == f'{N} Canal {N}'); foto('02-final')
    key(DOWN); paso('↓ en el último regresa al primero', lambda t, e: e == '1 Canal 0001')
    key(DOWN, RIGHT, RIGHT); paso('→ recorre la programación', lambda t, e: e == '2 Canal 0002' and any(x.startswith('OK = ver ahora') for x in t)); foto('03-programacion')
    key(DOWN); paso('↓ conserva la hora', lambda t, e: e == '3 Canal 0003' and any(x.startswith('OK = ver ahora') for x in t))
    key(RIGHT, RIGHT, RIGHT, RIGHT); time.sleep(1.5); foto('04-adelante')
    for _ in range(9):
        if not any(x.startswith('OK = ver ahora') for x in ver()[0]): break
        key(LEFT)
    paso('← regresa al canal', lambda t, e: e == '3 Canal 0003')
    key(LEFT); paso('← otra vez: al grupo abierto', lambda t, e: e == f'{N} Cine'); foto('05-grupos')
    key(DOWN, UP); time.sleep(1); paso('Cine → Deportes → Cine rápido: sigue Cine', lambda t, e: e == f'{N} Cine' and num(t) == 3)
    for i in range(8): # a distintos tiempos: el de en medio alcanza o no a abrirse
        key(DOWN); time.sleep(i * .03); key(UP); paso(f'otra vez, {i * 30} ms más lento', lambda t, e: e == f'{N} Cine' and num(t) == 3)
    key(RIGHT); paso('→ entra al primer canal', lambda t, e: e == '1 Canal 0001')
    key(LEFT); key(DOWN, RIGHT); paso('↓ y → sin esperar: entra a Deportes', lambda t, e: e == '1 Juego 01'); foto('06-deportes')
    key(DOWN, DOWN); key(LEFT); paso('← al grupo de Deportes', lambda t, e: e == '40 Deportes | MX')
    key(DOWN, OK); paso('grupo de un solo canal', lambda t, e: e == '1 Solito'); key(DOWN, UP, DOWN); paso('ahí se queda', lambda t, e: e == '1 Solito')
    key(LEFT); paso('de regreso a Uno', lambda t, e: e == '1 Uno'); key(DOWN, OK); paso('entra a Pareja', lambda t, e: e == '1 Repetido')
    key(DOWN); paso('el segundo repetido', lambda t, e: e == '2 Repetido')
    key(OK); time.sleep(6); foto('07-vista-previa'); paso('OK = vista previa del segundo', lambda t, e: num(t) == 2 and any(x.startswith('OK = pantalla completa') for x in t))
    key(OK); time.sleep(4); foto('08-completa'); time.sleep(4)
    key(LEFT); paso('pantalla completa: ← canales, en el que se ve', lambda t, e: e == '2 Repetido'); foto('09-lateral-canales')
    key(LEFT); paso('← grupos, en el suyo', lambda t, e: e == '3 Pareja'); foto('10-lateral-grupos')
    key(UP, UP, OK); paso('otro grupo desde el video', lambda t, e: e == '1 Juego 01')
    key(DOWN, DOWN, DOWN, OK); time.sleep(3); foto('11-cambio'); time.sleep(4)
    key(BACK); paso('Atrás: la guía en el canal que se ve', lambda t, e: e == '4 Juego 04'); foto('12-regreso')
    largo(OK); paso('mantener OK = menú del canal', lambda t, e: any(x == 'Cambiar nombre' for x in t) and any('Favoritos' in x for x in t)); foto('13-menu')
    key(DOWN, OK); paso('favorito, y la selección regresa', lambda t, e: e == '4 Juego 04' and any('★' in x for x in t)); foto('14-favorito')
    largo(OK); time.sleep(1); key(*[DOWN] * 7); foto('15-menu'); key(OK); paso('ocultar: queda la más cercana', lambda t, e: e == '4 Juego 05')
    largo(OK); time.sleep(1); key(*[DOWN] * 5, OK); time.sleep(1); foto('16-mover'); key(UP, UP, OK); paso('mover dos lugares', lambda t, e: e == '2 Juego 05'); foto('17-movido')
    key(LEFT); paso('al grupo', lambda t, e: e and 'Deportes' in e); largo(OK); paso('mantener OK = menú del grupo', lambda t, e: any(x.startswith('Grupo: Deportes') for x in t)); key(BACK); paso('y regresa al grupo', lambda t, e: e and 'Deportes' in e)
    key(UP, UP); paso('sobre la lista', lambda t, e: e == 'Casa'); key(OK); time.sleep(1); paso('se cierra', lambda t, e: e == 'Casa' and not any(x == 'x' for x in t)); foto('18-cerrada'); key(OK); key(LEFT); paso('← a los íconos', lambda t, e: e == 'TV en vivo'); key(RIGHT); time.sleep(.5); key(RIGHT); paso('y de vuelta a los canales del grupo abierto', lambda t, e: e == '1 Canal 0001')

# Desplazamiento largo, con el video andando: cuánto avanza, si se detiene al soltar y qué tan parejo va.
for _ in range(4):
    if num(ver()[0]) is not None: break
    key(DOWN)
if not medir: key(LEFT); time.sleep(.6); key(UP); time.sleep(.6); key(RIGHT); paso('en Cine', lambda t, e: e == '1 Canal 0001')
key(OK); time.sleep(6)
manten(108, 1); a = num(ver()[0]); sh(f'dumpsys gfxinfo {PKG} reset')
manten(108, 10); t1 = ver()[0]; time.sleep(1); t2, e2 = ver(); g = sh(f'dumpsys gfxinfo {PKG}'); foto('20-recorrido')
v = lambda p: (re.search(p, g) or [0, '?'])[1]
anota(f'MEDIDA {"anterior" if medir else "nueva"}: de {a} a {num(t2)} en 10 s · cuadros {v(r"Total frames rendered: (.*)")} · tardados {v(r"Janky frames: (.*)")} · 50% {v(r"50th percentile: (.*)")} · 90% {v(r"90th percentile: (.*)")} · 95% {v(r"95th percentile: (.*)")} · 99% {v(r"99th percentile: (.*)")}')
anota('memoria', re.findall(r'TOTAL PSS:\s+(\d+)', sh(f'dumpsys meminfo {PKG}'))[:1], 'KB')
if not medir:
    paso('al soltar no sigue avanzando', lambda t, e: num(t1) == num(t2) and num(t2) and num(t2) > 60 and e2 == f'{num(t2)} Canal {num(t2):04}', 1)
    manten(103, 3); time.sleep(1); b = num(ver()[0]); time.sleep(.5); paso('y de regreso igual', lambda t, e: num(t) == b < num(t2) and e == f'{b} Canal {b:04}', 3)
    for _ in range(12): # la guía inventada llega hasta el canal 300: al detenerse ahí debe aparecer
        b = num(ver()[0])
        if b < 290: break
        key(*[UP] * 20); time.sleep(1)
    if b % 5 == 0: key(UP)
    paso('al detenerse aparece la guía de esos canales', lambda t, e: num(t) < 290 and any(x.startswith('Programa ') and x.endswith(f'del {num(t)}') for x in t)); foto('21-guia-lejos')
c = sh('logcat -d'); (out / 'registro.txt').write_text(c)
if 'FATAL EXCEPTION' in c or 'Fatal signal' in c: fallas.append('se cerró'); anota(c[c.find('FATAL EXCEPTION') - 200:][:4000])
anota(f'{n - len(fallas)} de {n} bien'); sys.exit(1 if fallas else 0)
