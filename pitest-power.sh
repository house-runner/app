#!/bin/bash
# HouseRunner – Raspberry Pi power test, for reading a USB current meter.
#   curl -sL houserunner.app/pitest-power.sh | bash
# Five screens, 6 seconds each (or touch to move on):
#   1 white, full brightness   2 white, dim   3 black, full brightness   4 black, dim
#   5 white, full brightness, with the Pi working flat out (all CPU cores + graphics)
# Screen brightness is set through the monitor's own control (DDC) where the screen allows it.
# The HouseRunner dashboard is paused during the test and starts again at the end.
set -u
PORT=8798; DIR=/tmp/hr-pitest; mkdir -p "$DIR"
echo "== Tools for the test (brightness control and CPU load)"
sudo apt-get install -y ddcutil stress-ng >/dev/null 2>&1 || echo "   (couldn't install ddcutil/stress-ng – carrying on)"
sudo modprobe i2c-dev 2>/dev/null || true

cat > "$DIR/index.html" <<'HTML'
<!doctype html><html><head><meta charset="utf-8"><title>Pi power test – HouseRunner</title><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
html,body{margin:0;height:100%;overflow:hidden;cursor:none;font:600 18px system-ui,sans-serif;-webkit-user-select:none;user-select:none}
#c{position:fixed;inset:0} #lab{position:fixed;left:16px;bottom:12px;font-size:16px;opacity:.75}
#big{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;font-size:28px;gap:14px}
.w{background:#fff;color:#111}.b{background:#000;color:#888}
</style></head><body class="b">
<canvas id="c" style="display:none"></canvas><div id="big"></div><div id="lab"></div>
<script>
var STEPS = [
  { name: '1 · White, full brightness', bg: 'w', bright: 100 },
  { name: '2 · White, dim', bg: 'w', bright: 10 },
  { name: '3 · Black, full brightness', bg: 'b', bright: 100 },
  { name: '4 · Black, dim', bg: 'b', bright: 10 },
  { name: '5 · White, full brightness + Pi working flat out', bg: 'w', bright: 100, load: true }
], i = -1, left = 0, tick = null, ddc = null, gl = null, raf = 0;
function $(x) { return document.getElementById(x); }
var HELPER = /^(127\.0\.0\.1|localhost)$/.test(location.hostname) && location.port === '8798';      // run by pitest.sh: brightness, CPU load and power checks on the Pi
function call(p) { return HELPER ? fetch(p).then(function (r) { return r.text(); }).catch(function () { return ''; }) : Promise.resolve(p === '/status' ? '' : 'no'); }
var workers = [];
function cpuLoad(on) {
  workers.forEach(function (w) { w.terminate(); }); workers = [];
  if (!on || HELPER) return;
  var src = URL.createObjectURL(new Blob(['for(;;){Math.sqrt(Math.random()*1e9)}'], { type: 'text/javascript' }));
  for (var k = 0; k < (navigator.hardwareConcurrency || 4); k++) workers.push(new Worker(src));
}
function intro() {
  document.body.className = 'b'; $('lab').textContent = '';
  $('big').innerHTML = '<div style="color:#fff;font-size:40px">Pi power test</div><div>Five screens, 6 seconds each – touch to move on sooner.<br>Read your meter on each one.</div><div id="ddc" style="font-size:20px;color:#9ca3af">Checking brightness control…</div><div style="color:#facc15">Touch to start</div>';
  call('/bright?v=100').then(function (t) { ddc = /ok/.test(t); $('ddc').innerHTML = ddc ? 'Brightness is set automatically.' : HELPER ? 'This screen doesn’t let the Pi set its brightness – on screens 2 and 4, turn it down by hand, then touch.'
    : 'On screens 2 and 4, turn the screen’s brightness down by hand, then touch.<br><span style="font-size:16px">For automatic brightness and a power check, run in the Pi’s Terminal: <b style="color:#fff">curl -sL houserunner.app/pitest-power.sh | bash</b></span>'; });
}
function step(n) {
  clearInterval(tick); stopLoad(); i = n;
  if (i >= STEPS.length) return done();
  var s = STEPS[i]; document.body.className = s.bg; $('big').innerHTML = '';
  if (ddc !== false) call('/bright?v=' + s.bright);
  if (s.load) startLoad();
  left = 6; label();
  tick = setInterval(function () { left--; if (left <= 0) step(i + 1); else label(); }, 1000);
}
function label() {
  var s = STEPS[i]; call('/status').then(function (t) { if (STEPS[i] === s) $('lab').textContent = s.name + (ddc === false && s.bright < 100 ? ' (turn brightness down by hand)' : '') + ' · ' + left + 's · ' + t; });
  $('lab').textContent = s.name + ' · ' + left + 's';
}
function startLoad() {
  call('/load?on=1'); cpuLoad(true);
  var c = $('c'); c.style.display = 'block'; c.width = innerWidth; c.height = innerHeight; c.style.opacity = '.04';     // almost invisible: the screen stays white
  gl = c.getContext('webgl'); if (!gl) return;
  var vs = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  var fs = 'precision highp float;uniform float t;void main(){vec2 u=gl_FragCoord.xy/400.;float a=0.;for(int k=0;k<120;k++){a+=sin(u.x*float(k)+t)*cos(u.y*float(k)-t);}gl_FragColor=vec4(vec3(fract(a)),1.);}';
  function sh(ty, src) { var s = gl.createShader(ty); gl.shaderSource(s, src); gl.compileShader(s); return s; }
  var pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr); gl.useProgram(pr);
  var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW);
  var loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  var tu = gl.getUniformLocation(pr, 't');
  (function f(ts) { gl.uniform1f(tu, ts / 1000); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); raf = requestAnimationFrame(f); })(0);
}
function stopLoad() { cancelAnimationFrame(raf); $('c').style.display = 'none'; call('/load?on=0'); cpuLoad(false); }
function done() {
  clearInterval(tick); stopLoad(); document.body.className = 'b'; if (ddc) call('/bright?v=100'); i = 99; $('lab').textContent = '';
  call('/status').then(function (t) {
    $('big').innerHTML = '<div style="color:#fff;font-size:36px">Test finished</div>' + (t ? '<div style="font-size:20px">' + t + '</div>' +
      '<div style="font-size:20px;color:#9ca3af">“Under-voltage: yes” means the Pi didn’t get enough power at some point.</div>' : '') +
      '<div style="color:#facc15">Touch to run it again' + (HELPER ? ' · closes by itself in 30 seconds' : '') + '</div>';
  });
  if (HELPER) tick = setTimeout(function () { call('/quit'); }, 30000);
}
document.addEventListener('pointerdown', function () {
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {});
  if (i === -1 || i === 99) { clearTimeout(tick); step(0); } else step(i + 1);
});
intro();
</script></body></html>
HTML

cat > "$DIR/server.py" <<'PY'
import http.server, subprocess, os, urllib.parse, signal
DIR = os.path.dirname(os.path.abspath(__file__)); load = None
def sh(*a):
    try: return subprocess.run(a, capture_output=True, text=True, timeout=8)
    except Exception as e: return None
def status():
    t = sh('vcgencmd', 'measure_temp'); th = sh('vcgencmd', 'get_throttled')
    temp = t.stdout.strip().replace('temp=', '') if t and t.returncode == 0 else '?'
    bits = int(th.stdout.strip().split('=')[1], 16) if th and th.returncode == 0 else 0
    return 'Temp %s · Under-voltage now: %s · Under-voltage since start-up: %s' % (temp, 'YES' if bits & 1 else 'no', 'YES' if bits & 0x10000 else 'no')
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=DIR, **k)
    def log_message(s, *a): pass
    def send(s, t):
        b = t.encode(); s.send_response(200); s.send_header('Content-Type', 'text/plain'); s.send_header('Content-Length', str(len(b))); s.end_headers(); s.wfile.write(b)
    def do_GET(s):
        global load
        u = urllib.parse.urlparse(s.path); q = urllib.parse.parse_qs(u.query)
        if u.path == '/bright':
            r = sh('ddcutil', '--noverify', '--sleep-multiplier', '0.3', 'setvcp', '10', q.get('v', ['100'])[0])
            return s.send('ok' if r and r.returncode == 0 else 'no')
        if u.path == '/load':
            if q.get('on', ['0'])[0] == '1' and not load:
                try: load = [subprocess.Popen(['stress-ng', '--cpu', '0', '--timeout', '60s'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)]
                except Exception:      # no stress-ng: a busy loop on every core instead
                    load = [subprocess.Popen(['timeout', '60', 'sh', '-c', 'while :; do :; done']) for _ in range(os.cpu_count() or 4)]
            elif q.get('on', ['0'])[0] == '0' and load:
                for x in load: x.terminate()
                load = None
            return s.send('ok')
        if u.path == '/status': return s.send(status())
        if u.path == '/quit':
            s.send('bye'); os.kill(os.getppid(), signal.SIGUSR1); return
        return super().do_GET()
http.server.ThreadingHTTPServer(('127.0.0.1', int(os.environ.get('PORT', '8798'))), H).serve_forever()
PY

echo "== Pausing the dashboard"
pkill -f "family-dashboard|hrkiosk|chromium.*houserunner" 2>/dev/null; sleep 1; pkill -f chromium 2>/dev/null; sleep 1
B=$(command -v chromium-browser || command -v chromium)
finish() {
  pkill -f "user-data-dir=$DIR/profile" 2>/dev/null; kill "$SRV" 2>/dev/null; pkill -f stress-ng 2>/dev/null; pkill -f "while :; do :; done" 2>/dev/null
  ddcutil setvcp 10 100 >/dev/null 2>&1
  echo "== Starting the dashboard again"
  if [ -x "$HOME/.local/bin/family-dashboard" ]; then (nohup "$HOME/.local/bin/family-dashboard" >/dev/null 2>&1 &); fi
  exit 0
}
trap finish USR1 INT TERM
PORT=$PORT python3 "$DIR/server.py" & SRV=$!
sleep 1
echo "== Test running on the screen – touch it to move on, or wait 6 seconds a screen"
"$B" --kiosk --noerrdialogs --disable-infobars --user-data-dir="$DIR/profile" --no-first-run --password-store=basic \
  --touch-events=enabled --enable-gpu-rasterization --ignore-gpu-blocklist "http://127.0.0.1:$PORT/" >/dev/null 2>&1 &
wait $!
finish
