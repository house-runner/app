#!/usr/bin/env python3
"""HouseRunner screen helper for a Raspberry Pi dashboard (Pi 4 / Pi 5).

The dashboard runs in a web browser, which can't change the screen's backlight or switch HDMI. This small helper can,
and the dashboard asks it to over http://127.0.0.1:8737 (only this Pi can reach it). It is installed and started by
houserunner.app/pi.sh.

  Day          the screen at this screen's own brightness (set in Status on the screen)
  Dim          backlight right down (brightness 0, over DDC/CI) – the Edge stays awake, so a touch wakes it
  Night        HDMI switched off (the screen goes into standby). Touch doesn't work in standby, so this is only used
               when a push button or a motion sensor is switched on – they wake the screen. Without either, Night dims.

Wake source (optional, chosen in Status on the screen): EITHER a push button OR a motion sensor, on GPIO12 and GPIO13 –
the same two pins as the Grove digital socket on a ReSpeaker 2-Mics pHAT, so it works with or without one.
  Push button     GPIO12 (pin 32) to GND (pin 34). Its ring light (3 V type): GPIO13 (pin 33) → 100 Ω → LED +, LED − → GND.
                  The ring lights while the screen is asleep, so the button is easy to find in the dark.
  Motion sensor   (PIR, e.g. AM312) output to GPIO12 (pin 32), − to GND (pin 34), + to 3.3 V: on the header, GPIO6
                  (pin 31) – switched on as a 3.3 V supply (an AM312 needs well under 1 mA); on a ReSpeaker, its Grove VCC.
  Direct on the header these are pins 31–34, so one 2×2 connector fits: 31 sensor +, 32 signal, 33 ring light, 34 GND.
Also, always: a push button on GPIO17 (pin 11, GND on pin 9 next to it) – the ReSpeaker's own button is wired there.
  A press always wakes the screen. Tick "Button on GPIO17" in Status so Night may switch the screen off.

Endpoints (all GET, JSON):  /status   /mode?m=on|dim|off   /set?brightness=10..100&wake=none|button|pir
                            /keep?url=..&code=..  /kept   – a copy of the screen's family connection, safe on the SD card
                            (the browser's own copy can be lost if the power goes before it has written it to disk)
"""
import json, os, re, subprocess, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

VERSION = '6'
PORT = 8737
SIGNAL_PIN, RING_PIN, SUPPLY_PIN = 12, 13, 6   # header pins 32, 33, 31 (GND 34) – GPIO12/13 = ReSpeaker Grove socket
B17_PIN = 17                                     # header pin 11 (GND 9) – the ReSpeaker's own button
CONF = os.path.expanduser('~/.config/houserunner/screen.json')
lock = threading.Lock()
state = {'mode': 'on', 'sensorAt': 0, 'ddc': None, 'output': None, 'sensors': False}
conf = {'brightness': None, 'wake': 'none', 'b17': False}


def load():
    try:
        with open(CONF) as f: conf.update(json.load(f))
    except Exception: pass
    if 'button' in conf or 'pir' in conf:                           # settings from helper versions 1–3
        conf['wake'] = 'button' if conf.get('button') else 'pir' if conf.get('pir') else 'none'
    if conf.get('wake') not in ('none', 'button', 'pir'): conf['wake'] = 'none'
    conf.pop('button', None); conf.pop('pir', None)


def save():
    os.makedirs(os.path.dirname(CONF), exist_ok=True)
    with open(CONF + '.tmp', 'w') as f:
        json.dump(conf, f); f.flush(); os.fsync(f.fileno())       # on the card now – a power cut can't lose it
    os.replace(CONF + '.tmp', CONF)
    try: os.chmod(CONF, 0o600)                                      # holds the family's access code: this user only
    except OSError: pass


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
    return state['sensors'] and (conf.get('wake') in ('button', 'pir') or bool(conf.get('b17')))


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
    """The push button's ring light: on while the screen is asleep, off otherwise (and off with a motion sensor)."""
    led = dev.get('ring')
    if led:
        try: led.value = 1 if ((conf.get('wake') == 'button' or conf.get('b17')) and conf.get('wake') != 'pir' and state['mode'] != 'on') else 0
        except Exception: pass


def sensor():
    state['sensorAt'] = int(time.time() * 1000)
    if state['mode'] != 'on': set_mode('on')


dev = {}


def start_sensors():
    """(Re)set GPIO12/13 (and GPIO6) for the chosen wake source."""
    for d in dev.values():
        try: d.close()
        except Exception: pass
    dev.clear()
    try:
        from gpiozero import Button, DigitalInputDevice, LED
    except Exception:
        state['sensors'] = False; return
    try:
        w = conf.get('wake')
        if w == 'button':
            dev['in'] = Button(SIGNAL_PIN, pull_up=True, bounce_time=0.05)
            dev['in'].when_pressed = sensor
        if w != 'pir':
            dev['ring'] = LED(RING_PIN)
        if w == 'pir':
            dev['supply'] = LED(SUPPLY_PIN); dev['supply'].on()          # 3.3 V for the sensor (header wiring)
            dev['in'] = DigitalInputDevice(SIGNAL_PIN, pull_up=False)
            dev['in'].when_activated = sensor
        try:                                                             # always listened to (if the pin is free)
            dev['b17'] = Button(B17_PIN, pull_up=True, bounce_time=0.05)
            dev['b17'].when_pressed = sensor
        except Exception: pass
        state['sensors'] = True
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
            w = q.get('wake') or ('button' if q.get('button') == '1' else 'pir' if q.get('pir') == '1' else None)
            if w in ('none', 'button', 'pir') and w != conf.get('wake'):
                conf['wake'] = w; save(); start_sensors()
            if 'b17' in q: conf['b17'] = q['b17'] in ('1', 'true', 'yes', 'on')
            save()
            if state['mode'] == 'on' and state['ddc'] and 'brightness' in q: ddc_set(normal())
            if state['mode'] == 'off' and not can_switch_off(): set_mode('dim')
            ring()
        elif u.path == '/keep':                                     # the dashboard's family connection
            if q.get('url', '').startswith('https://') and q.get('code') and (conf.get('url'), conf.get('code')) != (q['url'], q['code']):
                conf['url'], conf['code'] = q['url'], q['code']; save()
        elif u.path == '/forget':
            conf.pop('url', None); conf.pop('code', None); save()
        elif u.path == '/kept':
            self.head(); self.wfile.write(json.dumps({'ok': True, 'url': conf.get('url', ''), 'code': conf.get('code', '')}).encode()); return
        elif u.path != '/status':
            self.head(404); self.wfile.write(b'{"ok":false}'); return
        self.head()
        self.wfile.write(json.dumps({
            'ok': True, 'app': 'houserunner-screen', 'version': VERSION, 'mode': state['mode'],
            'ddc': bool(state['ddc']), 'brightness': normal(), 'wake': conf.get('wake'), 'button': conf.get('wake') == 'button', 'pir': conf.get('wake') == 'pir', 'b17': bool(conf.get('b17')),
            'sensors': state['sensors'], 'canOff': bool(can_switch_off()), 'sensorAt': state['sensorAt'],
            'pins': {'signal': SIGNAL_PIN, 'ring': RING_PIN, 'supply': SUPPLY_PIN, 'button17': B17_PIN}, 'output': state['output']}).encode())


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
