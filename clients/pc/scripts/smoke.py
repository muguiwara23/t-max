# Prueba de arranque: abre T-Max PC ya compilada y revisa que de verdad funcione, no solo que compile.
#  - la base de datos se crea completa (la página pudo hablar con Rust);
#  - la memoria no se dispara;
#  - deja una captura de pantalla (captura-arranque.png).
# Uso: python scripts/smoke.py <ruta del programa>
import os, sqlite3, subprocess, sys, time
from pathlib import Path

ID = 'com.muguiwara23.tmax.pc'
WIN = sys.platform == 'win32'
MIN_DB = 10          # migraciones que debe tener la base
MAX_MB = 1500        # sin listas usa unos 300 MB
base = Path(os.environ['APPDATA']) if WIN else Path.home() / '.local/share'
db = base / ID / 'tmax.db'


def out(cmd):
    return subprocess.run(cmd, capture_output=True, text=True).stdout


def memory_mb():
    if WIN:
        ps = "(Get-Process msedgewebview2,tmax-pc -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum / 1MB"
        t = out(['powershell', '-NoProfile', '-Command', ps]).strip().replace(',', '.')
        return float(t or 0)
    return sum(int(l.split()[0]) for l in out(['ps', '-eo', 'rss,comm']).splitlines()[1:] if 'WebKit' in l or 'tmax-pc' in l) / 1024


def version():
    if not db.exists():
        return -1
    try:
        c = sqlite3.connect(db, timeout=5)
        try:
            return c.execute('PRAGMA user_version').fetchone()[0]
        finally:
            c.close()
    except sqlite3.Error as e:
        print('base ocupada:', e)
        return -1


def screenshot():
    if WIN:
        ps = ("Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds;"
              "$i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i);"
              "$g.CopyFromScreen(0,0,0,0,$i.Size); $i.Save((Join-Path (Get-Location) 'captura-arranque.png'))")
        subprocess.run(['powershell', '-NoProfile', '-Command', ps])
    else:
        subprocess.run(['import', '-window', 'root', 'captura-arranque.png'])


p = subprocess.Popen([sys.argv[1]])
problem, v, peak = None, -1, 0.0
ready_at = None
start = time.time()
while time.time() - start < 120:
    time.sleep(3)
    m = memory_mb()
    peak = max(peak, m)
    v = version()
    print(f'{time.time() - start:4.0f} s · base v{v} · memoria {m:.0f} MB', flush=True)
    if p.poll() is not None:
        problem = f'la app se cerró sola (código {p.returncode})'
        break
    if m > MAX_MB:
        problem = f'la memoria se disparó ({m:.0f} MB)'
        break
    if v >= MIN_DB:
        ready_at = ready_at or time.time()
        if time.time() - ready_at > 15:  # se deja un rato abierta para ver si aguanta
            break
else:
    problem = f'la app no terminó de arrancar (base v{v})'
try:
    screenshot()
except Exception as e:  # la captura es solo ayuda
    print('sin captura:', e)
if p.poll() is None:
    p.kill()
if problem:
    print(f'::error::T-Max PC no abre bien: {problem}')
    sys.exit(1)
print(f'T-Max PC abre bien · memoria máxima {peak:.0f} MB')
