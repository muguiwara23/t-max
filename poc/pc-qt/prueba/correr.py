# Prueba automática: sirve un canal inventado en esta misma máquina, abre la app y deja que se recorra sola
# (qml/PruebaAuto.qml). Uso: python correr.py <programa> <carpeta con c.m3u8>
import functools, gzip, http.server, json, os, pathlib, struct, subprocess, sys, threading, time, urllib.parse, zlib
sys.dont_write_bytecode = True
import jellyfin

app, videos = pathlib.Path(sys.argv[1]).resolve(), pathlib.Path(sys.argv[2]).resolve()


def cartel(n):
    """Un cartel inventado: 200x300 de un color, en PNG."""
    c = [(200, 70, 60), (60, 120, 200), (80, 160, 90), (190, 140, 40), (130, 80, 180)][n % 5]
    fila = b'\0' + bytes(c) * 200
    parte = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + parte(b'IHDR', struct.pack('>IIBBBBB', 200, 300, 8, 2, 0, 0, 0)) + parte(b'IDAT', zlib.compress(fila * 300)) + parte(b'IEND', b'')


def xtream(accion, q):
    """Un servidor Xtream inventado, con lo justo."""
    if accion == 'get_live_categories': return [{'category_id': '1', 'category_name': 'En vivo X'}]
    if accion == 'get_live_streams': return [{'num': 1, 'name': 'Canal X', 'stream_id': 7, 'category_id': '1'}]
    if accion == 'get_vod_categories': return [{'category_id': '10', 'category_name': 'Acción X'}, {'category_id': '11', 'category_name': 'Drama X'}]
    if accion == 'get_vod_streams':
        return [{'stream_id': i, 'name': f'Película X {i}', 'category_id': '10' if i < 30 else '11', 'stream_icon': f'{base}/cartel/{i}.png', 'rating': str(i % 10), 'added': str(1700000000 + i), 'container_extension': 'm3u8', 'year': '2020', 'tmdb': str(1000 + i)} for i in range(1, 41)]
    if accion == 'get_series_categories': return [{'category_id': '20', 'category_name': 'Series X'}]
    if accion == 'get_series': return [{'series_id': 5, 'name': 'Serie X', 'category_id': '20', 'cover': f'{base}/cartel/3.png', 'last_modified': '1700000000'}]
    if accion == 'get_vod_info':
        return {'info': {'plot': 'Una sinopsis inventada con acentos: acción, señal y corazón.', 'duration_secs': 240, 'genre': 'Acción, Aventura', 'cast': 'Ana Uno, Beto Dos', 'director': 'Carla Tres', 'rating': '7.4', 'releasedate': '2020-01-01', 'backdrop_path': [f'{base}/cartel/1.png']}, 'movie_data': {'stream_id': int(q['vod_id']), 'name': f"Película X {q['vod_id']}", 'container_extension': 'm3u8'}}
    if accion == 'get_series_info':
        ep = lambda t, n: {'id': str(t * 100 + n), 'episode_num': n, 'title': f'Capítulo {n}', 'container_extension': 'm3u8', 'season': t, 'info': {'duration_secs': 240, 'plot': 'Lo que pasa en este capítulo.'}}
        return {'info': {'name': 'Serie X', 'plot': 'Una serie inventada.', 'cover': f'{base}/cartel/3.png'}, 'episodes': {'1': [ep(1, 1), ep(1, 2)], '2': [ep(2, 1)]}}
    return {'user_info': {'auth': 1, 'status': 'Active', 'allowed_output_formats': ['m3u8']}, 'server_info': {}}


# El núcleo desconfía de los enlaces a 127.0.0.1 (así contesta un portal que no quiso dar el bueno): aquí se usa 127.1.
MAC, enlaces, falta = '00:1A:79:AA:BB:01', {}, []


def stalker(q, cab):
    """Un portal Stalker inventado: exige la MAC en la cookie y su token, y da enlaces que se vencen."""
    if f'mac={MAC}' not in cab.get('Cookie', '') or 'PHPSESSID' in cab.get('Cookie', ''):
        falta.append('cookie')
        return 'Authorization failed.'
    a, t = q.get('action'), q.get('type')
    if a == 'handshake': return {'js': {'token': 'TOKEN1', 'random': 'ab'}}
    if cab.get('Authorization') != 'Bearer TOKEN1': return 'Authorization failed.'
    if a == 'get_profile': return {'js': {'id': '1', 'status': 0, 'watchdog_timeout': 30}} if q.get('metrics') else 'Authorization failed.'
    if a == 'get_genres': return {'js': [{'id': '*', 'title': 'Todos'}, {'id': '1', 'title': 'Portal uno'}, {'id': '2', 'title': 'Portal dos'}]}
    if a == 'get_all_channels':
        return {'js': {'data': [{'id': str(100 + i), 'name': f'Canal P{i}', 'number': str(i), 'tv_genre_id': '1' if i < 30 else '2', 'cmd': f'ffmpeg http://localhost/ch/{i}', 'use_http_tmp_link': '1', 'use_load_balancing': '0'} for i in range(1, 41)]}}
    if a == 'get_short_epg':
        h = int(time.time()) // 3600 * 3600
        return {'js': [{'start_timestamp': h + k * 3600, 'stop_timestamp': h + k * 3600 + 3600, 'name': f"Corto {k + 1} de {q['ch_id']}", 'descr': 'Guía corta del portal.'} for k in range(4)]}
    if a == 'create_link':
        n = f"{len(enlaces) + 1}{'v' if t == 'itv' else ''}"  # v = en vivo
        enlaces[n] = 0
        return {'js': {'cmd': f"ffmpeg {base.replace('127.0.0.1', '127.1')}/temporal/{n}/c.m3u8"}}
    if a == 'get_categories': return {'js': [{'id': '*', 'title': 'All'}] + ([{'id': '5', 'title': 'Cine P'}, {'id': '6', 'title': 'Terror P'}] if t == 'vod' else [{'id': '7', 'title': 'Series P'}])}
    if a == 'get_ordered_list':
        if q.get('movie_id'): return {'js': {'data': [{'id': f'9:{s}', 'name': f'Temporada {s}', 'cmd': f'ep{s}', 'series': [1, 2, 3]} for s in (1, 2)]}}
        if t == 'series': return {'js': {'total_items': 1, 'max_page_items': 14, 'data': [{'id': '9', 'name': 'Serie P', 'screenshot_uri': f'{base}/cartel/4.png', 'description': 'Una serie del portal.'}] if q.get('p') == '1' else []}}
        todos = [i for i in range(1, 61) if q.get('search', '').lower() in f'cinta p{i}']
        n = int(q.get('p', 1))
        return {'js': {'total_items': len(todos), 'max_page_items': 14, 'data': [{'id': str(i), 'name': f'Cinta P{i}', 'screenshot_uri': f'/cartel/{i}.png', 'cmd': f'cinta{i}', 'year': '2021', 'description': 'Una película del portal.', 'actors': 'Ana Uno, Beto Dos', 'time': '4', 'rating_imdb': '6.5'} for i in todos[(n - 1) * 14:n * 14]]}}
    return {'js': []}


# Los servicios de internet que usa la app (recomendaciones, Trakt, saltar intro, versión nueva), de mentiras: con
# TMAX_RED_FALSA todo lo que iría a https://sitio/… llega aquí como /otro/sitio/…
trakt = []


def otro(ruta, metodo, cuerpo):
    sitio, _, r = ruta.partition('/')
    if sitio == 'v3-cinemeta.strem.io':
        n = [7, 3, 900, 21] if r == 'catalog/movie/top.json' else [5, 6, 8, 11] if 'Action' in r else [30] if 'Drama' in r else []
        return {'metas': [{'id': f'tt{i}', 'name': f'Película X {i}', 'releaseInfo': '2020'} for i in n]}
    if sitio == 'api.theintrodb.org': return {'intro': [{'start_ms': 0, 'end_ms': 60000}], 'credits': [{'start_ms': 200000, 'end_ms': None}]} if 'tmdb_id=1040' in r else {}
    if sitio == 'github.com': return {'apps': {'pc': {'version': '99.0.0', 'notes': 'Notas inventadas', 'page': 'https://github.com/muguiwara23/t-max/releases/tag/pc-v99.0.0'}}}
    if sitio == 'api.trakt.tv':
        d = json.loads(cuerpo or '{}')
        if r == 'oauth/device/code': return {'device_code': 'D', 'user_code': 'ABCD1234', 'verification_url': 'https://trakt.tv/activate', 'interval': 5, 'expires_in': 600} if d.get('client_id') == 'llave1' else None
        if r == 'oauth/device/token': return {'access_token': 'A', 'refresh_token': 'R', 'expires_in': 7776000, 'created_at': int(time.time())}
        if r == 'users/settings': return {'user': {'username': 'inventado'}}
        trakt.append((r, d))
        return {}
    falta.append('red ' + sitio)
    return None


class Callado(http.server.SimpleHTTPRequestHandler):
    # /movie/… y /series/… son el mismo video de siempre: así distingue el núcleo una película de un canal.
    def translate_path(self, path):
        d = path.split('?')[0]
        return super().translate_path('/' + ('c.m3u8' if d.endswith('.m3u8') else d.rsplit('/', 1)[1]))

    def do_POST(self):
        self.do_GET()

    do_DELETE = do_POST

    def do_GET(self):
        u = urllib.parse.urlsplit(self.path)
        if u.path.startswith('/jf/'): return jellyfin.atender(self, videos, cartel)
        b = None
        if self.path.startswith('/otro/'):
            r = otro(self.path[6:], self.command, self.rfile.read(int(self.headers.get('Content-Length') or 0)).decode())
            if r is None: return self.send_error(404)
            b = json.dumps(r).encode()
        elif u.path == '/plugin/manifest.json':
            b = json.dumps({'tmaxPlugin': 1, 'id': 'inventado', 'name': 'Plugin inventado', 'version': '1.0.0', 'author': 'La prueba', 'entry': 'plugin.js', 'hosts': ['127.0.0.1'], 'settings': [{'key': 'sitio', 'label': 'Sitio', 'type': 'url'}]}).encode()
        elif u.path == '/plugin/plugin.js': b = (pathlib.Path(__file__).parent / 'plugin.js').read_text(encoding='utf-8').replace('BASE', base).encode()
        elif u.path == '/plugin/datos.json': b = json.dumps({'fila': 'Obras de prueba'}).encode()
        elif u.path == '/plugin/s.srt': b = '1\n00:00:00,000 --> 00:03:00,000\nSubtítulo aparte\n'.encode()
        if b is not None:
            self.send_response(200)
            self.send_header('Content-Length', str(len(b)))
            self.end_headers()
            return self.wfile.write(b)
        if u.path == '/portal.php':
            r = stalker(dict(urllib.parse.parse_qsl(u.query)), self.headers)
            b = (r if isinstance(r, str) else json.dumps(r)).encode()
            self.send_response(200)
            self.send_header('Set-Cookie', 'PHPSESSID=estorba; path=/')
            self.send_header('Content-Length', str(len(b)))
            self.end_headers()
            self.wfile.write(b)
            return
        if u.path.startswith('/temporal/'):
            n = u.path.split('/')[2]
            if 'MAG250' not in self.headers.get('User-Agent', '') or f'mac={MAC}' not in self.headers.get('Cookie', ''):
                falta.append('cabeceras de video')
                return self.send_error(403)
            if u.path.endswith('.m3u8'):
                enlaces[n] = enlaces[n] or time.time()
                if time.time() - enlaces[n] > 5: # mpv abre la lista dos veces seguidas; más tarde ya no vale
                    falta.append('enlace vencido')
                    return self.send_error(403)
            elif n.endswith('v'):  # un canal en vivo llega a su ritmo, no de golpe: cada parte de 6 segundos tarda 3
                d = (videos / u.path.rsplit('/', 1)[1]).read_bytes()
                self.send_response(200)
                self.send_header('Content-Length', str(len(d)))
                self.end_headers()
                for i in range(0, len(d), len(d) // 30 + 1):
                    self.wfile.write(d[i:i + len(d) // 30 + 1])
                    time.sleep(0.1)
                return
        if u.path == '/player_api.php' or u.path.startswith('/cartel/'):
            q = dict(urllib.parse.parse_qsl(u.query))
            b = cartel(int(u.path[8:-4])) if u.path.startswith('/cartel/') else json.dumps(xtream(q.get('action'), q)).encode()
            self.send_response(200)
            self.send_header('Content-Length', str(len(b)))
            self.send_header('Content-Type', 'image/png' if u.path.startswith('/cartel/') else 'application/json')
            self.end_headers()
            self.wfile.write(b)
        elif u.path == '/xmltv.php':
            self.send_error(404)
        else:
            super().do_GET()

    def log_message(self, *a):
        pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Callado, directory=str(videos)))
base = f'http://127.0.0.1:{srv.server_port}'
with open(videos / 'l.m3u', 'w', encoding='utf-8') as f:
    f.write(f'#EXTM3U url-tvg="{base}/guia.xml.gz"\n')
    for g in ('Deportes', 'Películas', 'Noticias'):
        for i in range(8):
            f.write(f'#EXTINF:-1 tvg-id="{g[0]}{i + 1}.test" group-title="{g}",{g} {i + 1} ñandú\n{base}/c.m3u8?{g[0]}{i}\n')
    for i in range(1, 26):
        f.write(f'#EXTINF:-1 tvg-logo="{base}/cartel/{i}.png" group-title="{"Comedia" if i <= 20 else "Terror"}",Película {i} ({2000 + i})\n{base}/movie/{i}/c.m3u8?p{i}\n')
    for t, n in ((1, 1), (1, 2), (2, 1)):
        f.write(f'#EXTINF:-1 tvg-logo="{base}/cartel/2.png" group-title="Series de prueba",La Señal S0{t}E0{n}\n{base}/series/{t}{n}/c.m3u8?s{t}{n}\n')
# Guía inventada (.gz): tres programas de una hora por canal, el segundo está al aire. El canal 4 de cada grupo no tiene.
fecha = lambda t: time.strftime('%Y%m%d%H%M%S +0000', time.gmtime(t))
cero = time.time() - 5400
with gzip.open(videos / 'guia.xml.gz', 'wt', encoding='utf-8') as f:
    f.write('<?xml version="1.0" encoding="UTF-8"?>\n<tv>\n')
    canales = [(g, i + 1) for g in ('Deportes', 'Películas', 'Noticias') for i in range(8) if i != 3]
    for g, n in canales:
        f.write(f'<channel id="{g[0]}{n}.test"><display-name>{g} {n}</display-name></channel>\n')
    for g, n in canales:
        for k in range(3):
            f.write(f'<programme start="{fecha(cero + k * 3600)}" stop="{fecha(cero + (k + 1) * 3600)}" channel="{g[0]}{n}.test"><title>Programa {k + 1} de {g} {n}</title><desc>Descripción con acentos y ñ del programa {k + 1}, para ver cómo se acomoda en la pantalla.</desc></programme>\n')
    f.write('</tv>\n')
threading.Thread(target=srv.serve_forever, daemon=True).start()
r = pathlib.Path('prueba.txt')
r.unlink(missing_ok=True)
# Sin el Qt de quien compila: la app tiene que funcionar solo con lo que lleva.
env = {k: v for k, v in os.environ.items() if not k.startswith(('QT_PLUGIN', 'QT_ROOT', 'QML'))}
env['PATH'] = os.pathsep.join(d for d in env.get('PATH', '').split(os.pathsep) if os.sep + 'Qt' + os.sep not in d)
try:
    code = subprocess.run([str(app)], env={**env, 'TMAX_PRUEBA': base + '/l.m3u', 'TMAX_RED_FALSA': base + '/otro/'}, timeout=900).returncode
except subprocess.TimeoutExpired:
    code = 'se quedó trabada'
print(r.read_text(encoding='utf-8') if r.exists() else 'La app no dejó resultado.')
print('código de salida:', code)
# Si la app se cayó, su registro sigue ahí: dice en qué paso iba y qué pieza falló.
datos = pathlib.Path(os.environ['APPDATA']) if os.name == 'nt' else pathlib.Path(os.environ.get('XDG_DATA_HOME') or pathlib.Path.home() / '.local/share')
pasos = datos / 'T-Max' / 'T-Max Qt (prueba automatica)' / 'pasos.txt'
if code != 0 and pasos.exists():
    print('--- últimos pasos ---', *pasos.read_text(encoding='utf-8', errors='replace').splitlines()[-25:], sep='\n')
print('Trakt recibió:', [(r, x.get('progress'), (x.get('movie') or {}).get('ids')) for r, x in trakt])
print('Jellyfin recibió:', jellyfin.avisos)
if jellyfin.quejas: print('Jellyfin rechazó:', jellyfin.quejas[:5])
if falta: print('el portal rechazó:', falta[:5])
sys.exit(0 if code == 0 and r.exists() and r.read_text(encoding='utf-8').startswith('OK') else 1)
