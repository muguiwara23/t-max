# Prueba automática: sirve un canal inventado en esta misma máquina, abre la app y deja que se recorra sola
# (qml/PruebaAuto.qml). Uso: python correr.py <programa> <carpeta con c.m3u8>
import functools, http.server, os, pathlib, subprocess, sys, threading

app, videos = pathlib.Path(sys.argv[1]).resolve(), pathlib.Path(sys.argv[2]).resolve()


class Callado(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Callado, directory=str(videos)))
base = f'http://127.0.0.1:{srv.server_port}'
with open(videos / 'l.m3u', 'w', encoding='utf-8') as f:
    f.write('#EXTM3U\n')
    for g in ('Deportes', 'Películas', 'Noticias'):
        for i in range(8):
            f.write(f'#EXTINF:-1 group-title="{g}",{g} {i + 1} ñandú\n{base}/c.m3u8?{g[0]}{i}\n')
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
