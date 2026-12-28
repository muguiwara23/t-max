# Prueba automática: sirve un canal inventado en esta misma máquina, abre la app y deja que se recorra sola
# (qml/PruebaAuto.qml). Uso: python correr.py <programa> <carpeta con c.m3u8>
import functools, gzip, http.server, os, pathlib, subprocess, sys, threading, time

app, videos = pathlib.Path(sys.argv[1]).resolve(), pathlib.Path(sys.argv[2]).resolve()


class Callado(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Callado, directory=str(videos)))
base = f'http://127.0.0.1:{srv.server_port}'
with open(videos / 'l.m3u', 'w', encoding='utf-8') as f:
    f.write(f'#EXTM3U url-tvg="{base}/guia.xml.gz"\n')
    for g in ('Deportes', 'Películas', 'Noticias'):
        for i in range(8):
            f.write(f'#EXTINF:-1 tvg-id="{g[0]}{i + 1}.test" group-title="{g}",{g} {i + 1} ñandú\n{base}/c.m3u8?{g[0]}{i}\n')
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
    code = subprocess.run([str(app)], env={**env, 'TMAX_PRUEBA': base + '/l.m3u'}, timeout=240).returncode
except subprocess.TimeoutExpired:
    code = 'se quedó trabada'
print(r.read_text(encoding='utf-8') if r.exists() else 'La app no dejó resultado.')
print('código de salida:', code)
sys.exit(0 if code == 0 and r.exists() and r.read_text(encoding='utf-8').startswith('OK') else 1)
