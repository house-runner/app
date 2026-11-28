#!/usr/bin/env python3
"""HouseRunner screen helper for a Raspberry Pi dashboard (Pi 4 / Pi 5).

The dashboard runs in a web browser, which can't change the screen's backlight or switch HDMI. This small helper can,
and the dashboard asks it to over http://127.0.0.1:8737 (only this Pi can reach it). It is installed and started by
houserunner.app/pi.sh.

  Day          the screen at this screen's own brightness (set in Status on the screen)
  Dim          backlight right down (brightness 0, over DDC/CI) – the Edge stays awake, so a touch wakes it
  Night        HDMI switched off (the screen goes into standby). Touch doesn't work in standby, so this is only used
               when a push button or a motion sensor is switched on – they wake the screen. Without either, Night dims.

Wake sources (optional, switched on in Status on the screen). All on header pins 1–8, so one 2×4 connector fits:
  pin 2  5V      motion sensor (PIR, e.g. AM312) +
  pin 3  GPIO2   push button's ring light + (through 100 Ω) – lit while the screen is asleep
  pin 5  GPIO3   push button (other side to GND)
  pin 6  GND     shared: push button, ring light −, motion sensor −
  pin 7  GPIO4   motion sensor output

Endpoints (all GET, JSON):  /status   /mode?m=on|dim|off   /set?brightness=10..100&button=0|1&pir=0|1
"""
import json, os, re, subprocess, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

VERSION = '3'
PORT = 8737
BUTTON_PIN, PIR_PIN, RING_PIN = 3, 4, 2   # header pins 5, 7, 3 – next to 5V (pin 2) and GND (pin 6)
CONF = os.path.expanduser('~/.config/houserunner/screen.json')
lock = threading.Lock()
state = {'mode': 'on', 'sensorAt': 0, 'ddc': None, 'output': None, 'sensors': False}
conf = {'brightness': None, 'button': False, 'pir': False}


def load():
    try:
        with open(CONF) as f: conf.update(json.load(f))
    except Exception: pass


def save():
    os.makedirs(os.path.dirname(CONF), exist_ok=True)
    with open(CONF + '.tmp', 'w') as f: json.dump(conf, f)
    os.replace(CONF + '.tmp', CONF)


def run(cmd, timeout=8):
    try: return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    except Exception: return None


# ------------------------------------------------------------------ backlight (DDC/CI) and HDMI
def ddc_get():
    r = run(['ddcutil', 'getvcp', '10', '--brief'])
    m = r and r.returncode == 0 and re.search(r'C\s+(\d+)\s+(\d+)', r.stdout)
    return int(m.group(1)) if m else None


def ddc_set(v):
    r = run(['ddcutil', 'setvcp', '10', str(int(v)), '--noverify'])
    return bool(r and r.returncode == 0)


def output():
    if state['output']: return state['output']
    r = run(['wlr-randr'])
    m = r and re.search(r'^(HDMI\S*)', r.stdout or '', re.M)
    state['output'] = m.group(1) if m else None
    return state['output']


def hdmi(on):
    o = output()
    if o: run(['wlr-randr', '--output', o, '--on' if on else '--off'])


def normal():
    b = conf.get('brightness')
    return int(b) if isinstance(b, (int, float)) and 0 <= b <= 100 else 80


def can_switch_off():
    return state['sensors'] and (conf.get('button') or conf.get('pir'))


def set_mode(m):
    """on / dim / off. 'off' falls back to 'dim' when nothing could wake the screen again."""
    with lock:
        if m == 'off' and not can_switch_off(): m = 'dim'
        was = state['mode']
        if m == was: return m
        if m == 'on':
            if was == 'off': hdmi(True); time.sleep(1.5)
            if state['ddc']: ddc_set(normal())
        elif m == 'dim':
            if was == 'off': hdmi(True); time.sleep(1.5)
            if state['ddc']: ddc_set(0)
        elif m == 'off':
            hdmi(False)
        state['mode'] = m
        ring()
        return m


# ------------------------------------------------------------------ push button and motion sensor
def ring():
    """The push button's ring light: on while the screen is asleep (and the button is switched on), off otherwise."""
    led = getattr(start_sensors, 'ring', None)
    if led:
        try: led.value = 1 if (conf.get('button') and state['mode'] != 'on') else 0
        except Exception: pass


def sensor(kind):
    if not conf.get(kind): return
    state['sensorAt'] = int(time.time() * 1000)
    if state['mode'] != 'on': set_mode('on')


def start_sensors():
    try:
        from gpiozero import Button, DigitalInputDevice, LED
    except Exception:
        return
    try:
        b = Button(BUTTON_PIN, pull_up=True, bounce_time=0.05)
        b.when_pressed = lambda: sensor('button')
        p = DigitalInputDevice(PIR_PIN, pull_up=False)
        p.when_activated = lambda: sensor('pir')
        start_sensors.keep = (b, p)
        state['sensors'] = True
        try: start_sensors.ring = LED(RING_PIN)
        except Exception: pass
        ring()
    except Exception:
        state['sensors'] = False


# ------------------------------------------------------------------ the little web server the dashboard talks to
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def head(self, code=200):
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', '*')
        self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.end_headers()

    def do_OPTIONS(self): self.head(204)

    def do_GET(self):
        u = urlparse(self.path); q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if u.path == '/mode':
            set_mode(q.get('m', 'on'))
        elif u.path == '/set':
            if 'brightness' in q:
                try: conf['brightness'] = max(10, min(100, int(float(q['brightness']))))
                except ValueError: pass
            for k in ('button', 'pir'):
                if k in q: conf[k] = q[k] in ('1', 'true', 'yes', 'on')
            save()
            if state['mode'] == 'on' and state['ddc'] and 'brightness' in q: ddc_set(normal())
            if state['mode'] == 'off' and not can_switch_off(): set_mode('dim')
            ring()
        elif u.path != '/status':
            self.head(404); self.wfile.write(b'{"ok":false}'); return
        self.head()
        self.wfile.write(json.dumps({
            'ok': True, 'app': 'houserunner-screen', 'version': VERSION, 'mode': state['mode'],
            'ddc': bool(state['ddc']), 'brightness': normal(), 'button': bool(conf.get('button')), 'pir': bool(conf.get('pir')),
            'sensors': state['sensors'], 'canOff': bool(can_switch_off()), 'sensorAt': state['sensorAt'],
            'pins': {'button': BUTTON_PIN, 'pir': PIR_PIN, 'ring': RING_PIN}, 'output': state['output']}).encode())


def main():
    load()
    # Back to normal at every start, so a crash or power cut can never leave the screen dark.
    hdmi(True)
    cur = ddc_get()
    state['ddc'] = cur is not None
    if state['ddc']:
        if conf.get('brightness') is None:
            conf['brightness'] = cur if cur and cur >= 10 else 80; save()
        ddc_set(normal())
    start_sensors()
    ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()


if __name__ == '__main__':
    main()
