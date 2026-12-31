"""Un servidor Jellyfin inventado para la prueba automática. Es estricto (como el 12: solo el inicio de sesión nuevo) y tiene
memoria: guarda lo que T-Max le avisa y lo devuelve igual que el de verdad."""
import json, pathlib, re, time, urllib.parse

CLAVE, PERMISO, T = 'clave con espacio ', 'permiso1', 10_000_000
hoy = time.time()
iso = lambda t: time.strftime('%Y-%m-%dT%H:%M:%S.0000000Z', time.gmtime(t))
visto = {}      # id → lo que el servidor recuerda
quejas = []     # lo que T-Max pidió mal
avisos = []
caido = [False]


def dato(i, **k):
    visto.setdefault(i, {'PlaybackPositionTicks': 0, 'Played': False, 'IsFavorite': False})
    visto[i].update(k)
    return visto[i]


def video(i, nombre, w, h, bitrate, subs=()):
    return {'Id': i, 'Name': nombre, 'Bitrate': bitrate, 'VideoType': 'VideoFile', 'MediaStreams': [{'Type': 'Video', 'Index': 0, 'Width': w, 'Height': h, 'VideoRange': 'SDR'}] + list(subs)}


SUB = {'Type': 'Subtitle', 'Index': 2, 'Codec': 'subrip', 'IsExternal': True, 'Language': 'spa', 'DisplayTitle': 'Español de casa'}
PELIS = {
    'a1': ('Boda en la playa', [video('a1', 'Boda en la playa', 1920, 1080, 8_000_000, [SUB]), video('a2', 'Boda en la playa', 3840, 2160, 60_000_000)]),
    'b1': ('Vuelo con dron', [video('b1', 'Vuelo con dron', 1920, 1080, 8_000_000)]),
    'c1': ('Ya la vimos', [video('c1', 'Ya la vimos', 1280, 720, 3_000_000)]),
}
EPS = {'e11': (1, 1, 'Llegada'), 'e12': (1, 2, 'El río'), 'e21': (2, 1, 'De regreso')}
dato('b1', PlaybackPositionTicks=100 * T, LastPlayedDate=iso(hoy - 3600))
dato('c1', Played=True, IsFavorite=True, LastPlayedDate=iso(hoy - 86400))
dato('e11', Played=True, LastPlayedDate=iso(hoy - 7200))


def peli(i, entera=False):
    n, fuentes = PELIS[i]
    r = {'Id': i, 'Name': n, 'Type': 'Movie', 'RunTimeTicks': 240 * T, 'ProductionYear': 2024, 'CommunityRating': 8.2, 'DateCreated': iso(hoy - 1000), 'ProviderIds': {'Tmdb': '77' + str(ord(i[0]))}, 'ImageTags': {'Primary': 'x'}, 'UserData': dato(i)}
    return {**r, 'Overview': 'Grabada por nosotros.', 'Genres': ['Casa'], 'People': [{'Name': 'Ana Uno', 'Type': 'Actor'}], 'BackdropImageTags': ['f'], 'MediaSources': fuentes} if entera else r


def ep(i):
    t, n, nombre = EPS[i]
    return {'Id': i, 'Name': nombre, 'Type': 'Episode', 'ParentIndexNumber': t, 'IndexNumber': n, 'SeriesId': 's1', 'SeriesName': 'Viajes', 'RunTimeTicks': 240 * T, 'LocationType': 'FileSystem', 'UserData': dato(i)}


SERIE = lambda: {'Id': 's1', 'Name': 'Viajes', 'Type': 'Series', 'ImageTags': {'Primary': 'y'}, 'DateCreated': iso(hoy - 500), 'ProviderIds': {}, 'Overview': 'Los viajes de la familia.', 'UserData': dato('s1')}


def contesta(metodo, ruta, q, cab, cuerpo):
    """(código, algo para JSON) o None si no es de la API."""
    auto = cab.get('Authorization', '')
    if ruta == '/System/Info/Public': return 200, {'ServerName': 'Casa de prueba', 'Version': '12.4.0', 'ProductName': 'Jellyfin Server', 'Id': 'z'}
    if any(k in q for k in ('api_key', 'X-Emby-Token')) or cab.get('X-Emby-Authorization') or cab.get('X-Emby-Token'): quejas.append('inicio de sesión viejo: ' + ruta)
    if ruta == '/Users/AuthenticateByName':
        d = json.loads(cuerpo or '{}')
        if metodo != 'POST' or not all(re.search(k + r'="[^"]+"', auto) for k in ('Client', 'Device', 'DeviceId', 'Version')): return 400, None
        return (200, {'AccessToken': PERMISO, 'User': {'Id': 'u1', 'Name': 'ana'}}) if (d.get('Username'), d.get('Pw')) == ('ana', CLAVE) else (401, None)
    if f'Token="{PERMISO}"' not in auto:
        quejas.append('sin permiso: ' + ruta)
        return 401, None
    p = ruta.strip('/').split('/')
    if ruta == '/Users/Me': return 200, {'Id': 'u1'}
    if q.get('userId') != 'u1' and p[0] != 'MediaSegments': quejas.append('sin usuario: ' + ruta)
    if ruta == '/UserViews': return 200, {'Items': [{'Id': 'l1', 'Name': 'Cine de casa', 'CollectionType': 'movies'}, {'Id': 'l2', 'Name': 'Series de casa', 'CollectionType': 'tvshows'}, {'Id': 'l3', 'Name': 'Música', 'CollectionType': 'music'}]}
    todo = lambda: [peli(i) for i in PELIS] + [ep(i) for i in EPS]
    if ruta == '/UserItems/Resume': return 200, {'Items': [x for x in todo() if x['UserData']['PlaybackPositionTicks'] > 0]}
    if ruta == '/Items':
        if 'ids' in q: l = [x for x in todo() + [SERIE()] if x['Id'] in q['ids'].split(',')]
        elif q.get('isPlayed') == 'true': l = [x for x in todo() if x['UserData']['Played']]
        else: l = [peli(i) for i in PELIS] if q.get('parentId') == 'l1' and 'Movie' in q['includeItemTypes'] else [SERIE()] if q.get('parentId') == 'l2' and q['includeItemTypes'] == 'Series' else []
        a = int(q.get('startIndex', 0))
        return 200, {'Items': l[a:a + int(q.get('limit', 1000))], 'TotalRecordCount': len(l)}
    if p[0] == 'Items' and len(p) == 2: return (200, peli(p[1], True)) if p[1] in PELIS else (200, SERIE()) if p[1] == 's1' else (200, {**ep(p[1]), 'MediaSources': [video(p[1], 'x', 1920, 1080, 8_000_000)]}) if p[1] in EPS else (404, None)
    if ruta == '/Shows/s1/Seasons': return 200, {'Items': [{'Id': 't1', 'Name': 'Season 1', 'IndexNumber': 1}, {'Id': 't2', 'Name': 'Season 2', 'IndexNumber': 2}]}
    if ruta == '/Shows/s1/Episodes': return 200, {'Items': [ep(i) for i in EPS] + [{'Id': 'e13', 'Name': 'No está', 'Type': 'Episode', 'ParentIndexNumber': 1, 'IndexNumber': 3, 'LocationType': 'Virtual', 'UserData': {}}]}
    if p[0] == 'MediaSegments': return 200, {'Items': [{'Type': 'Intro', 'StartTicks': 0, 'EndTicks': 60 * T}] if p[1] == 'a1' else []}
    if p[-1] == 'PlaybackInfo':
        d = json.loads(cuerpo)
        m = next(x for x in PELIS[p[1]][1] if x['Id'] == d['MediaSourceId'])
        return 200, {'PlaySessionId': 's', 'MediaSources': [{**m, 'SupportsDirectPlay': m['Bitrate'] <= d['MaxStreamingBitrate'], 'TranscodingUrl': f'/videos/{p[1]}/master.m3u8?ApiKey={PERMISO}'}]}
    if p[0] in ('UserFavoriteItems', 'UserPlayedItems', 'UserItems'):
        if p[1] not in PELIS and p[1] not in EPS and p[1] != 's1': return 404, None
        if p[0] == 'UserFavoriteItems': dato(p[1], IsFavorite=metodo == 'POST')
        elif p[0] == 'UserPlayedItems': dato(p[1], Played=metodo == 'POST', PlaybackPositionTicks=0, LastPlayedDate=q.get('datePlayed') if metodo == 'POST' else None)
        elif metodo == 'POST' and p[2] == 'UserData': dato(p[1], **json.loads(cuerpo))
        avisos.append(f"{metodo} {p[0]} {p[1]} {cuerpo}".strip())
        return 200, dato(p[1])
    quejas.append(f'no existe: {metodo} {ruta}')
    return 404, None


def atender(h, videos, cartel):
    """Contesta lo que venga a /jf/… con el servidor de la prueba (h = la petición)."""
    u = urllib.parse.urlsplit(h.path)
    ruta, q = u.path[3:], dict(urllib.parse.parse_qsl(u.query))
    cuerpo = h.rfile.read(int(h.headers.get('Content-Length') or 0)).decode()

    def da(b, tipo='application/json', codigo=200, **mas):
        h.send_response(codigo)
        for k, v in {'Content-Type': tipo, 'Content-Length': str(len(b)), **mas}.items(): h.send_header(k.replace('_', '-'), v)
        h.end_headers()
        if h.command != 'HEAD': h.wfile.write(b)

    if ruta == '/estado': return da(json.dumps({'visto': visto, 'quejas': quejas, 'avisos': avisos}).encode())
    if ruta == '/otra-persona':  # como si alguien hubiera visto algo en otro aparato
        dato(q['id'], PlaybackPositionTicks=int(q['seg']) * T, Played=False, LastPlayedDate=iso(time.time()))
        return da(b'{}')
    if ruta == '/apagar':  # el servidor deja de contestar, o vuelve
        caido[0] = q['si'] == '1'
        return da(b'{}')
    if caido[0]: return da(b'', codigo=503)
    if '/Images/' in ruta: return da(cartel(len(ruta)), 'image/png')
    if '/Subtitles/' in ruta: return da('1\n00:00:00,000 --> 00:03:00,000\nSubtítulo de casa\n'.encode(), 'text/plain')
    m = re.fullmatch(r'/videos/\w+/([\w.]+)', ruta)
    if m:  # la copia convertida
        avisos.append('convertida') if m[1] == 'master.m3u8' else None
        return da((videos / ('c.m3u8' if m[1] == 'master.m3u8' else m[1])).read_bytes(), 'application/vnd.apple.mpegurl' if m[1] == 'master.m3u8' else 'video/mp2t')
    m = re.fullmatch(r'/Videos/(\w+)/stream', ruta)
    if m:  # el archivo original, entero y con saltos, como lo da el de verdad
        if q.get('static') != 'true' or f'Token="{PERMISO}"' not in h.headers.get('Authorization', ''): quejas.append('video mal pedido: ' + h.path + ' ' + h.headers.get('Authorization', ''))
        avisos.append('video ' + q['mediaSourceId'])
        d = b''.join((videos / l).read_bytes() for l in (videos / 'c.m3u8').read_text().splitlines() if l and l[0] != '#')
        r = re.match(r'bytes=(\d+)-(\d*)', h.headers.get('Range', ''))
        try:
            if not r: return da(d, 'video/mp2t', Accept_Ranges='bytes')
            a, b = int(r[1]), int(r[2] or len(d) - 1)
            return da(d[a:b + 1], 'video/mp2t', 206, Accept_Ranges='bytes', Content_Range=f'bytes {a}-{b}/{len(d)}')
        except (BrokenPipeError, ConnectionResetError): return
    codigo, r = contesta(h.command, ruta, q, h.headers, cuerpo)
    da(b'' if r is None else json.dumps(r).encode(), codigo=codigo)
