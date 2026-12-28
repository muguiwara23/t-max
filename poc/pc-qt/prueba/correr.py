# Prueba automática: sirve un canal inventado en esta misma máquina, abre la app y deja que se recorra sola
# (qml/PruebaAuto.qml). Uso: python correr.py <programa> <carpeta con c.m3u8>
import functools, gzip, http.server, json, os, pathlib, struct, subprocess, sys, threading, time, urllib.parse, zlib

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
        return [{'stream_id': i, 'name': f'Película X {i}', 'category_id': '10' if i < 30 else '11', 'stream_icon': f'{base}/cartel/{i}.png', 'rating': str(i % 10), 'added': str(1700000000 + i), 'container_extension': 'm3u8', 'year': '2020'} for i in range(1, 41)]
    if accion == 'get_series_categories': return [{'category_id': '20', 'category_name': 'Series X'}]
    if accion == 'get_series': return [{'series_id': 5, 'name': 'Serie X', 'category_id': '20', 'cover': f'{base}/cartel/3.png', 'last_modified': '1700000000'}]
    if accion == 'get_vod_info':
        return {'info': {'plot': 'Una sinopsis inventada con acentos: acción, señal y corazón.', 'duration_secs': 240, 'genre': 'Acción, Aventura', 'cast': 'Ana Uno, Beto Dos', 'director': 'Carla Tres', 'rating': '7.4', 'releasedate': '2020-01-01', 'backdrop_path': [f'{base}/cartel/1.png']}, 'movie_data': {'stream_id': int(q['vod_id']), 'name': f"Película X {q['vod_id']}", 'container_extension': 'm3u8'}}
    if accion == 'get_series_info':
        ep = lambda t, n: {'id': str(t * 100 + n), 'episode_num': n, 'title': f'Capítulo {n}', 'container_extension': 'm3u8', 'season': t, 'info': {'duration_secs': 240, 'plot': 'Lo que pasa en este capítulo.'}}
        return {'info': {'name': 'Serie X', 'plot': 'Una serie inventada.', 'cover': f'{base}/cartel/3.png'}, 'episodes': {'1': [ep(1, 1), ep(1, 2)], '2': [ep(2, 1)]}}
    return {'user_info': {'auth': 1, 'status': 'Active', 'allowed_output_formats': ['m3u8']}, 'server_info': {}}


class Callado(http.server.SimpleHTTPRequestHandler):
    # /movie/… y /series/… son el mismo video de siempre: así distingue el núcleo una película de un canal.
    def translate_path(self, path):
        d = path.split('?')[0]
        return super().translate_path('/' + ('c.m3u8' if d.endswith('.m3u8') else d.rsplit('/', 1)[1]))

    def do_GET(self):
        u = urllib.parse.urlsplit(self.path)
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
    code = subprocess.run([str(app)], env={**env, 'TMAX_PRUEBA': base + '/l.m3u'}, timeout=420).returncode
except subprocess.TimeoutExpired:
    code = 'se quedó trabada'
print(r.read_text(encoding='utf-8') if r.exists() else 'La app no dejó resultado.')
print('código de salida:', code)
sys.exit(0 if code == 0 and r.exists() and r.read_text(encoding='utf-8').startswith('OK') else 1)
