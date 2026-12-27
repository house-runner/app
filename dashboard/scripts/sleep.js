/* Family Dashboard – sleep screen.
 * Three kinds of time:
 *   Day          – the screen stays on (outside the dimming hours, if any are set).
 *   Day (dims)   – after a set time with no touches the screen goes black, or black with a small dim clock. One touch
 *                  wakes it (that touch doesn't press anything underneath). With no dimming hours set this is all day.
 *   Night        – the screen sleeps unless someone touches it, and goes back to sleep 2 minutes after the last touch.
 * It never sleeps over a ringing timer, a pop-up being used, the keyboard or a voice command, and a timer going off wakes it.
 * Settings (Configurator → System → Display Sleep): minutes, Clock / Black, dimming hours, night hours.
 *
 * On a HouseRunner Raspberry Pi a small helper (houserunner.app/pi.sh installs it, http://127.0.0.1:8737) does the
 * hardware side: asleep in the day it turns the backlight right down (touch still wakes it); at night it switches the
 * screen off, if a push button or motion sensor is switched on to wake it. A press or movement also counts as a touch.
 * Each screen's own brightness and sensors are set in its Status (tap the version number).
 */
(function () {
    'use strict';
    var cfg = { minutes: 30, style: 'clock', nightFrom: '23:30', nightTo: '06:30', dimFrom: '', dimTo: '' };
    var NIGHT_IDLE = 2 * 60000;
    var lastTouch = Date.now(), asleep = false, kind = '', el = null, clockT = null;

    function mins(hm) { var p = String(hm || '').split(':'); return p.length === 2 ? (+p[0]) * 60 + (+p[1]) : -1; }
    function inRange(d, from, to) {
        var f = mins(from), t = mins(to); if (f < 0 || t < 0 || f === t) return false;
        var n = d.getHours() * 60 + d.getMinutes();
        return f < t ? (n >= f && n < t) : (n >= f || n < t);            // e.g. 23:30–06:30 crosses midnight
    }
    function isNight(d) { return inRange(d, cfg.nightFrom, cfg.nightTo); }
    /** Day (dims): no dimming hours set = dims all day (as before); otherwise only between them. */
    function dimTime(d) { return !(mins(cfg.dimFrom) >= 0 && mins(cfg.dimTo) >= 0 && cfg.dimFrom !== cfg.dimTo) || inRange(d, cfg.dimFrom, cfg.dimTo); }
    function busy() {
        return ['alarm', 'voice', 'osk', 'privacy'].some(function (id) { var e = document.getElementById(id); return e && (e.classList.contains('on') || id === 'privacy'); }) ||
            !!document.querySelector('#pop.on input:focus, #calDay.on .dl-confirm');
    }

    /* ------------------------------------------------------------ the Raspberry Pi screen helper (if there is one) */
    var HP = 'http://127.0.0.1:8737', helper = null, seenSensor = 0, hpBusy = false;
    function hp(path) {
        return fetch(HP + path, { cache: 'no-store' }).then(function (r) { return r.json(); })
            .then(function (s) { if (s && s.ok) { helper = s; if (!seenSensor) seenSensor = s.sensorAt || 0; } return s; });
    }
    function onPi() { return /Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent); }
    function findHelper() {
        if (!onPi() || helper) return;
        hp('/status').then(function (s) { if (asleep && s.mode === 'on') hpMode(hwFor(kind)); },   // e.g. the 4 am restart in the night
            function () { /* no helper */ });
    }
    function hpMode(m) { if (helper) hp('/mode?m=' + m).catch(function () { helper = null; }); }
    function pollHelper() {
        if (!helper || hpBusy) return;
        hpBusy = true;
        hp('/status').then(function (s) {
            hpBusy = false;
            if (s.sensorAt && s.sensorAt > seenSensor) {                    // push button or movement = someone's there
                seenSensor = s.sensorAt; lastTouch = Date.now();
                if (asleep) wake(); else if (s.mode !== 'on') hpMode('on');
            }
        }, function () { hpBusy = false; helper = null; });
    }
    /** What the screen hardware should do for this kind of sleep. Night switches off only if something can wake it. */
    function hwFor(k) { return k === 'night' && helper && helper.canOff ? 'off' : 'dim'; }

    function build() {
        el = document.createElement('div');
        el.id = 'sleep'; el.className = 'sleep';
        el.innerHTML = '<div class="sl-clock"><b class="sl-time"></b><span class="sl-date"></span></div>';
        document.body.appendChild(el);
        // A touch on the dark screen only wakes it (it doesn't also press what's underneath). Any kind of touch or click wakes it:
        // inside Corsair iCUE a touch can arrive as a click alone, with no "press" before it.
        ['pointerdown', 'pointerup', 'click', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'contextmenu', 'wheel'].forEach(function (t) {
            el.addEventListener(t, function (e) { e.preventDefault(); e.stopPropagation(); wake(); }, { capture: true, passive: false });
        });
    }
    function paintClock() {
        if (!el) return;
        var d = new Date();
        el.querySelector('.sl-time').textContent = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
        el.querySelector('.sl-date').textContent = d.toLocaleDateString(window.FDL ? FDL.lang() : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
        // Drift the clock slowly round the screen so nothing stays lit in one place all night.
        var m = d.getHours() * 60 + d.getMinutes(), c = el.querySelector('.sl-clock');
        c.style.left = (10 + (m * 7) % 70) + '%'; c.style.top = (18 + (m * 13) % 50) + '%';
    }
    function sleep(k) {
        k = k === 'night' ? 'night' : 'dim';
        if (asleep && kind === k) return;
        if (!el) build();
        asleep = true; kind = k;
        el.className = 'sleep on ' + (cfg.style === 'black' ? 'black' : 'clock');
        paintClock(); clearInterval(clockT); clockT = setInterval(paintClock, 20000);
        try { localStorage.setItem(KEEP, k); } catch (e) { /* ignore */ }
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        hpMode(hwFor(k));
    }
    function wake() {
        lastTouch = Date.now();
        if (!asleep) return;
        asleep = false; kind = ''; clearInterval(clockT);
        try { localStorage.removeItem(KEEP); } catch (e) { /* ignore */ }
        el.className = 'sleep waking';       // see-through for a moment, so the waking touch doesn't press a button underneath
        setTimeout(function () { if (!asleep) el.className = 'sleep'; }, 450);
        hpMode('on');
    }
    // Any touch, click or key counts as someone using the screen – and wakes it, however it reaches the page.
    ['pointerdown', 'pointerup', 'mousedown', 'click', 'touchstart', 'keydown', 'wheel'].forEach(function (t) {
        document.addEventListener(t, function () { if (asleep) wake(); else lastTouch = Date.now(); }, true);
    });

    /** Only the Corsair needs the dashboard's own sleep screen: a tablet sleeps with its side button, a computer with its own settings. */
    function wanted() { var F = window.FDFormat && FDFormat.get(); return !F || F.kind === 'wide'; }
    function tick() {
        var now = new Date(), idle = Date.now() - lastTouch, night = isNight(now);
        if (!wanted()) { if (asleep) wake(); return; }
        if (asleep) {
            if (document.getElementById('alarm') && document.getElementById('alarm').classList.contains('on')) { wake(); return; }   // the timer's going off
            if (night && kind === 'dim' && idle >= NIGHT_IDLE) sleep('night');     // dimmed in the evening, now it's night
            else if (!night && kind === 'night') {                                  // morning: Day (dims) stays dim, Day wakes up
                if (dimTime(now) && cfg.minutes > 0) sleep('dim'); else wake();
            }
            return;
        }
        if (busy()) return;
        if (night) { if (idle >= NIGHT_IDLE) sleep('night'); return; }
        if (dimTime(now) && cfg.minutes > 0 && idle >= cfg.minutes * 60000) sleep('dim');
    }
    setInterval(tick, 5000);
    setInterval(pollHelper, 2000);
    setInterval(findHelper, 60000); setTimeout(findHelper, 1500);
    // Asleep when the page reloaded (e.g. an automatic update in the night)? Stay asleep.
    var KEEP = 'familyDashboard.asleep';
    try {
        var was = localStorage.getItem(KEEP);
        if (was) { var go = function () { sleep(was === 'night' ? 'night' : 'dim'); }; if (document.body) go(); else document.addEventListener('DOMContentLoaded', go); }
    } catch (e) { /* ignore */ }

    window.FDSleep = {
        config: function (s) { if (s) { cfg = Object.assign(cfg, s); } },
        sleep: sleep, wake: wake, isAsleep: function () { return asleep; },
        /** The Raspberry Pi screen helper, for Status: null if there isn't one. */
        helper: function () { return helper; },
        helperSet: function (q) { return hp('/set?' + q); },
    };
})();
