/* Family Dashboard – XENEON EDGE
 * Start-up, talking to the Google Sheet, and the Boys page (points, tasks, morning to-dos, reminders).
 * Widget pages are in pages.js / widgets.js, the Calendar page in screens.js.
 * Data lives in a Google Sheet behind an Apps Script web app (see apps-script/Code.gs).
 */
(function () {
    'use strict';

    var POLL_MS = 60 * 1000;
    var ARM_MS = 3000;      // second tap must come within this window
    var UNDO_MS = 10000;    // how long the Undo button stays up
    var CACHE_KEY = 'familyDashboard.state.v1';

    var state = null;
    var cfg = { url: '', code: '' };
    var pollTimer = null;
    var armed = null;       // { key, timer }
    var busy = false;
    var undoId = null, toastTimer = null;

    var $ = function (id) { return document.getElementById(id); };
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function store(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
    function load(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }

    /* ---------------------------------------------------------- config */

    /**
     * Which family's Google Sheet this screen talks to. It arrives once in the screen link
     * (…/screen/#api=…&code=…, from the setup app or the start file), is kept on this device, and is then
     * removed from the address bar. Older start files put it in ?api=…&code=… – that still works.
     */
    var CFG_KEY = 'familyDashboard.cfg.v1';
    function fromLink(text) {
        var t = String(text || '').trim(), i = t.search(/[#?]/), out = {};
        if (i < 0) return out;
        t.slice(i + 1).split(/[&#?]/).forEach(function (kv) {
            var p = kv.split('='); if (p.length < 2) return;
            try { out[p[0]] = decodeURIComponent(p.slice(1).join('=').replace(/\+/g, ' ')); } catch (e) { /* skip */ }
        });
        return out;
    }
    function readConfig() {
        var link = fromLink(location.href), saved = {};
        try { saved = JSON.parse(load(CFG_KEY) || '{}') || {}; } catch (e) { saved = {}; }
        // Connected already on this address (the Configurator or Family Admin)? Then so is the dashboard – connect once.
        if (!saved.url) { try { var o = JSON.parse(load('fdapp.cfg.v1') || '{}') || {}; if (o.url && o.code) saved = { url: o.url, code: o.code }; } catch (e) { /* fine */ } }
        // A link that was mangled on the way (e.g. by an old start file) isn't used: the screen asks to be connected instead.
        if (saved.url && !/^https?:\/\/[^/]+\//.test(saved.url)) saved = {};
        if (link.api && link.code && /^https?:\/\/[^/]+\//.test(link.api)) {
            saved = { url: link.api, code: link.code };
            store(CFG_KEY, JSON.stringify(saved));
            if (/#/.test(location.href) && history.replaceState) history.replaceState(null, '', location.pathname + location.search.replace(/([?&])(api|code)=[^&]*/g, '$1').replace(/[?&]+$/, ''));
        }
        var url = (typeof apiUrl !== 'undefined' && apiUrl) || saved.url || '';
        var code = (typeof accessCode !== 'undefined' && accessCode) || saved.code || '';
        var changed = url !== cfg.url || code !== cfg.code;
        cfg.url = String(url).trim();
        cfg.code = String(code).trim();
        // Everything kept from last time belongs to one family: connected to a different one now, forget it before anything is drawn
        if (cfg.url && load('familyDashboard.cacheFor') !== cfg.url) {
            try {
                Object.keys(localStorage).forEach(function (k) {
                    if (k === CACHE_KEY || /^familyDashboard\.(layout|screen|pagedata|calBlock|cats|add)\./.test(k)) localStorage.removeItem(k);
                });
            } catch (e) { /* fine */ }
            state = null;
            store('familyDashboard.cacheFor', cfg.url);
        }
        piKeep();
        return changed;
    }
    /* On a HouseRunner Raspberry Pi, its screen helper (http://127.0.0.1:8737) keeps a copy of this connection on the SD card:
     * the browser's own copy can be lost if the power goes off before it has written it to disk. Not connected at start-up?
     * Take the helper's copy (once). */
    var HELPER = 'http://127.0.0.1:8737';
    function onPi() { return /Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent); }
    function piKeep() {
        if (!onPi()) return;
        if (cfg.url && cfg.code) {
            if (piKeep.sent === cfg.url + cfg.code) return; piKeep.sent = cfg.url + cfg.code;
            fetch(HELPER + '/keep?url=' + encodeURIComponent(cfg.url) + '&code=' + encodeURIComponent(cfg.code), { cache: 'no-store' }).catch(function () { /* no helper */ });
        } else if (!piKeep.asked) {
            piKeep.asked = true;
            var tried = false; try { tried = sessionStorage.getItem('hrKeptTried') === '1'; sessionStorage.setItem('hrKeptTried', '1'); } catch (e) { /* fine */ }
            if (tried) return;
            fetch(HELPER + '/kept', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (k) {
                if (k && k.url && k.code && /^https:\/\/[^/]+\//.test(k.url)) { store(CFG_KEY, JSON.stringify({ url: k.url, code: k.code })); location.replace(location.pathname); }
            }).catch(function () { /* no helper */ });
        }
    }

    /* ------------------------------------------------------------- api */

    function apiGet() {
        var u = cfg.url + (cfg.url.indexOf('?') >= 0 ? '&' : '?') +
            'action=state&code=' + encodeURIComponent(cfg.code) + '&t=' + Date.now();
        return fetchJson(u, { method: 'GET' });
    }
    function apiPost(body) {
        body.code = cfg.code;
        // text/plain keeps this a "simple" request – no CORS preflight, which Apps Script can't answer.
        return fetchJson(cfg.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
    }
    function fetchJson(url, opts) {
        var ctl = new AbortController();
        var t = setTimeout(function () { ctl.abort(); }, opts.timeout || 20000);
        opts.signal = ctl.signal; opts.cache = 'no-store'; opts.redirect = 'follow';
        return fetch(url, opts).then(function (r) {
            if (!r.ok) throw new Error('Server said ' + r.status);
            return r.text().then(function (txt) {
                try { return JSON.parse(txt); } catch (e) { throw new Error('The Google script sent back an error page instead of data – it may need approving again (in the Sheet: Extensions → Apps Script → Run setup)'); }
            });
        }, function (e) {
            if (e && e.name === 'AbortError') throw new Error('No answer from the Google script for 20 seconds');
            if (navigator.onLine === false) throw new Error('This PC is offline – check its Wi-Fi or network cable');
            // A Google error page (e.g. "authorisation required", or Google having a problem) has no CORS headers, so the browser
            // just says "Failed to fetch". Ask again without needing the headers: if that gets through, Google is answering –
            // just not with data; if it doesn't, this PC can't reach Google at all.
            var c2 = new AbortController(), t2 = setTimeout(function () { c2.abort(); }, 10000);
            return fetch(url, { method: 'GET', mode: 'no-cors', cache: 'no-store', signal: c2.signal }).then(function () {
                throw new Error('Google answered, but with an error instead of data – the Google script may have stopped or need approving again. Open Family Admin on your phone: if it works there, it’s this PC (try restarting the browser)');
            }, function () {
                throw new Error('This PC can’t reach Google at all – check its internet connection (other websites, Wi-Fi), or restart the PC');
            }).finally(function () { clearTimeout(t2); });
        }).then(function (d) {
            // The dashboard has moved to a new Sheet ("Start afresh"): remember the new address and ask again there.
            if (d && d.moved && /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(d.moved) && url.indexOf(cfg.url) === 0 && !opts.moved) {
                var old = cfg.url; cfg.url = d.moved;
                store(CFG_KEY, JSON.stringify({ url: cfg.url, code: cfg.code }));
                opts.moved = true;
                return fetchJson(d.moved + url.slice(old.length), opts);
            }
            if (d && d.ok === false) throw new Error(d.error || 'Request failed');
            return d;
        }).finally(function () { clearTimeout(t); });
    }

    // Shared with screens.js (Home and Calendar screens).
    window.FDApi = {
        ready: function () { return !!(cfg.url && cfg.code); },
        config: function () { return { url: cfg.url, code: cfg.code }; },
        /** Connect this display with a pasted screen/setup link. */
        connect: function (text) {
            var l = fromLink(text);
            if (!l.api || !l.code) return false;
            store(CFG_KEY, JSON.stringify({ url: l.api, code: l.code }));
            location.replace(location.pathname);
            return true;
        },
        forget: function () {
            try { localStorage.removeItem(CFG_KEY); } catch (e) { /* ignore */ }
            var go = function () { location.replace(location.pathname); };
            if (onPi()) fetch(HELPER + '/forget', { cache: 'no-store' }).then(go, go); else go();      // the Pi's copy too
        },
        get: function (action, params, timeout) {
            var q = 'action=' + encodeURIComponent(action) + '&code=' + encodeURIComponent(cfg.code) + '&t=' + Date.now();
            Object.keys(params || {}).forEach(function (k) { q += '&' + k + '=' + encodeURIComponent(params[k]); });
            return fetchJson(cfg.url + (cfg.url.indexOf('?') >= 0 ? '&' : '?') + q, { method: 'GET', timeout: timeout });
        },
        post: function (body) { return apiPost(body); },
        sync: function (kind, msg) { setSync(kind, msg); },
        /** onUndo: a function – shows an Undo button (for UNDO_MS) that calls it. */
        toast: function (text, bad, onUndo) { showToast(text, typeof onUndo === 'function' ? onUndo : null, bad); },
        esc: esc, store: store, load: load,
    };
    function screens() { return window.FDScreens || {}; }
    var boysPart = 0, boysParts = 1;
    /** Which children are on screen "part" of "parts": shared out evenly (5 over 2 screens = 3 + 2). */
    function boysRange(n, part, parts) {
        parts = parts || boysParts || 1; part = Math.min(part || 0, parts - 1);
        var base = Math.floor(n / parts), extra = n % parts, start = part * base + Math.min(part, extra);
        return [start, start + base + (part < extra ? 1 : 0)];
    }
    window.FDBoys = { paint: function () { paintChildren(); }, click: function (e) { onBoysClick(e); }, onShow: function (part, parts) { boysPart = part || 0; boysParts = parts || 1; renderBoys(); if (!busy) refresh(); }, range: boysRange,
        state: function () { return state; }, refresh: function () { return refresh(); } };

    /* ---------------------------------------------------------- refresh */

    function refresh() {
        if (!cfg.url || !cfg.code) { setSync('off'); renderBoys(); return Promise.resolve(); }
        setSync('busy');
        return apiGet().then(function (d) {
            setState(d); setSync('ok');
        }).catch(function (e) {
            setSync('err', e.message);
            renderBoys();
        });
    }
    function setState(d) {
        state = d;
        store(CACHE_KEY, JSON.stringify({ at: Date.now(), state: d }));
        renderBoys();
    }
    function startPolling() {
        clearInterval(pollTimer);
        pollTimer = setInterval(function () { if (!busy) refresh(); }, POLL_MS);
    }
    var lastSyncError = '';
    function setSync(kind, msg) {
        if (window.FDHealth) window.FDHealth.sync(kind, msg); else $('sync').className = 'sync ' + kind;
        lastSyncError = kind === 'err' ? (msg || 'Offline') : '';
    }

    /* ----------------------------------------------------------- boys */

    function renderBoys() {
        var grid = $('boysGrid'), msg = $('boysMsg');
        if (!cfg.url || !cfg.code) {
            grid.innerHTML = '';
            msg.innerHTML = '<b>Not connected yet.</b><br>In iCUE, open this widget’s settings and paste the web app URL and access code from your Google Sheet.';
            msg.style.display = 'flex';
            paintChildren();
            return;
        }
        if (!state) {
            grid.innerHTML = '';
            msg.innerHTML = lastSyncError ? '<b>Can’t reach the Google Sheet.</b><br>' + esc(lastSyncError) : 'Loading…';
            msg.style.display = 'flex';
            paintChildren();
            return;
        }
        msg.style.display = 'none';
        var s = state, target = s.cashIn.points;
        // 1–3 children share one screen; 4–6 are split over two (4 → 2+2, 5 → 3+2, 6 → 3+3).
        var rng = boysRange(s.boys.length, boysPart);
        grid.style.gridTemplateColumns = 'repeat(' + Math.max(rng[1] - rng[0], 1) + ', minmax(0, 1fr))';
        grid.innerHTML = s.boys.map(function (b, bi) { return bi < rng[0] || bi >= rng[1] ? '' : boyCard(b, bi, s); }).join('');
        paintChildren();
        if (panel) renderPanel();
    }
    /** Child widgets (on any widget page): each shows one child's card, found by name. */
    function isEvening(s) {
        var d = new Date(), hm = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2), at = String((s && s.remindersFrom) || '17:00');
        if (at.length === 4) at = '0' + at;
        return hm >= at;
    }
    /** The Reminders widget: every child's reminders together. */
    function paintReminders() {
        Array.prototype.forEach.call(document.querySelectorAll('.kidrem-slot'), function (el) {
            var s = state, full = el.getAttribute('data-full') === '1';
            if (!cfg.url || !cfg.code) { el.innerHTML = '<div class="child-msg">Not connected yet.</div>'; return; }
            if (!s) { el.innerHTML = '<div class="child-msg">' + (lastSyncError ? 'Can’t reach the Google Sheet.' : 'Loading…') + '</div>'; return; }
            var evening = isEvening(s);
            var day = function (label, key, cls) {
                var all = (s.everyone || {})[key] || [];
                var chips = function (list) { return '<span class="kr-chips">' + (list.length ? list.map(function (r) { return '<span class="chip">' + esc(r) + '</span>'; }).join('') : '<span class="kr-none">–</span>') + '</span>'; };
                // "Everyone" first, then each child in Rewards (without the Everyone ones again), then anyone else with something today
                var rows = (all.length ? '<div class="kr-row" style="--c:#c08457"><span class="kr-name"><span class="dot"></span>Everyone</span>' + chips(all) + '</div>' : '') +
                    s.boys.map(function (b, bi) {
                        var list = (b[key] || []).filter(function (r) { return all.indexOf(r) < 0; });
                        return '<button class="kr-row" data-act="panel" data-sec="rem" data-boy="' + bi + '" style="--c:' + esc(b.colour) + '"><span class="kr-name"><span class="dot"></span>' + esc(b.name) + '</span>' + chips(list) + '</button>';
                    }).join('') +
                    (s.others || []).filter(function (o) { return (o[key] || []).length; }).map(function (o) {
                        return '<div class="kr-row" style="--c:' + esc(o.colour || '#888') + '"><span class="kr-name"><span class="dot"></span>' + esc(o.name) + '</span>' + chips(o[key]) + '</div>';
                    }).join('');
                if (!all.length && !s.boys.concat(s.others || []).some(function (b) { return (b[key] || []).length; })) rows = '<div class="kr-none">Nothing to remember ' + label.toLowerCase() + '</div>';
                return '<div class="kr-day ' + cls + '"><h4>' + label + '</h4>' + rows + '</div>';
            };
            el.innerHTML = '<div class="kr-head"><h3>' + esc(el.getAttribute('data-title') || 'Reminders') + '</h3></div>' +
                (!s.boys.length && !(s.others || []).length ? '<div class="empty">No one in the family yet.</div>'
                    : evening ? day('Tomorrow', 'remindersTomorrow', 'now')
                    : day('Today', 'reminders', 'now') + (full ? day('Tomorrow', 'remindersTomorrow', 'next') : ''));
        });
    }
    function paintChildren() {
        paintReminders();
        paintHomework();
        Array.prototype.forEach.call(document.querySelectorAll('.child-slot'), function (el) {
            var name = el.getAttribute('data-child') || '', s = state;
            if (!cfg.url || !cfg.code) { el.innerHTML = '<div class="child-msg">Not connected yet.</div>'; return; }
            if (!s) { el.innerHTML = '<div class="child-msg">' + (lastSyncError ? 'Can’t reach the Google Sheet.<br>' + esc(lastSyncError) : 'Loading…') + '</div>'; return; }
            var bi = -1;
            s.boys.forEach(function (b, i) { if (bi < 0 && String(b.name).toLowerCase() === name.toLowerCase()) bi = i; });
            if (bi < 0 && !name && s.boys.length) bi = 0;
            var old = el.querySelector('.boy-body'), top = old ? old.scrollTop : 0;      // keep where it was scrolled to
            el.innerHTML = bi < 0 ? '<div class="child-msg"><b>' + esc(name || 'No child picked') + '</b><br>isn’t on the points list – pick a child in this widget’s settings.</div>' : boyCard(s.boys[bi], bi, s, true);
            var nb = el.querySelector('.boy-body'); if (nb && top) nb.scrollTop = top;
        });
    }
    /* ---------------------------------------------- Child's Homework: time target, timer, homework tasks */
    var HW_DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    function paintHomework() {
        Array.prototype.forEach.call(document.querySelectorAll('.hw-slot'), function (el) {
            var name = el.getAttribute('data-child') || '', s = state;
            if (!cfg.url || !cfg.code) { el.innerHTML = '<div class="child-msg">Not connected yet.</div>'; return; }
            if (!s) { el.innerHTML = '<div class="child-msg">' + (lastSyncError ? 'Can’t reach the Google Sheet.<br>' + esc(lastSyncError) : 'Loading…') + '</div>'; return; }
            var bi = -1;
            s.boys.forEach(function (b, i) { if (bi < 0 && String(b.name).toLowerCase() === name.toLowerCase()) bi = i; });
            if (bi < 0 && !name && s.boys.length) bi = 0;
            var old = el.querySelector('.boy-body'), top = old ? old.scrollTop : 0;
            el.innerHTML = bi < 0 ? '<div class="child-msg"><b>' + esc(name || 'No child picked') + '</b><br>isn’t in the reward system – pick a child in this widget’s settings.</div>' : hwCard(s.boys[bi], bi);
            var nb = el.querySelector('.boy-body'); if (nb && top) nb.scrollTop = top;
            hwTick();
        });
    }
    /** "due Thu", "due today", "overdue" – from a yyyy-mm-dd date. */
    function hwDue(ds) {
        if (!ds) return '';
        var d = new Date(ds + 'T12:00:00'), t = new Date(); t.setHours(12, 0, 0, 0);
        var n = Math.round((d - t) / 864e5);
        var txt = n < 0 ? 'overdue' : n === 0 ? 'due today' : n === 1 ? 'due tomorrow' : n < 7 ? 'due ' + HW_DAY[d.getDay()] : 'due ' + d.getDate() + '/' + (d.getMonth() + 1);
        return '<span class="hw-due' + (n <= 0 ? ' soon' : '') + '">' + txt + '</span>';
    }
    function hwCard(b, bi) {
        var h = b.homework || {}, t = h.target, run = h.running > 0, tasks = h.tasks || [];
        var when = t ? (t.per === 'week' ? 'this week' : 'today') : '';
        var top = t && (t.per === 'week' || t.today)
            ? '<div class="hw-big"><span class="num hw-mins" data-base="' + (h.minutes || 0) + '" data-start="' + (run ? h.running : 0) + '">' + (h.minutes || 0) + '</span>' +
                '<span class="lbl">of ' + t.minutes + ' min ' + when + '</span></div>' +
              '<div class="bar"><span class="hw-bar" data-goal="' + t.minutes + '" style="width:' + Math.min(100, (h.minutes || 0) / t.minutes * 100) + '%"></span></div>' +
              '<div class="bar-lbl hw-left" data-goal="' + t.minutes + '"></div>'
            : '<div class="hw-none">' + (t ? 'No homework time set for today.' : 'No homework time target set.') + '</div>';
        var btn = run
            ? '<button class="hw-go stop" data-act="hwstop" data-boy="' + bi + '">⏹ Stop <span class="hw-run" data-start="' + h.running + '"' +
                (t && (t.per === 'week' || t.today) ? ' data-left="' + Math.max(0, (t.minutes - (h.minutes || 0)) * 60) + '"' : '') + '>0:00</span></button>'
            : '<button class="hw-go" data-act="hwstart" data-boy="' + bi + '">▶ Start homework</button>';
        var list = tasks.length ? tasks.map(function (x) {
            return '<button class="todo' + (x.done ? ' done' : '') + '" data-act="hwtask" data-boy="' + bi + '" data-id="' + esc(x.id) + '"><span class="box"></span><span>' + esc(x.text) + '</span>' + (x.done ? '' : hwDue(x.due)) + '</button>';
        }).join('') : '<div class="empty">No homework tasks 🎉</div>';
        return '<article class="boy compact hw" style="--c:' + esc(b.colour) + '">' +
            '<header class="boy-head"><span class="dot"></span><h2>' + esc(b.name) + '</h2><span class="hw-tag">📚 Homework</span></header>' +
            '<div class="boy-body">' +
                '<div class="hw-top">' + top + btn + '</div>' +
                '<h3>Homework tasks</h3><div class="todos">' + list + '</div>' +
            '</div></article>';
    }
    /** The running timer and the minutes count up live, between the Sheet's updates. */
    function hwTick() {
        var now = Date.now();
        Array.prototype.forEach.call(document.querySelectorAll('.hw-run'), function (e) {
            var sec = Math.max(0, Math.floor((now - Number(e.getAttribute('data-start'))) / 1000)), left = e.getAttribute('data-left');
            var clock = function (x) { return (x >= 3600 ? Math.floor(x / 3600) + ':' + ('0' + Math.floor(x % 3600 / 60)).slice(-2) : Math.floor(x / 60)) + ':' + ('0' + x % 60).slice(-2); };
            // With a target: counts down what's left of it; without one, counts up the time so far
            if (left !== null) { var l = Number(left) - sec; e.textContent = l > 0 ? clock(l) + ' to go' : '✅ target done'; }
            else e.textContent = clock(Math.min(sec, 4 * 3600));
        });
        Array.prototype.forEach.call(document.querySelectorAll('.hw-mins'), function (e) {
            var st = Number(e.getAttribute('data-start')), m = Number(e.getAttribute('data-base')) + (st ? Math.min(240, (now - st) / 6e4) : 0);
            e.textContent = Math.floor(m);
            var card = e.closest('.hw'), bar = card && card.querySelector('.hw-bar'), left = card && card.querySelector('.hw-left');
            var goal = bar ? Number(bar.getAttribute('data-goal')) : 0;
            if (bar) bar.style.width = Math.min(100, m / goal * 100) + '%';
            if (left) { left.textContent = m >= goal ? '✅ Target done – well done!' : Math.ceil(goal - m) + ' min to go'; card.classList.toggle('hw-met', m >= goal); }
        });
    }
    setInterval(function () { if (document.querySelector('.hw-run, .hw-mins')) hwTick(); }, 1000);
    function boyCard(b, bi, s, compact) {     // compact: the child widget (a quarter of the screen) – two tasks, not three
        var target = s.cashIn.points;
        {
            var pct = Math.max(0, Math.min(100, (b.balance / target) * 100));
            var canCash = b.balance >= target;
            var shownTasks = b.tasks;
            var tasks = shownTasks.length ? shownTasks.map(function (t) { return taskBtn(bi, t); }).join('') : '<div class="empty">No tasks waiting 🎉</div>';
            var nTasks = b.openTaskCount || b.tasks.length;
            // Only 3 to-dos fit: show what's still to do first, then the rest as "+2 more".
            var order = b.todos.map(function (t, ti) { return ti; }).sort(function (x, y) { return (b.todos[x].done - b.todos[y].done) || (x - y); });
            var showN = order.length > 3 ? 2 : order.length;
            var todos = b.todos.length ? order.slice(0, showN).map(function (ti) {
                var t = b.todos[ti];
                return '<button class="todo' + (t.done ? ' done' : '') + '" data-act="todo" data-boy="' + bi + '" data-i="' + ti + '">' +
                    '<span class="box"></span><span>' + esc(t.item) + (t.weekly ? ' <small class="wk">this week</small>' : '') + '</span></button>';
            }).join('') + (order.length > showN ? '<button class="todo-more" data-act="panel" data-sec="todos" data-boy="' + bi + '">+' + (order.length - showN) + ' more \u2013 ' +
                order.slice(showN).filter(function (ti) { return !b.todos[ti].done; }).length + ' still to do</button>' : '')
                : '<div class="empty">Nothing this morning</div>';
            // Before the switch time (5pm unless set in Reward rules): today's reminders in yellow, tomorrow's in outline. After it: just tomorrow's, in yellow.
            var evening = isEvening(s);
            // Show at most `max` chips per day; the rest become "+2".
            var group = function (label, list, cls, max) {
                if (!list.length) return '';
                var shown = list.slice(0, max).map(function (r) { return '<span class="chip">' + esc(r) + '</span>'; }).join('');
                if (list.length > max) shown += '<span class="chip more">+' + (list.length - max) + '</span>';
                return '<span class="rem-grp ' + cls + '"><em>' + label + '</em>' + shown + '</span>';
            };
            var tday = b.reminders || [], tmr = b.remindersTomorrow || [];
            var rem = evening ? group('Tomorrow', tmr, 'now', 3)
                : group('Today', tday, 'now', 2) + group('Tomorrow', tmr, 'next', tday.length >= 2 ? 0 : tday.length === 1 ? 1 : 2);
            if (!rem) rem = '<span class="rem-none">No reminders</span>';
            // Points buttons: −20 takes points away (penalty), +10 gives them (credit)
            var pens = (s.pointButtons || s.penalties.map(function (p) { return -p; })).map(function (p) {
                var key = 'pen:' + bi + ':' + p;
                return '<button class="pen' + (p > 0 ? ' credit' : '') + (isArmed(key) ? ' armed' : '') + '" data-act="pen" data-boy="' + bi + '" data-p="' + p + '">' + (isArmed(key) ? 'Sure?' : (p > 0 ? '+' + p : '−' + -p)) + '</button>';
            }).join('');
            var stmt = b.statement.slice(0, 3).map(function (l) {
                return '<div class="st-row"><span class="st-text">' + esc(l.text) + '</span><span class="st-pts ' + (l.points < 0 ? 'neg' : 'pos') + '">' +
                    (l.points > 0 ? '+' : '') + l.points + '</span></div>';
            }).join('') || '<div class="empty">No points yet</div>';
            var cashKey = 'cash:' + bi;
            var cashBtn = '<button class="cash' + (canCash ? ' ready' : '') + (isArmed(cashKey) ? ' armed' : '') + '" data-act="cash" data-boy="' + bi + '"' + (canCash ? '' : ' disabled') + '>' +
                (isArmed(cashKey) ? 'Tap again: cash ' + target + ' for £' + s.cashIn.value : 'Cash in £' + s.cashIn.value) + '</button>';
            var tasksHead = '<h3>Next tasks' + (nTasks > shownTasks.length ? '<button class="more-btn" data-act="panel" data-sec="tasks" data-boy="' + bi + '" title="All ' + nTasks + ' tasks">\u203a\u203a\u203a</button>' : '') + '</h3>';
            var todoHead = '<h3>To-dos' + (order.length > showN ? '<button class="more-btn" data-act="panel" data-sec="todos" data-boy="' + bi + '" title="All ' + order.length + ' to-dos">\u203a\u203a\u203a</button>' : '') + '</h3>';
            if (compact) {     // the child widget: the at-a-glance things first, in one column that scrolls if it needs to
                return '<article class="boy compact" style="--c:' + esc(b.colour) + '">' +
                    '<header class="boy-head"><span class="dot"></span><h2>' + esc(b.name) + '</h2></header>' +
                    (s.showReminders === false ? '' : '<div class="chips rem-row">' + rem + '<button class="more-btn wk" data-act="panel" data-sec="rem" data-boy="' + bi + '" title="Reminders for the week">\u203a\u203a\u203a</button></div>') +
                    '<div class="boy-body">' +
                        '<div class="cb-top"><div class="score"><span class="num">' + b.balance + '</span><span class="lbl">points</span></div>' + cashBtn + '</div>' +
                        tasksHead + '<div class="tasks">' + tasks + '</div>' +
                        todoHead + '<div class="todos">' + todos + '</div>' +
                        '<div class="cb-bottom"><div class="bar"><span style="width:' + pct + '%"></span></div>' +
                            '<div class="bar-lbl">' + (canCash ? 'Ready to cash in!' : (target - b.balance) + ' more for £' + s.cashIn.value) + '</div>' +
                            '<div class="pens">' + pens + '</div></div>' +
                    '</div>' +
                '</article>';
            }
            return '<article class="boy" style="--c:' + esc(b.colour) + '">' +
                '<header class="boy-head"><span class="dot"></span><h2>' + esc(b.name) + '</h2></header>' +
                (s.showReminders === false ? '' : '<div class="chips rem-row">' + rem + '<button class="more-btn wk" data-act="panel" data-sec="rem" data-boy="' + bi + '" title="Reminders for the week">\u203a\u203a\u203a</button></div>') +
                '<div class="boy-body">' +
                    '<div class="col-left">' +
                        '<div class="score"><span class="num">' + b.balance + '</span><span class="lbl">points</span></div>' +
                        '<div class="bar"><span style="width:' + pct + '%"></span></div>' +
                        '<div class="bar-lbl">' + (canCash ? 'Ready to cash in!' : (target - b.balance) + ' more for £' + s.cashIn.value) + '</div>' +
                        '<button class="cash' + (canCash ? ' ready' : '') + (isArmed(cashKey) ? ' armed' : '') + '" data-act="cash" data-boy="' + bi + '"' + (canCash ? '' : ' disabled') + '>' +
                            (isArmed(cashKey) ? 'Tap again: cash ' + target + ' for £' + s.cashIn.value : 'Cash in £' + s.cashIn.value) + '</button>' +
                        '<div class="pens">' + pens + '</div>' +
                        '<div class="stmt">' + stmt + '</div>' +
                    '</div>' +
                    '<div class="col-right">' +
                        '<h3>Next tasks' + (nTasks > shownTasks.length ? '<button class="more-btn" data-act="panel" data-sec="tasks" data-boy="' + bi + '" title="All ' + nTasks + ' tasks">\u203a\u203a\u203a</button>' : '') + '</h3>' +
                        '<div class="tasks">' + tasks + '</div>' +
                        '<h3>To-dos' + (order.length > showN ? '<button class="more-btn" data-act="panel" data-sec="todos" data-boy="' + bi + '" title="All ' + order.length + ' to-dos">\u203a\u203a\u203a</button>' : '') + '</h3>' +
                        '<div class="todos">' + todos + '</div>' +
                    '</div>' +
                '</div>' +
            '</article>';
        }
    }

    function taskBtn(bi, t) {
        var key = 'task:' + bi + ':' + t.id;
        return '<button class="task' + (isArmed(key) ? ' armed' : '') + '" data-act="task" data-boy="' + bi + '" data-id="' + esc(t.id) + '">' +
            '<span class="tick"></span><span class="t-text">' + (isArmed(key) ? 'Tap again to confirm' : esc(t.text)) + '</span>' +
            '<span class="t-pts">+' + t.points + '</span></button>';
    }

    /* ---------------------------------------------- "see everything" panel for one boy */

    var panel = null, panelTimer = null;     // { bi, sec }
    var PDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var PMON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    function openPanel(bi, sec) { panel = { bi: bi, sec: sec, scrolled: false }; renderPanel(); poke(); }
    function closePanel() { panel = null; clearTimeout(panelTimer); $('boyPanel').classList.remove('on'); }
    function poke() { clearTimeout(panelTimer); panelTimer = setTimeout(closePanel, 60000); }   // closes itself after a minute
    function renderPanel() {
        var el = $('boyPanel');
        if (!panel || !state || !state.boys[panel.bi]) { el.classList.remove('on'); return; }
        var b = state.boys[panel.bi], bi = panel.bi;
        var keep = {};
        Array.prototype.forEach.call(el.querySelectorAll('.bp-col'), function (c) { keep[c.getAttribute('data-sec')] = c.scrollTop; });
        var todayStr = state.today, tomorrowStr = state.tomorrow;
        var week = (b.reminderWeek || []).map(function (d) {
            var p = d.date.split('-'), dt = new Date(+p[0], +p[1] - 1, +p[2]);
            var label = d.date === todayStr ? 'Today' : d.date === tomorrowStr ? 'Tomorrow' : PDAY[dt.getDay()];
            return '<div class="bp-day"><b>' + label + '</b><span>' + FDL.dm(dt.getDate(), dt.getMonth()) + '</span><div class="bp-chips">' +
                d.items.map(function (r) { return '<span class="chip">' + esc(r) + '</span>'; }).join('') + '</div></div>';
        }).join('') || '<div class="empty">No reminders this week</div>';
        var all = (b.allTasks || b.tasks);
        var tasks = all.length ? all.map(function (t) { return taskBtn(bi, t); }).join('') : '<div class="empty">No tasks waiting</div>';
        var todos = b.todos.length ? b.todos.map(function (t, ti) {
            return '<button class="todo' + (t.done ? ' done' : '') + '" data-act="todo" data-boy="' + bi + '" data-i="' + ti + '"><span class="box"></span><span>' + esc(t.item) + '</span></button>';
        }).join('') : '<div class="empty">Nothing this morning</div>';
        el.style.setProperty('--c', b.colour || '#3fa9f5');
        el.innerHTML = '<div class="bp-card"><header><span class="dot"></span><h2>' + esc(b.name) + '</h2><span class="bp-pts">' + b.balance + ' points</span>' +
            '<button class="bp-close" data-close>\u2715 Close</button></header><div class="bp-cols">' +
            '<section class="bp-col' + (panel.sec === 'rem' ? ' focus' : '') + '" data-sec="rem"><h3>Reminders \u2013 next 7 days</h3>' + week + '</section>' +
            '<section class="bp-col' + (panel.sec === 'tasks' ? ' focus' : '') + '" data-sec="tasks"><h3>All tasks (' + all.length + ')</h3><div class="tasks">' + tasks + '</div></section>' +
            '<section class="bp-col' + (panel.sec === 'todos' ? ' focus' : '') + '" data-sec="todos"><h3>To-dos (' + b.todos.filter(function (t) { return !t.done; }).length + ' to do)</h3><div class="todos">' + todos + '</div></section>' +
            '</div></div>';
        Array.prototype.forEach.call(el.querySelectorAll('.bp-col'), function (c) { var k = c.getAttribute('data-sec'); if (keep[k]) c.scrollTop = keep[k]; });
        el.classList.add('on');
    }

    function isArmed(key) { return armed && armed.key === key; }
    function arm(key) {
        if (armed) clearTimeout(armed.timer);
        armed = { key: key, timer: setTimeout(function () { armed = null; renderBoys(); }, ARM_MS) };
        renderBoys();
    }
    function disarm() { if (armed) { clearTimeout(armed.timer); armed = null; } }

    function onBoysClick(e) {
        var btn = e.target.closest('button[data-act]');
        if (!btn || btn.disabled || busy || !state) return;
        var bi = Number(btn.getAttribute('data-boy'));
        var boy = state.boys[bi]; if (!boy) return;
        var act = btn.getAttribute('data-act');
        if (act === 'panel') { openPanel(bi, btn.getAttribute('data-sec')); return; }

        if (act === 'hwstart' || act === 'hwstop') {
            var hw = boy.homework || (boy.homework = {});
            if (act === 'hwstart') hw.running = Date.now();
            else { hw.minutes = (hw.minutes || 0) + Math.min(240, (Date.now() - (hw.running || Date.now())) / 6e4); hw.running = 0; }
            paintHomework();                                      // optimistic
            send({ action: act === 'hwstart' ? 'hwStart' : 'hwStop', boy: boy.name }, act === 'hwstart' ? 'Homework timer started' : 'Homework time saved');
            return;
        }
        if (act === 'hwtask') {
            var hid = btn.getAttribute('data-id'), ht = ((boy.homework || {}).tasks || []).filter(function (x) { return x.id === hid; })[0];
            if (!ht) return;
            ht.done = !ht.done; paintHomework();                  // optimistic
            send({ action: 'hwTask', boy: boy.name, id: hid, done: ht.done }, null);
            return;
        }
        if (act === 'todo') {
            var t = boy.todos[Number(btn.getAttribute('data-i'))];
            t.done = !t.done; renderBoys();                       // optimistic
            send({ action: 'todo', boy: boy.name, item: t.item, done: t.done }, null);
            return;
        }
        var key, body, label;
        if (act === 'task') {
            var id = btn.getAttribute('data-id');
            var task = (boy.allTasks || boy.tasks).filter(function (x) { return x.id === id; })[0];
            key = 'task:' + bi + ':' + id;
            body = { action: 'complete', boy: boy.name, taskId: id };
            label = boy.name + ': +' + task.points + ' for “' + task.text + '”';
        } else if (act === 'pen') {
            var p = Number(btn.getAttribute('data-p'));
            if (p > 0 && !btn.classList.contains('credit')) p = -p;            // older layout: plain numbers were penalties
            key = 'pen:' + bi + ':' + p;
            body = p > 0 ? { action: 'credit', boy: boy.name, points: p, reason: 'Credit' } : { action: 'penalty', boy: boy.name, points: -p, reason: 'Penalty' };
            label = boy.name + ': ' + (p > 0 ? '+' + p : '−' + -p) + ' points';
        } else if (act === 'cash') {
            key = 'cash:' + bi;
            body = { action: 'cashin', boy: boy.name };
            label = boy.name + ' cashed in for £' + state.cashIn.value;
        } else return;

        if (!isArmed(key)) { arm(key); return; }
        disarm();
        send(body, label);
    }

    function send(body, label) {
        busy = true; setSync('busy');
        document.body.classList.add('busy');
        apiPost(body).then(function (d) {
            if (d.state) setState(d.state);
            setSync('ok');
            if (label) showToast(label, d.id);
        }).catch(function (e) {
            setSync('err', e.message);
            showToast('Didn’t save: ' + e.message, null, true);
            refresh();
        }).finally(function () {
            busy = false; document.body.classList.remove('busy');
        });
    }

    /* ----------------------------------------------------------- toast */

    function showToast(text, id, bad) {
        undoId = id || null;
        $('toastText').textContent = text;
        $('toastUndo').style.display = undoId ? '' : 'none';
        var t = $('toast');
        t.classList.toggle('bad', !!bad);
        t.classList.add('on');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { t.classList.remove('on'); undoId = null; }, UNDO_MS);
    }
    function onUndo() {
        if (!undoId) return;
        var id = undoId;
        if (typeof id === 'function') { undoId = null; $('toast').classList.remove('on'); id(); return; }      // a widget's own Undo (a removed note) – never held up by a points change
        if (busy) return;
        undoId = null;
        $('toast').classList.remove('on');
        send({ action: 'undo', id: id }, null);
    }

    /* ------------------------------------------------------------ boot */

    var started = false;
    function start() {
        if (started) return; started = true;
        readConfig();
        try {
            var cached = JSON.parse(load(CACHE_KEY) || 'null');
            if (cached && cached.state) state = cached.state;
        } catch (e) { /* ignore */ }

        $('boysGrid').addEventListener('click', onBoysClick);
        if ($('screens')) $('screens').appendChild($('boyPanel'));     // over whichever page is showing (child widgets are on widget pages)
        $('boyPanel').addEventListener('click', function (e) {
            poke();
            if (e.target.closest('[data-close]') || e.target === $('boyPanel')) { closePanel(); return; }
            onBoysClick(e);
        });
        $('boyPanel').addEventListener('scroll', poke, true);
        $('toastUndo').addEventListener('click', onUndo);

        Object.keys(screens()).forEach(function (k) { if (screens()[k].init) screens()[k].init(); });
        window.FDPages.start();
        renderBoys();
        refresh();
        startPolling();
    }

    function onData() {
        if (readConfig() && started) {
            state = null; renderBoys(); refresh();
            Object.keys(screens()).forEach(function (k) { if (screens()[k].reset) screens()[k].reset(); });
            window.FDPages.reset();
        }
    }

    // iCUE hooks (see docs.elgato.com/icue/widgets/specification)
    window.icueEvents = { onICUEInitialized: start, onDataUpdated: onData };
    if (typeof iCUE_initialized !== 'undefined' && iCUE_initialized) { start(); onData(); }
    // Fallback so the widget also runs in a normal browser for testing (?api=...&code=...)
    window.addEventListener('load', function () { setTimeout(start, 300); });
})();

/* Child widget cards: show ⌃⌃ / ⌄⌄ when there's more to scroll up or down to (there are no scroll bars). */
(function () {
    function mark(b) {
        var card = b.closest('.boy.compact'); if (!card) return;
        var up = b.scrollTop > 4, down = b.scrollTop + b.clientHeight < b.scrollHeight - 4;
        card.classList.toggle('more-up', up); card.classList.toggle('more-down', down);
        if (up) card.style.setProperty('--bodyTop', b.offsetTop + 'px');      // the ⌃⌃ tab sits at the top of the part that scrolls
    }
    document.addEventListener('scroll', function (e) { if (e.target && e.target.classList && e.target.classList.contains('boy-body')) mark(e.target); }, true);
    setInterval(function () { Array.prototype.forEach.call(document.querySelectorAll('.boy.compact .boy-body'), mark); }, 1000);
})();
