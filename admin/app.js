/* Family Admin – the parents' app. Five tabs:
 *   Family    the points page (live, with the parents' controls), calendar, today & tomorrow, holidays, where everyone is
 *   Lists     notes, shopping lists, to-dos
 *   Other     information (bins, weather, trains, buses, traffic) and everything else
 *   Screen    which widgets go where, and how tall – nothing else (each widget's settings are on its own page)
 *   Settings  see SECTIONS
 * (Older description below.)
 *
 * Home     a landing page: everyday things (points, notes, lists, to-dos, where everyone is), a glance at the live
 *          widgets (weather, trains, bins…) and the set-up sections. Every tile opens its own page.
 * Points   where the children are (like the screen), then setting up tasks, morning to-dos, reminders and the rules.
 * Lists    notes, shopping lists and to-dos together.
 * Screen   pages and widgets: what goes where on the screen, and each widget's settings.
 * Settings Family & calendar · Locations & home · External data (API) keys · System (screen & sleep, licence, updates) ·
 *          My data (Google) · Devices · About & diagnostics · Help.
 *
 * Pages that aren't tabs (one widget, one settings section) are #/w/<widget id> and #/s/<section>, so the phone's
 * back button works.
 */
(function () {
    'use strict';
    var FD = window.FD, esc = FD.esc;
    var $ = function (id) { return document.getElementById(id); };
    var DATA = null, busy = false, GL = {}, glanceAt = 0, glanceBusy = false;
    try { DATA = JSON.parse(localStorage.getItem('fdadmin.data') || 'null'); } catch (e) { DATA = null; }
    try { GL = JSON.parse(localStorage.getItem('fdadmin.glance') || '{}') || {}; } catch (e) { GL = {}; }

    // Two ways in. The phone app (admin/): everyday use and each widget's simple settings. The computer website
    // (setup/, window.FD_DESK – the Setup website): also the screen layout and the rarely-used settings – the phone links to it.
    function IC(k, e) { return (window.FD_ICONS && FD_ICONS[k]) || e; }      // a drawn icon (shared/icons.js), or the emoji
    var DESK = !!window.FD_DESK, PHONE = !!window.FD_PHONE;      // PHONE: the Family Admin app – the same pages, narrow
    var DESK_TITLE = '<span class="hr-title"><img src="' + appsRoot() + 'shared/brand/mark.svg" alt="" class="hr-mini"><span>House<span class="hr-acc">Runner</span></span></span>';   // the website's title bar
    // The website: setting up (first-time setup, screens & widgets, family, rewards, advanced), help, then the apps.
    var TABS = DESK ? [['dhome', '🏠', 'Home'], ['start', '🚀', 'Setup wizard'], ['layout', IC('screens', '🖥️'), 'Screens'], ['famcfg', '👪', 'Family'], ['rewards', '⭐', 'Rewards'], ['advanced', '🛠️', 'System'], ['calendar', '📅', 'Calendar'], ['memos', '📌', 'Notes'], ['lists', IC('lists', '📝'), 'Lists'], ['reminders', IC('reminders', '🎒'), 'Reminders'], ['other', IC('other', '🧩'), 'Other']]
        // The phone: the everyday part of the Configurator – rewards and the apps – with help, support and settings under More.
        : [['calendar', '📅', 'Calendar'], ['memos', '📌', 'Notes'], ['lists', IC('lists', '📝'), 'Lists'], ['rewards', '⭐', 'Rewards'], ['other', '◈', 'Widgets'], ['more', '⋯', 'More']];
    if (PHONE) TABS = TABS.filter(function (t) { return t[0] !== 'start' && t[0] !== 'layout'; });   // they need a big screen
    // Settings sections on the phone (the rest are on the computer website).
    var PHONE_S = { screen: 1, licence: 1, devices: 1, updates: 1, support: 1 };   // updates: the "update now" override, if the script hasn't updated itself
    function appsRoot() { return location.href.replace(/[#?].*$/, '').replace(/(admin|setup|settings)\/.*$/, ''); }
    function deskUrl() { return appsRoot(); }   // houserunner.app itself
    function guideUrl() { return appsRoot() + 'setup/guide/'; }
    function deskShort() { return deskUrl().replace(/^https?:\/\//, ''); }
    // Which tab each kind of widget lives under.
    var FAMILY_W = { agenda: 1, whereabouts: 1 }, LIST_W = { list: 1, todo: 1 }, MEMO_W = { memo: 1 }, INFO_W = { bins: 1, weather: 1, trains: 1, bus: 1, traffic: 1 };
    function tabFor(type) { return FAMILY_W[type] ? 'other' : MEMO_W[type] ? 'memos' : LIST_W[type] ? 'lists' : 'other'; }
    // The Settings menu, in order. Sections marked sub: true are reached from another section (System → Licence…).
    var SECTIONS = {
        family: ['👪', 'Family', 'Who’s in the family, their colours, who takes part in rewards, calendar groups'],
        places: ['📍', 'Locations & home', 'Your home address, and the places your widgets use'],
        keys: ['🔑', 'External data (API) keys', 'One place for every key: maps, trains, buses, NASA, Spotify'],
        system: ['🖥️', 'System', 'Display Sleep, licence and updates'],
        mydata: ['🗂️', 'My data (Google)', 'Reconfigure, start again, move to another Google account, access code'],
        devices: ['📱', 'Devices and Phones', 'This phone, another person’s phone, another screen'],
        support: ['🩺', 'About & diagnostics', 'Every version number, what’s new, and a report for support'],
        screen: ['🌙', 'Display Sleep', 'When the screen stays on, goes dark, and sleeps at night', true],
        licence: ['🎫', 'Licence', 'Your licence key and displays', true],
        updates: ['⟳', 'Software updates', 'The Google script – its version and automatic updates', true],
    };
    var ALIAS = { access: 'devices', advanced: 'mydata', home: 'places' };   // older links
    function menuKeys() { return Object.keys(SECTIONS).filter(function (k) { return DESK ? !SECTIONS[k][3] : PHONE_S[k]; }); }
    function helpUrl() { return appsRoot() + 'help/'; }

    /* ================================================================ data */

    // The dot by the title: green = up to date with the Google Sheet, blue = talking to it, red = the last try didn't work
    // (hover or tap it to see why; it tries again by itself).
    var syncWhy = '', syncRetry = null;
    function sync(k, why) {
        var s = $('sync'); if (!s) return;
        s.className = 'sync ' + k;
        if (k === 'err') syncWhy = why || syncWhy || 'Couldn’t reach the Google Sheet';
        s.title = k === 'ok' ? 'Up to date with your Google Sheet' : k === 'busy' ? 'Talking to your Google Sheet…' : 'Last try didn’t work: ' + syncWhy + ' – tap to try again';
        clearTimeout(syncRetry);
        if (k === 'err') syncRetry = setTimeout(function () { if (!pending) load(true); }, 60000);
    }
    function setData(d) {
        DATA = d; if (d.locale) FD.setLocale(d.locale);
        try { localStorage.setItem('fdadmin.data', JSON.stringify(d)); } catch (e) { /* ignore */ }
        if (hasEdits()) { stale = true; return; }      // never redraw over changes you haven't saved yet
        render();
    }
    // quiet: a refresh nobody asked for (coming back to the window, a retry) – if it fails, the dot goes red but no
    // message pops up; the Google script can take a while to wake up, so it has a minute to answer.
    var loadErr = '', fresh = false;      // fresh: the Sheet has answered since this page opened (until then DATA is what was saved on this computer)
    function load(quiet) {
        loadErr = '';
        sync('busy');
        return FD.post({ action: 'admin' }, 60000).then(function (d) { sync('ok'); fresh = true; setData(d); })
            .catch(function (e) { loadErr = e.message; sync('err', e.message); if (quiet !== true) FD.toast(e.message, true); if (!hasEdits()) render(); });
    }

    /* ---- Unsaved changes and saving.
     * Typing in a part of a page that has a Save button marks that part as changed. While anything is unsaved, data
     * arriving in the background (coming back to the app, a refresh, another save finishing) doesn't redraw the page –
     * it's drawn once everything is saved, or when you go to another page. Pressing Save locks that part
     * (⏳ Saving…) until the save has finished, so you can't get ahead of it; if it fails your changes stay. */
    var edits = [], stale = false, locks = [], actsAt = 0;
    function isSave(b) { return b && b.tagName === 'BUTTON' && (b.hasAttribute('data-lsave') || b.hasAttribute('data-psave') || /^Save\b/.test(b.textContent.trim())); }
    function partOf(el) {      // the smallest part of the page around el that has a Save button
        for (var n = el; n && n.id !== 'body' && n !== document.body; n = n.parentElement)
            if (Array.prototype.some.call(n.querySelectorAll('button'), isSave)) return n;
        return null;
    }
    function hasEdits() { edits = edits.filter(function (n) { return n.isConnected; }); return edits.length > 0; }
    function markEdit(e) {
        var b = $('body'); if (!b || !b.contains(e.target)) return;
        if (e.target.closest('[data-noedit], .ls-add, .wh-make, [data-who]')) return;      // boxes that act straight away (Add a screen): nothing left unsaved
        if (e.type === 'click' && !e.target.closest('[data-x],[data-mv],[data-ladd],.dp-day,.cd-add,.cd-x')) return;
        var part = partOf(e.target);
        if (part && edits.indexOf(part) < 0) edits.push(part);
    }
    ['input', 'change', 'click'].forEach(function (t) { document.addEventListener(t, markEdit, true); });
    document.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('button'); if (!isSave(b)) return;
        var part = b.closest('#sheet') || partOf(b) || b.parentElement;
        var mine = edits.filter(function (n) { return n.contains(b); });
        edits = edits.filter(function (n) { return mine.indexOf(n) < 0; });
        var started = actsAt;
        setTimeout(function () {      // nothing was sent (e.g. something needs fixing first): it's still unsaved
            if (actsAt === started && !pending) { edits = edits.concat(mine); return; }
            lock(part, b, mine);
        }, 0);
    }, true);
    function lock(part, btn, mine) {
        if (!part || !part.isConnected || locks.some(function (l) { return l.btn === btn; })) return;
        part.classList.add('is-saving');      // not locked: you can carry on (and save again) while Google takes its time – saves go one after another
        var was = btn.innerHTML; btn.innerHTML = '⏳ Saving…'; btn.classList.add('saving');
        locks.push({ part: part, btn: btn, was: was, mine: mine });
    }
    function unlock(failed) {
        locks.forEach(function (l) {
            l.part.classList.remove('is-saving');
            l.btn.classList.remove('saving');
            var btn = l.btn;
            if (!btn.isConnected) btn = Array.prototype.filter.call(document.querySelectorAll('#body button, #sheet button'), function (x) { return x.innerHTML === l.was || x.innerHTML === '⏳ Saving…' && false; })[0] || btn;   // the page was redrawn meanwhile: the same button, new copy
            if (failed || !btn.isConnected) { btn.innerHTML = l.was; return; }
            btn.innerHTML = '✅ Saved'; btn.classList.add('saved-ok');
            setTimeout(function () { if (btn.isConnected) { btn.innerHTML = l.was; btn.classList.remove('saved-ok'); } }, 2500);
            if (failed) edits = edits.concat(l.mine.filter(function (n) { return n.isConnected; }));
        });
        locks = [];
        if (!failed && stale && !hasEdits()) { stale = false; render(); }
    }
    window.addEventListener('beforeunload', function (e) { if (hasEdits() || pending) { e.preventDefault(); e.returnValue = ''; } });
    /** Run an action. Actions that return points state update the points page; others return all admin data. */
    // Changes go to the Google script one after another. A tap while one is still on its way waits its turn –
    // it's never dropped (dropping it used to close the form as if it had been saved).
    var queue = Promise.resolve(), pending = 0;
    // While a change is on its way to Google: a "Saving… you can carry on" note (shown only if it takes more than a moment,
    // so quick ones don't flicker). Nothing is locked; leaving the page while something is still saving asks first.
    var actingT = null;
    function acting(on) {
        clearTimeout(actingT);
        if (on) actingT = setTimeout(function () { document.body.classList.add('acting'); }, 250);
        else document.body.classList.remove('acting');
    }
    function act(body, okText, undoable) {
        pending++; actsAt++; busy = true; sync('busy'); acting(true);
        var run = function () {
            return FD.post(body, 60000).then(function (d) {
                if (d.memos && body.action === 'memo') { DATA.memos = d.memos; setData(DATA); render(); }      // the notes as saved in the Sheet
                if (d.saved && d.rows) { DATA[d.saved] = d.rows; setData(DATA); }      // a list on its own: quicker
                else if (d.layoutOnly) { if (pending === 1) { DATA.pages = d.pages; DATA.widgets = d.widgets; setData(DATA); } }     // later changes still on their way: keep what's on the phone
                else if (d.state && !d.tasks) { DATA.state = d.state; setData(DATA); }
                else if (d.tasks) setData(d);
                else if (d.data && d.id && DATA.lists) { DATA.lists[d.id] = d.data; setData(DATA); }
                if (okText) FD.toast(okText, false, undoable && d.id ? function () { act({ action: 'undo', id: d.id }, 'Undone'); } : null);
                return d;
            });
        };
        var p = queue.then(run, run);
        queue = p.catch(function () { /* the next change still goes */ });
        return p.then(function (d) { if (--pending === 0) { busy = false; sync('ok'); unlock(false); acting(false); } return d; },
            function (e) { if (--pending === 0) { busy = false; acting(false); } sync('err', e.message); unlock(true); FD.toast(e.message, true); load(true); throw e; });
    }
    /** Move a widget or page straight away on this phone, then tell the Google script. */
    function moveNow(kind, id, dir) {
        var list = kind === 'w' ? DATA.widgets : DATA.pages, me = list.filter(function (x) { return x.id === id; })[0];
        if (!me) return;
        var same = kind === 'w' ? list.filter(function (x) { return x.page === me.page; }) : list.slice();
        same.sort(function (a, b) { return a.order - b.order; });
        var i = same.indexOf(me), j = i + (dir < 0 ? -1 : 1);
        if (j < 0 || j >= same.length) return;
        var t = same[i].order; same[i].order = same[j].order; same[j].order = t;
        if (same[i].order === same[j].order) same[i].order += dir;
        var pi = {}; DATA.pages.forEach(function (pg, k) { pi[pg.id] = k; });
        list.sort(function (a, b) { return kind === 'w' ? ((pi[a.page] || 0) - (pi[b.page] || 0)) || (a.order - b.order) : a.order - b.order; });
        setData(DATA);
        act({ action: kind === 'w' ? 'moveWidget' : 'movePage', id: id, dir: dir }).catch(function () { /* load() puts it back */ });
    }
    /** Live data for the glance tiles: one request per widget page (the same as the screen asks for). */
    function fetchGlance(force) {
        if (!DATA || !DATA.widgets || glanceBusy || (!force && Date.now() - glanceAt < 5 * 60000)) return;
        if (DATA.licence && !DATA.licence.ok) return;
        glanceBusy = true; glanceAt = Date.now();
        var pages = {};
        DATA.widgets.forEach(function (w) { if (w.show && GLANCE[w.type]) pages[w.page] = 1; });
        Promise.all(Object.keys(pages).map(function (p) {
            return FD.get('page', { page: p }).then(function (d) { Object.keys(d.data || {}).forEach(function (id) { GL[id] = d.data[id]; }); }, function () { /* leave the old */ });
        })).then(function () {
            glanceBusy = false;
            try { localStorage.setItem('fdadmin.glance', JSON.stringify(GL)); } catch (e) { /* too big – fine */ }
            if ((route().tab === 'family' || route().tab === 'other' || route().w) && !hasEdits()) render();
        });
    }
    function fetchWidget(id) {
        return FD.get('widget', { id: id }).then(function (d) { GL[id] = d.data; if (route().w === id) render(); }, function (e) { FD.toast(e.message, true); });
    }

    /* ================================================================ frame and routes */

    function route() {
        var h = location.hash.replace(/^#\/?/, '').split('/');
        if (h[0] === 'other') return { tab: 'other', sub: decodeURIComponent(h[1] || '') };
        // A widget that belongs on the Other page opens there, in its list (on the phone too – the list is a row of buttons).
        if (h[0] === 'w' && h[1] && (function (x) { return x && tabFor(x.type) === 'other' && x.type !== 'child'; })(widgetOf(decodeURIComponent(h[1])))) return { tab: 'other', sub: decodeURIComponent(h[1]) };
        if (h[0] === 'w' && h[1]) { var ww = widgetOf(decodeURIComponent(h[1])); return { w: decodeURIComponent(h[1]), tab: ww ? tabFor(ww.type) : 'other' }; }
        // On the computer, Reminders is its own page under Apps (the Reminders item in Rewards goes there).
        // On the computer, Reminders under Apps is a shortcut to Rewards → Reminders.
        // Reminders has its own page now; Rewards keeps only "Reminder Display"
        if (DESK && h[0] === 'rewards' && h[1] === 'timetable') { try { history.replaceState(null, '', '#/reminders'); } catch (e) { /* fine */ } return { tab: 'reminders' }; }
        if (h[0] === 'points') return { tab: 'rewards', sub: h[1] || '' };
        if (DESK && ({ family: 1, tools: 1, settings: 1 })[h[0]]) return { tab: h[0] === 'family' ? 'rewards' : h[0] === 'tools' ? 'start' : 'advanced' };
        if (!DESK && h[0] === 'family') return { tab: 'rewards' };       // older phone links
        if (!DESK && h[0] === 'settings') return { tab: 'more' };
        if (h[0] === 'home' || h[0] === '') return { tab: DESK ? 'dhome' : 'calendar' };
        if (h[0] === 's' && ALIAS[h[1]]) h[1] = ALIAS[h[1]];
        if (h[0] === 's' && h[1] === 'family' && DESK) return { tab: 'famcfg' };
        if (DESK && h[0] === 's' && h[1]) return { tab: 'advanced', sub: ALIAS[h[1]] || h[1] };      // settings open in the Advanced page's side menu
        if (DESK && h[0] === 'advanced') return { tab: h[0], sub: h[1] || '' };
        if (h[0] === 'rewards') return { tab: 'rewards', sub: h[1] || '' };
        if (h[0] === 's' && SECTIONS[h[1]]) return { s: h[1], tab: DESK ? 'advanced' : 'more' };
        if (h[0] === 'help') return { tab: DESK ? 'help' : 'more', help: true };      // Help: the button by the title
        if (h[0] === 'feedback') return { tab: 'feedback', sub: h[1] || '' };
        return { tab: TABS.some(function (t) { return t[0] === h[0]; }) ? h[0] : h[0] === 'layout' ? 'layout' : (DESK ? 'dhome' : 'calendar') };
    }
    function go(where) {
        if (hasEdits() && !confirm('You haven’t saved your changes on this page. Leave without saving them?')) return;
        edits = [];
        if (location.hash !== '#/' + where) location.hash = '#/' + where; else render(); window.scrollTo(0, 0); }
    function frame() {
        $('app').innerHTML =
            '<header class="top"><div class="top-row"><button class="icon-btn back" id="back" aria-label="Back">‹</button>' + (DESK ? '' : '<img class="hr-top" src="' + appsRoot() + 'shared/brand/symbol.svg" alt="">') + '<h1 id="title">' + (PHONE ? '<span class="hr-phone" title="HouseRunner – settings"><img src="' + appsRoot() + 'shared/brand/mark.svg" alt="HouseRunner"><b>⚙️</b></span>' : DESK ? DESK_TITLE : 'HouseRunner') + '</h1>' +
            (PHONE ? '<a class="hdr-dash" href="' + appsRoot() + 'dashboard/" title="Open the dashboard">▶ Dashboard</a><a class="hdr-help" id="hdrFb" data-go="feedback" href="#" aria-label="Feedback">💬</a><a class="hdr-help" id="hdrHelp" data-go="help" href="#" aria-label="Help">❓</a>' :
             DESK ? '<a class="hdr-dash" href="' + appsRoot() + 'dashboard/" target="_blank" rel="noopener" title="Open the dashboard itself, as it looks on your screen">▶ Dashboard</a><a class="hdr-help" id="hdrFb" data-go="feedback" href="#">💬 Feedback</a><a class="hdr-help" id="hdrHelp" data-go="help" href="#">❓ Help</a>' : '') +
            '<button class="icon-btn" id="refresh" aria-label="Refresh">↻<span class="sync" id="sync"></span></button></div></header>' +
            '<main class="main" id="body"></main>' +
            '<nav class="tabbar" id="tabs">' + TABS.map(function (t, i) {
                // On the computer: the setting-up tabs, then the everyday ones (the same as the phone app)
                var grp = !DESK ? '' : i === 1 ? '<span class="tab-sep"></span><span class="tab-grp"><b>⚙️</b>Setup</span>' : t[0] === 'calendar' ? '<span class="tab-sep"></span><span class="tab-grp"><b>⚙️</b>Widgets</span>' : '';
                return grp + '<button data-t="' + t[0] + '"><i>' + t[1] + '</i>' + t[2] + '</button>';
            }).join('') + '</nav>' +
            '<div class="sheet-bg" id="sheetBg"><div class="sheet" id="sheet"></div></div>';
        $('tabs').onclick = function (e) { var b = e.target.closest('[data-t]'); if (b) go(b.getAttribute('data-t')); };
        document.addEventListener('click', function (e) { var g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); go(g.getAttribute('data-go')); } });
        $('back').onclick = function () { if (history.length > 1) history.back(); else go(route().tab); };
        $('sync').onclick = function (e) { if (e) e.stopPropagation(); if (this.classList.contains('err')) { FD.toast(syncWhy + ' – trying again…', true); load(); } else FD.toast(this.title); };
        $('refresh').onclick = function () { load(); fetchGlance(true); var r = route(); if (r.w) fetchWidget(r.w); };
        $('sheetBg').onclick = function (e) { if (e.target === $('sheetBg')) closeSheet(); };
        window.addEventListener('hashchange', function () { closeSheet(); render(); window.scrollTo(0, 0); });
        document.addEventListener('visibilitychange', function () { if (!document.hidden) { load(true); fetchGlance(); } });
    }
    function sheet(html) { $('sheet').classList.remove('wide'); $('sheet').innerHTML = '<div class="grab"></div>' + html; $('sheetBg').classList.add('on'); }
    function closeSheet() { if ($('sheetBg')) $('sheetBg').classList.remove('on'); }

    function render() {
        var bo = document.getElementById('bodyOuter'); if (bo) bo.id = 'body';      // leaving a page with a side menu
        pageName = ''; stale = false;
        if (!$('body')) return;
        var r = route();
        Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) { b.classList.toggle('on', b.getAttribute('data-t') === r.tab); });
        if (PHONE) { var onb = document.querySelector('#tabs button.on'); if (onb && onb.scrollIntoView) onb.scrollIntoView({ inline: 'center', block: 'nearest' }); }   // the phone's menu row: keep the page you're on in view
        if ($('hdrHelp')) $('hdrHelp').classList.toggle('on', r.tab === 'help');
        orient(r.tab === 'calendar' && !r.w);
        if ($('hdrFb')) $('hdrFb').classList.toggle('on', r.tab === 'feedback');
        $('back').style.display = r.w || r.s || r.pts ? '' : 'none';
        $('body').onclick = null;
        if (r.tab !== 'famcfg') { famEdit = null; famName = null; }      // unsaved changes on the Family page go when you leave it
        if (!DATA) {
            if (!PHONE) $('title').innerHTML = DESK ? DESK_TITLE : 'HouseRunner';
            // Never just "Loading…" for ever: if the family's Sheet can't be reached, say so and offer the ways out.
            $('body').innerHTML = !loadErr ? '<div class="empty">Loading…</div>' :
                '<div class="card" style="max-width:640px;margin:30px auto"><h2>Can’t reach your family’s Google Sheet</h2><p class="small">' + esc(loadErr) + '</p>' +
                '<div class="ladd-row"><button class="btn fp-add" id="ldRetry">Try again</button><button class="btn ghost fp-add" id="ldOut">Disconnect this ' + (DESK ? 'computer' : 'phone') + '</button></div></div>';
            if ($('ldRetry')) { $('ldRetry').onclick = function () { loadErr = ''; render(); load(); }; $('ldOut').onclick = disconnectHere; }
            return;
        }
        if (!DATA.widgets) { $('body').innerHTML = '<div class="empty">Update the Google script to the latest version.</div>'; return; }
        if (!DESK && ((r.s && !PHONE_S[r.s]) || (!r.s && !r.w && !r.pts && r.tab === 'layout'))) renderOnComputer(r.s ? SECTIONS[r.s][1] : 'Screens');
        else if (PHONE && (r.tab === 'layout' || r.tab === 'start') && !r.w && !r.s) renderOnComputer(r.tab === 'layout' ? 'Screens' : 'Setup wizard');
        else if (r.w) renderWidget(r.w);
        else if (r.s) renderSection(r.s);
        else if (r.pts) renderPointsSetup();
        else ({ family: renderFamily, memos: renderMemos, lists: renderLists, other: function () { renderOther(r.sub); }, layout: renderLayout, settings: renderSettings, tools: renderTools, start: renderStart,
            famcfg: renderFamCfg, dhome: renderHome, rewards: function () { renderRewards(r.sub); }, reminders: function () { renderRewards('timetable', true); }, advanced: function () { renderAdvanced(r.sub); }, help: renderHelp, calendar: renderCalApp, feedback: function () { renderFeedback(r.sub); }, more: r.help ? renderHelp : renderMore })[r.tab]();
        var n = notices();
        if (n) $('body').insertAdjacentHTML('afterbegin', n);
        Array.prototype.forEach.call($('body').querySelectorAll('[data-retry]'), function (b) { b.onclick = function () { loadErr = ''; render(); load(); }; });
        // On the website the title bar always says "HouseRunner" (with the logo); the page's own name is its heading.
        if (DESK && pageName && r.tab !== 'layout' && r.tab !== 'rewards' && !$('body').querySelector('.page-h')) $('body').insertAdjacentHTML('afterbegin', '<h1 class="page-h">' + esc(pageName) + '</h1>');
        privacyCheck();
    }
    /** On a phone only the Calendar tab turns sideways. Android: the other tabs are locked upright. iPhone (which can't
     * lock one screen and not another): turned sideways, the other tabs ask you to turn the phone upright. */
    function orient(cal) {
        if (DESK) return;
        document.body.classList.toggle('tab-calendar', !!cal);
        try {
            var o = screen.orientation;
            if (o && o.lock) { if (cal) { if (o.unlock) o.unlock(); } else o.lock('portrait').catch(function () { /* not allowed here (iPhone, a browser tab) */ }); }
        } catch (e) { /* fine */ }
    }
    var pageName = '';
    function title(t) {
        if (!DESK) { $('title').textContent = t; return; }
        if (!PHONE) $('title').innerHTML = DESK_TITLE;      // always the same; each page has its own heading
        pageName = t || '';
    }
    var HOW_IT_WORKS = '<p>HouseRunner is standard software that runs on your display and your phones. Everything that belongs to your family – names, the calendar, ' +
        'the children’s points, notes and settings – is kept <b>in your own Google account</b>, in a Google Sheet that only you own.</p>' +
        '<p>The software reaches your Sheet with a <b>private access code</b> that setup created for you. The code stays on your own screen, phones and this computer, ' +
        'and isn’t sent anywhere else – so your family’s information stays private.</p>';
    /** Setup website, first tab: where you are, how it works, and what each tab is for. */
    /** The family's name (e.g. "The Smith family"), and who's in it, from the Family page. */
    function familyLine() {
        var ppl = ((DATA.family || {}).people || []).map(function (p) { return p.name; }), fn = String(DATA.familyName || '').trim();
        return '<b>' + esc(fn ? 'The ' + fn + ' family' : 'your family') + '</b>' + (ppl.length ? ' <span class="mute">(' + esc(ppl.join(', ')) + ')</span>' : '');
    }
    /** "the Smith family dashboard (Oliver, Amelia, Noah, Adam, Eve)" – the same words on every device. */
    function familyDash() {
        var ppl = ((DATA.family || {}).people || []).map(function (p) { return p.name; }), fn = String(DATA.familyName || '').trim();
        return (fn ? 'the <b>' + esc(fn) + ' family</b> dashboard' : 'your <b>family dashboard</b>') + (ppl.length ? ' <span class="mute">(' + esc(ppl.join(', ')) + ')</span>' : '');
    }
    /** One line: which family this device is connected to, with a quiet way out. */
    function connLine() {
        return '<p class="hm-conn">✔ This ' + (PHONE ? 'phone' : 'computer') + ' is connected to ' + familyDash() + '. <a href="#" id="hmOut" class="mute small">Not yours? Disconnect this ' + (PHONE ? 'phone' : 'computer') + '</a></p>';
    }
    function statusCard() {
        return card('✔ Your dashboard is set up', '<p>This ' + (PHONE ? 'phone' : 'computer') + ' is connected to ' + familyDash() + '. <a href="#" id="hmOut" class="mute small">Not yours? Disconnect this ' + (PHONE ? 'phone' : 'computer') + '</a></p>');
    }
    /** Home: the two ways in for someone new, how it works, then the configurator's two parts. */
    function renderHome() {
        title('Home');
        var btn = function (go, ico, name, what) { return '<a class="hm-btn" data-go="' + go + '" href="#"><span>' + ico + '</span><b>' + esc(name) + '</b><small>' + esc(what) + '</small></a>'; };
        $('body').innerHTML = '<h1 class="page-h">Home</h1>' +
            '<a class="hm-dash" href="' + esc(appsRoot()) + 'dashboard/"' + (PHONE ? '' : ' target="_blank" rel="noopener"') + '>▶ Open the dashboard</a>' +
            // Where you are and how it works – one box
            card('', connLine() + '<p class="small hm-how"><b>How it works:</b> everything that belongs to your family – names, the calendar, points, notes and settings – is kept in a Google Sheet in <b>your own Google account</b>. ' +
                'HouseRunner reaches it with a <b>private access code</b> that stays on your own screen, phones and computer, so your family’s information stays private.</p>', 'hm-top') +
            (PHONE ? '' : '<div class="card hm-new hm-wiz"><a class="hm-go2" href="#" data-go="start"><b>🚀 New to HouseRunner?</b><span>The Setup wizard takes you through everything, step by step.</span><i>›</i></a>' +
                '<a class="hm-go2" href="' + esc(guideUrl()) + '" data-newfam><b>✨ Set up another family</b><span>A new Google Sheet – the dashboard that’s set up here stays exactly as it is.</span><i>›</i></a></div>') +
            '<h1 class="page-h hm-h">Setup</h1>' +
            '<p class="mute help">houserunner.app is in two parts – <b>⚙ Setup</b> and <b>⚙ Widgets</b>. Stuck? <a href="#" data-go="help">Help</a> is at the top, by the title.</p>' +
            card('Setup', '<p class="small">How your dashboard is set up – what’s on the screens, who’s in the family, the reward system, and the settings you’ll rarely need.</p><div class="hm-grid">' +
                (PHONE ? '' : btn('start', '🚀', 'Setup wizard', 'Step by step – setting up for the first time, or doing one step again')) +
                (PHONE ? '' : btn('layout', IC('screens', '🖥️'), 'Screens', 'Which widgets go on which screen, each widget’s settings, and the calendar pages')) +
                btn('famcfg', '👪', 'Family', 'The family’s name, who’s in it, their colours, who takes part in rewards') +
                btn('rewards', '⭐', 'Rewards', 'Reward Tasks, Daily To-Dos, reminders, the reward rules – and each child') +
                btn('advanced', '🛠️', 'System', 'Locations, data keys, display sleep, licence, software updates, your data, devices') + '</div>') +
            card('Widgets', '<p class="small">The everyday settings for the widgets on your dashboard – what’s on the calendar, the notes, the lists, reminders and the rest.</p><div class="hm-grid">' +
                btn('calendar', '📅', 'Calendar', 'See and add events') + btn('memos', '📌', 'Notes', 'The notes on the dashboard') + btn('lists', IC('lists', '📝'), 'Lists', 'Shopping and other lists') + btn('rewards/timetable', IC('reminders', '🎒'), 'Reminders', 'Sports kit, library books – the things to remember each day') +
                btn('other', IC('other', '🧩'), 'Other', 'Settings for the other widgets – weather, traffic, news and so on') + '</div>') + homeDevices();
    }
    /** Home, at the bottom: connecting a new display, and a new phone. */
    function homeDevices() {
        var base = appsRoot(), host = base.replace(/^https?:\/\//, '');
        // One row per kind of display: what to do ON that device, and a link to the help article
        var dev = function (ico, name, what, help) { return '<div class="hm-dev"><span>' + ico + '</span><div><b>' + name + '</b><p class="small">' + what + '</p></div><a class="hm-more" href="' + base + 'help/#' + help + '" target="_blank" rel="noopener">More help</a></div>'; };
        var app = function (k, icon, name, who, what) {
            return '<div class="hm-app"><div class="hm-qr">' + qrSvg(appLink(k)) + '</div><div><img src="' + appsRoot() + k + '/icons/icon-192.png" alt="" class="hm-ico"><b>' + esc(name) + '</b> <span class="mute small">' + esc(who) + '</span>' +
                '<p class="small">' + esc(what) + '</p></div></div>';
        };
        return '<h1 class="page-h hm-h">Connect</h1>' +
            card('Connect a new dashboard display device', '<p class="small">Follow the instructions below for the type of device you wish to add, then come back here and add the display code (it looks like <b>K7Q2-M9XD</b>).</p><div class="hm-devs">' +
                dev('🖥', 'On a Corsair XENEON EDGE (running Windows)', 'Go to <b>' + esc(host) + 'windows</b> in a browser, download the zip file, unzip it and double-click <b>Start HouseRunner</b>. Any other Windows PC screen works the same way.', 'windows') +
                dev('🍓', 'On a Raspberry Pi', 'A ready-made Pi: plug in the screen, the internet and the power – it starts by itself. Making your own: on the Pi, go to <b>' + esc(host) + '/pi</b> – step-by-step, with the one line to copy into its Terminal.', 'pi') +
                dev('📱', 'On a tablet', 'Go to <b>' + esc(host) + 'dashboard</b> in its browser and make it full-screen (on Android tablets the free <i>Fully Kiosk Browser</i> app does this).', 'pi') +
                dev('💻', 'On any other computer', 'Go to <b>' + esc(host) + 'dashboard</b> in a browser and press <b>F11</b> for full-screen.', 'connect') +
                '<div class="hm-dev hm-code"><span>🔢</span><div><a class="btn" href="#" data-go="s/devices">Type a display’s code ›</a>' +
                '<p class="mute small">' + (PHONE ? 'Or on a computer: <b>' + esc(host) + '</b> → Home → <b>Type a display’s code</b>.' : 'Not at this computer? On a phone with <b>Family Admin</b>: <b>More → Connect a display</b> – or scan the display’s QR code with that phone’s camera.') + '</p></div></div></div>') +
            card('Connect a new phone', '<p class="small">Scan a code with the phone’s camera – the app opens already connected to your family. Then add it to the home screen: <b>iPhone</b> – Safari → Share → <b>Add to Home Screen</b>; <b>Android</b> – Chrome → ⋮ → <b>Install app</b>.</p>' +
                '<div class="hm-apps">' + app('admin', '', 'Family Admin', 'for adults / admins', 'Notes, lists, the calendar and everyday settings – and points and tasks, if you use rewards.') +
                app('dashboard', '', 'Family Dashboard', 'for everyone', 'The dashboard itself on the phone – the calendar, the children’s cards and every widget, one under another.') + '</div>' +
                '<p class="mute small">These codes contain your private access code – only scan them with your own family’s phones.</p>');
    }
    /** The setup wizard: setting up for the first time, a single step again, the calendar. */
    function renderStart() {
        title('Setup wizard');
        $('body').innerHTML =
            card('Start full wizard', connLine() +
                '<p class="small">The setup wizard takes you through everything step by step: your Google Sheet, the licence, the family, connecting the display and phones, and the free keys for live data.</p>' +
                '<div class="btn-row wiz-btns"><a class="btn" href="' + esc(guideUrl()) + '" data-newfam>Set up a new family (first use)</a>' +
                '<a class="btn" href="' + esc(guideUrl() + '#api=' + encodeURIComponent(FD.config().url) + '&code=' + encodeURIComponent(FD.config().code) + '&go=welcome') + '">Rerun wizard for the ' + esc(String(DATA.familyName || '').trim() ? DATA.familyName + ' family' : 'current family') + '</a></div>' +
                '<p class="mute small"><b>New family</b> – disconnects this computer from your current family (their dashboard isn’t changed) and makes a new Google Sheet. <b>Rerun</b> – change what’s there, or clear it and start again; a backup copy is kept in your Google Drive first.</p>') +
            stepsCard();
    }
    /** The Setup website's guided steps (the setup app), each opening at the right place, already connected. */
    function renderTools() {
        title('Reconfigure');
        var c = FD.config(), base = guideUrl();
        var link = function (step) { return base + '#api=' + encodeURIComponent(c.url) + '&code=' + encodeURIComponent(c.code) + (step ? '&' + step : '') + (step && step !== 'go=welcome' ? '&only' : ''); };
        var row = function (ico, name, what, href, go) {
            return '<a class="mrow" ' + (go ? 'data-go="' + go + '" href="#"' : 'href="' + esc(href) + '"' + (href.indexOf(base) === 0 && /&only/.test(href) ? '' : ' target="_blank" rel="noopener"')) + '><span class="m-ico">' + ico + '</span><span class="m-tx"><b>' + esc(name) + '</b><small>' + esc(what) + '</small></span><i>›</i></a>';
        };
        $('body').innerHTML = '<p class="mute small help">Step-by-step guides. Each opens the setup wizard at the right step, already connected to your family.</p>' +
            card('Your dashboard', '<div class="menu">' +
                row('👪', 'Your family', 'Who’s in the family, their colours and who takes part in rewards', link('go=family')) +
                row('📅', 'Your calendar', 'The calendar’s categories, groups and colours, and tidying up the Google calendar', link('go=calendar')) +
                row('📺', 'Connect a display', 'The Corsair XENEON EDGE (Windows or Raspberry Pi), a tablet, or a browser on this computer', link('go=devices')) +
                row('🖼', 'Want your wall planner full screen on the TV?', 'The whole year on a Fire TV or smart TV – Devices and Phones shows how', link('go=devices')) +
            row('📱', 'Connect your phones', 'The Family Admin and Family Dashboard apps – scan, then add to the home screen', link('go=phones')) +
                row('🔑', 'Free keys for live data', 'Traffic, trains, buses, NASA, Spotify – step by step', link('go=keys')) +
                row('🎫', 'Licence key', 'Add or check your licence key', link('go=licence')) +
                row('✅', 'Check everything', 'Asks your Sheet to fetch every widget and reports anything that needs attention', link('go=check')) +
                row('⟳', 'Software updates', 'The version of the Google script, and the loader file', link('update')) +
                row('🧭', 'Go through the whole setup again', 'Every step, with what you’ve already filled in', link('go=welcome')) + '</div>') +
            card('Starting again or moving', '<div class="menu">' +
                row('🗂️', 'My data (Google)', 'Your access code, starting afresh in a new Sheet, moving to another Google account', '', 's/mydata') +
                row('🆕', 'Set up a different family from scratch', 'A new Google Sheet for someone else – this family’s stays as it is', base) + '</div>') +
            card('Help', '<div class="menu">' + row('❓', 'Help centre', 'Plain-English answers, step by step', helpUrl()) + '</div>');
    }
    document.addEventListener('click', function (e) {
        if (!e.target.closest || !e.target.closest('#goCalSetup')) return;
        e.preventDefault();
        var cp = calPage(); try { if (cp) localStorage.setItem('fdedit.page', cp.id); } catch (x) { /* fine */ }
        go('layout');
    });
    /** First-time setup tab: any single step of the guided setup again, already connected. */
    function stepsCard() {
        var c = FD.config(), base = guideUrl();
        var link = function (step) { return base + '#api=' + encodeURIComponent(c.url) + '&code=' + encodeURIComponent(c.code) + '&' + step + (step !== 'go=welcome' ? '&only' : ''); };
        var row = function (ico, name, what, href) { return '<a class="mrow" href="' + esc(href) + '"><span class="m-ico">' + ico + '</span><span class="m-tx"><b>' + esc(name) + '</b><small>' + esc(what) + '</small></span><i>›</i></a>'; };
        return card('Do one step from the Setup wizard again', '<div class="menu">' +
            row('👪', 'Your family', 'Who’s in the family, their colours and who takes part in rewards', link('go=family')) +
            '<a class="mrow" href="#" id="goCalSetup"><span class="m-ico">📅</span><span class="m-tx"><b>Your calendar – colour coding and tidy-up</b><small>Using a Google Calendar you already had? Set up its categories and the screen’s key, then tidy up so every event is in a category</small></span><i>›</i></a>' +
            row('📺', 'Connect a display', 'The Corsair XENEON EDGE (Windows or Raspberry Pi), a tablet, or a browser on this computer', link('go=devices')) +
                row('🖼', 'Want your wall planner full screen on the TV?', 'The whole year on a Fire TV or smart TV – Devices and Phones shows how', link('go=devices')) +
            row('📱', 'Connect your phones', 'The Family Admin and Family Dashboard apps – scan, then add to the home screen', link('go=phones')) +
            row('🔑', 'Get free keys for external data sources', 'Traffic, trains, buses, NASA, Spotify – step by step', link('go=keys')) +
            row('🎫', 'Add licence key', 'The licence key links the software to your original purchase', link('go=licence')) +
            row('✅', 'Check everything (diagnostics)', 'Run full diagnostics to check the widgets, settings and software', link('go=check')) +
            row('⟳', 'Software updates', 'The version of the Google script, and the loader file', link('update')) + '</div>');
    }
    function explain(t, html) { return '<details class="card explain" open><summary><b>ℹ️ ' + t + '</b></summary>' + html + '</details>'; }
    /** The "How … works" box at the top of a page that has no left-hand menu: open the first time, folded once you've closed it. */
    function howBox(key, t, html) {
        var seen = false; try { seen = !!localStorage.getItem('fdhow.' + key); } catch (e) { /* fine */ }
        return '<details class="card explain how" data-how="' + key + '"' + (seen ? '' : ' open') + '><summary><b>ℹ️ ' + t + '</b></summary>' + html + '</details>';
    }
    document.addEventListener('toggle', function (e) {
        var d = e.target; if (d && d.getAttribute && d.getAttribute('data-how') && !d.open) { try { localStorage.setItem('fdhow.' + d.getAttribute('data-how'), '1'); } catch (x) { /* fine */ } }
    }, true);
    /** Family: who's in it, their colours, who takes part in rewards. (Groups and categories are on the calendar page.) */
    var famEdit = null, famName = null;
    function renderFamCfg() {
        title('Family');
        var F = DATA.family || {}, PAL = ['#3fa9f5', '#f5a623', '#7ed321', '#a855f7', '#f472b6', '#22d3ee', '#facc15', '#fb7185', '#34d399', '#c084fc'];
        if (!famEdit) famEdit = (F.people || []).map(function (p) { return { name: p.name, was: p.name, colour: p.colour, rewards: !!p.points }; });
        var row = function (p, i) {
            return '<div class="fp-row" data-i="' + i + '"><input type="color" data-fc="' + i + '" value="' + esc(p.colour) + '" title="Their colour">' +
                '<input data-fn="' + i + '" maxlength="10" value="' + esc(p.name) + '" placeholder="Name" autocomplete="off">' +
                '<button type="button" class="ptb' + (p.rewards ? ' on' : '') + '" data-fr="' + i + '">⭐ Rewards</button>' +
                '<button class="cs-x" data-fx="' + i + '" title="Remove">✕</button></div>';
        };
        $('body').innerHTML = howBox('family', 'How the family works',
                '<p>Add up to <b>10 people</b>. Each has a colour of their own – it’s used for them on the calendar when they have their own place on its key – and you can change it.</p>' +
                '<p><b>⭐ Rewards</b>: tick it for anyone who takes part in the reward system (usually the children). They get points for Reward Tasks and Daily To-Dos, and their own Child’s Rewards widget to put on a screen. That’s the only thing it changes.</p>' +
                '<p>Grouping people for the calendar – “the children”, “Adam &amp; Eve” – is part of the calendar set-up: <a href="#" data-go="layout">Screens &amp; widgets</a> → your calendar page.</p>') +
            card('Your family’s name', '<p class="mute small">Shown on the Home page – e.g. “Smith” for “The Smith family”.</p><input id="fpName" maxlength="30" placeholder="e.g. Smith" value="' + esc(famName == null ? (DATA.familyName || '') : famName) + '" autocomplete="off">') +
            card('Everyone in the family', '<div id="fpRows">' + famEdit.map(row).join('') + '</div>' +
                (famEdit.length < 10 ? '<button class="btn fp-add" id="fpAdd">+ Add a person</button>' : '<p class="mute small">That’s the most (10).</p>') +
                '<div class="fp-notes"><p class="mute small">Ticking <b>⭐ Rewards</b> for someone includes them in the reward system – points, Reward Tasks, Daily To-Dos, with their own Child’s Rewards widget.</p>' +
                '<p class="mute small">Renaming someone keeps their points, tasks and calendar events. Taking someone out of rewards keeps their points, in case they come back.</p></div>' +
                '<div class="sheet-actions"><button class="btn good" id="fpSave">Save the family</button><button class="btn ghost" id="fpUndo">Undo changes</button></div>');
        $('fpRows').oninput = function (e) { var t = e.target, k;
            if ((k = t.getAttribute('data-fn')) !== null) famEdit[+k].name = t.value; else if ((k = t.getAttribute('data-fc')) !== null) famEdit[+k].colour = t.value; };
        $('fpRows').onclick = function (e) { var t;
            if ((t = e.target.closest('[data-fr]'))) { var p = famEdit[+t.getAttribute('data-fr')]; p.rewards = !p.rewards; t.classList.toggle('on', p.rewards); }
            else if ((t = e.target.closest('[data-fx]'))) { var q = famEdit[+t.getAttribute('data-fx')];
                if (q.was && !confirm('Take ' + (q.name || 'this person') + ' out of the family?' + (q.rewards ? ' Their points are kept.' : ''))) return;
                famEdit.splice(+t.getAttribute('data-fx'), 1); renderFamCfg(); } };
        if ($('fpAdd')) $('fpAdd').onclick = function () {
            var used = famEdit.map(function (p) { return p.colour; }), c = PAL.filter(function (x) { return used.indexOf(x) < 0; })[0] || PAL[famEdit.length % PAL.length];
            famEdit.push({ name: '', colour: c, rewards: false }); renderFamCfg();
            var ins = document.querySelectorAll('[data-fn]'); if (ins.length) ins[ins.length - 1].focus();
        };
        $('fpName').oninput = function () { famName = this.value; };
        $('fpUndo').onclick = function () { famEdit = null; famName = null; renderFamCfg(); };
        $('fpSave').onclick = function () {
            var list = famEdit.filter(function (p) { return p.name.trim(); });
            act({ action: 'saveFamilyPeople', people: list, familyName: $('fpName').value.trim() }, 'Family saved').then(function () { famEdit = null; famName = null; render(); }, function () {});
        };
    }
    /** Rewards: the reward system, a part at a time from the menu on the left. */
    /** solo: just the Reminders part, as its own page (the Reminders tab under Apps on the computer). */
    function renderRewards(sub, solo) {
        var s = DATA.state, pp = pointsPage();
        var nT = (DATA.tasks || []).length, nD = (DATA.todos || []).length, nR = (DATA.timetable || []).length;
        if (!DESK && !sub) sub = 'adjust';      // on the phone, open on the children's cards
        var cur = solo ? 'timetable' : sidePane('rewards', [['info', 'ℹ️', 'How rewards work'],
            ['-', 'Set up rewards'], ['tasks', '✅', 'Reward Tasks', 'Jobs that earn points'], ['todos', '☀️', 'Daily To-Dos', 'Daily or weekly checklists'],
            ['homework', '📚', 'Homework', 'Time targets and homework tasks'],
            ['remdisplay', IC('reminders', '🎒'), 'Reminder Display', 'On Child’s Rewards or not'], ['rules', '⚖️', 'Reward rules', 'Set up the main reward rules'],
            ['-', 'The children'], ['adjust', '✏️', 'Manual adjustments', 'Points by hand, statements']], sub === 'cards' ? 'adjust' : sub);
        title(solo ? 'Reminders' : 'Rewards');
        if (!s) { $('body').innerHTML = '<div class="empty">Loading…</div>'; return; }
        var flat = function (k) { return listFold(k).replace('<details class="card fold"', '<div class="card"').replace(/<summary>[\s\S]*?<\/summary>/, '').replace(/<\/details>$/, '</div>'); };
        var head = function (t, what) { return (solo ? '' : '<h2 class="pane-h">' + t + '</h2>') + (what ? '<p class="mute pane-what">' + what + '</p>' : ''); };
        var html = '';
        if (cur === 'info') html = explain('How rewards work',
                '<p>The reward system lets the children earn points and cash them in. Who takes part is ticked in <a href="#" data-go="famcfg">Family</a>; each of them has a card you can put on any screen (in <b>Screens</b>).</p>' +
                '<ul class="small"><li><b>Reward Tasks</b> – jobs that earn points, e.g. “Empty the dishwasher +20”. Each child sees their next three on their card and taps one when it’s done.</li>' +
                '<li><b>Daily To-Dos</b> – checklists with no points: daily ones for getting ready (teeth, dressed, bag), which start afresh each morning, and weekly ones (TTRS, drums practice) that reset on a day you choose.</li>' +
                '<li><b>Reminder Display</b> – whether each child’s reminders (set up on the <a href="#" data-go="reminders">Reminders</a> page) also show on their Child’s Rewards widget. The <b>Reminders</b> widget shows every child’s together.</li>' +
                '<li><b>Homework</b> – a homework time target for each child (minutes every day, or every week) and the homework tasks they need to do. They show on the <b>Child’s Homework</b> widget, where the child starts and stops a timer and ticks tasks off.</li>' +
                '<li><b>Reward rules</b> – how many points make a cash-in, what that’s worth, and the penalty buttons.</li>' +
                '<li><b>Manual adjustments</b> – add or take away points, override a balance, see a statement.</li></ul>');
        else if (cur === 'tasks') {
            var tasks = (DATA.tasks || []).slice().sort(function (a, b) { return (+a.Order || 999) - (+b.Order || 999); });
            var who = ['All'].concat((DATA.boys || []).map(function (b) { return b.Name; }).filter(Boolean));
            var trow = function (t) {
                return '<div class="tk-row' + (t.Active === false ? ' paused' : '') + '" data-id="' + esc(t.ID || '') + '"><span class="mv"><button type="button" data-tmv="-1" title="Move up">▲</button><button type="button" data-tmv="1" title="Move down">▼</button></span>' +
                    '<input data-tk="Task" maxlength="' + L().task + '" value="' + esc(t.Task || '') + '" placeholder="e.g. Tidy your bedroom" autocomplete="off">' +
                    '<input data-tk="Points" type="number" min="1" value="' + esc(t.Points || '') + '" placeholder="10">' +
                    '<select data-tk="Boy">' + who.map(function (n) { return '<option' + (n === (t.Boy || 'All') ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '</select>' +
                    '<select data-tk="Repeat">' + [['once', 'Once'], ['daily', 'Every day'], ['always', 'Always there']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === (t.Repeat || 'once') ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
                    '<button type="button" class="ptb' + (t.Active === false ? '' : ' on') + '" data-tact title="Untick to pause it – it stays here but isn’t shown">' + (t.Active === false ? '⏸ Paused' : '✔ On') + '</button>' +
                    '<button type="button" class="x" data-tx title="Delete this task">✕</button></div>';
            };
            html = head('Reward Tasks', 'Jobs that earn points. Each child sees their next three open tasks on their card, in this order. Once = gone when it’s done; Every day = back tomorrow; Always there = can be done any number of times.') +
                '<div class="card" id="fTasks"><h2>Your Reward Tasks</h2><p class="mute small card-sub">Points already earned stay when you change or delete a Reward Task.</p>' +
                '<div class="tk-row tk-head"><span></span><span>Task <small>max ' + L().task + '</small></span><span>Points</span><span>For who</span><span>Repeats</span><span></span><span></span></div>' +
                '<div id="tkRows">' + tasks.map(trow).join('') + '</div>' +
                '<div class="ladd-row"><button class="btn fp-add" id="tkAdd">+ Add a Reward Task</button></div>' +
                '<div class="sheet-actions"><button class="btn good" id="tkSave">Save Reward Tasks</button><button class="btn ghost" id="tkUndo">Undo changes</button></div></div>';
            setTimeout(function () {
                var rowsEl = $('tkRows'); if (!rowsEl) return;
                $('tkAdd').onclick = function () { rowsEl.insertAdjacentHTML('beforeend', trow({ Active: true })); var ins = rowsEl.querySelectorAll('[data-tk=Task]'); ins[ins.length - 1].focus(); };
                $('tkUndo').onclick = function () { render(); };
                rowsEl.onclick = function (e) { var t, r = e.target.closest('.tk-row');
                    if ((t = e.target.closest('[data-tmv]'))) { if (+t.getAttribute('data-tmv') < 0 && r.previousElementSibling) rowsEl.insertBefore(r, r.previousElementSibling); else if (+t.getAttribute('data-tmv') > 0 && r.nextElementSibling) rowsEl.insertBefore(r.nextElementSibling, r); }
                    else if ((t = e.target.closest('[data-tact]'))) { var on = !t.classList.contains('on'); t.classList.toggle('on', on); t.textContent = on ? '✔ On' : '⏸ Paused'; r.classList.toggle('paused', !on); }
                    else if (e.target.closest('[data-tx]')) { var nm = r.querySelector('[data-tk=Task]').value.trim(); if (!nm || confirm('Delete “' + nm + '”? Points already earned stay.')) r.remove(); }
                };
                $('tkSave').onclick = function () {
                    var list = Array.prototype.map.call(rowsEl.querySelectorAll('.tk-row'), function (r) {
                        var o = { ID: r.getAttribute('data-id') || '', Active: r.querySelector('[data-tact]').classList.contains('on') };
                        r.querySelectorAll('[data-tk]').forEach(function (i) { o[i.getAttribute('data-tk')] = i.value.trim(); });
                        return o;
                    }).filter(function (o) { return o.Task; });
                    act({ action: 'saveTasks', tasks: list }, 'Tasks saved').catch(function () {});
                };
            }, 0);
        }
        else if (cur === 'todos') html = head('Daily To-Dos', 'Checklists each child ticks off – no points. <b>Daily</b> ones (teeth, school bag) start afresh each morning, on the days you pick. <b>Weekly</b> ones (TTRS, Numbots, drums practice) stay ticked until they reset on the day you pick. The arrows put them in order (the order they show on the card).') + flat('todos');
        else if (cur === 'homework') {
            var kids = (DATA.boys || []).map(function (b) { return b.Name; }).filter(Boolean);
            var tg = {}; (DATA.hwTargets || []).forEach(function (t) { tg[t.Boy] = t; });
            var hwk = (DATA.homework || []).filter(function (t) { return !t.Done; });
            var PEROPT = [['day', 'every day'], ['week', 'every week (Mon–Sun)'], ['week-fri', 'every week (Fri–Thu)']];
            var tgRow = function (n) {
                var t = tg[n] || { Minutes: 0, Per: 'day' };
                return '<div class="tk-row hwt-row" data-boy="' + esc(n) + '"><b class="hwt-name">' + esc(n) + '</b>' +
                    '<input data-hwt="Minutes" type="number" min="0" max="600" step="5" value="' + esc(t.Minutes || '') + '" placeholder="0">' +
                    '<span class="mute small">minutes</span>' +
                    '<select data-hwt="Per">' + PEROPT.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === (t.Per || 'day') ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>';
            };
            var who = ['All'].concat(kids);
            var hrow = function (t) {
                return '<div class="tk-row hw-row" data-id="' + esc(t.ID || '') + '"><span class="mv"><button type="button" data-tmv="-1" title="Move up">▲</button><button type="button" data-tmv="1" title="Move down">▼</button></span>' +
                    '<input data-hw="Task" maxlength="' + (L().hwTask || 40) + '" value="' + esc(t.Task || '') + '" placeholder="e.g. Maths – fractions sheet" autocomplete="off">' +
                    '<select data-hw="Boy">' + who.map(function (n) { return '<option' + (n === (t.Boy || 'All') ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '</select>' +
                    '<input data-hw="Due" type="date" value="' + esc(t.Due || '') + '" title="Due date (optional)">' +
                    '<button type="button" class="x" data-tx title="Delete this homework task">✕</button></div>';
            };
            html = head('Homework', 'A homework time target for each child, and the homework tasks they need to do. Both show on the <b>Child’s Homework</b> widget (add it in <b>Screens</b>): the child taps Start, the timer counts towards the target, and they tick tasks off when they’re done.') +
                (kids.length ? '' : '<div class="card"><p class="mute">No children are in the reward system yet – tick them in <a href="#" data-go="famcfg">Family</a>.</p></div>') +
                '<div class="card" id="fHwT"><h2>Homework time targets</h2><p class="mute small card-sub">Leave it at 0 for no target. A weekly target starts afresh on its first day – Monday, or Friday.</p>' +
                '<div id="hwtRows">' + kids.map(tgRow).join('') + '</div></div>' +
                '<div class="card" id="fHw"><h2>Homework tasks</h2><p class="mute small card-sub">A ticked task shows as done until the end of that day, then goes. Save keeps the time targets above too.</p>' +
                '<div class="tk-row hw-row tk-head"><span></span><span>Homework <small>max ' + (L().hwTask || 40) + '</small></span><span>For who</span><span>Due <small>optional</small></span><span></span></div>' +
                '<div id="hwRows">' + hwk.map(hrow).join('') + '</div>' +
                '<div class="ladd-row"><button class="btn fp-add" id="hwAdd">+ Add homework</button></div>' +
                '<div class="sheet-actions"><button class="btn good" id="hwSave">Save homework</button><button class="btn ghost" id="hwUndo">Undo changes</button></div></div>';
            setTimeout(function () {
                var rowsEl = $('hwRows'); if (!rowsEl) return;
                $('hwAdd').onclick = function () { rowsEl.insertAdjacentHTML('beforeend', hrow({})); var ins = rowsEl.querySelectorAll('[data-hw=Task]'); ins[ins.length - 1].focus(); };
                $('hwUndo').onclick = function () { render(); };
                rowsEl.onclick = function (e) { var t, r = e.target.closest('.tk-row');
                    if ((t = e.target.closest('[data-tmv]'))) { if (+t.getAttribute('data-tmv') < 0 && r.previousElementSibling) rowsEl.insertBefore(r, r.previousElementSibling); else if (+t.getAttribute('data-tmv') > 0 && r.nextElementSibling) rowsEl.insertBefore(r.nextElementSibling, r); }
                    else if (e.target.closest('[data-tx]')) { var nm = r.querySelector('[data-hw=Task]').value.trim(); if (!nm || confirm('Delete “' + nm + '”?')) r.remove(); }
                };
                $('hwSave').onclick = function () {
                    var targets = Array.prototype.map.call($('hwtRows').querySelectorAll('.tk-row'), function (r) {
                        return { Boy: r.getAttribute('data-boy'), Minutes: +r.querySelector('[data-hwt=Minutes]').value || 0, Per: r.querySelector('[data-hwt=Per]').value };
                    });
                    var tasks = Array.prototype.map.call(rowsEl.querySelectorAll('.tk-row'), function (r) {
                        var o = { ID: r.getAttribute('data-id') || '' };
                        r.querySelectorAll('[data-hw]').forEach(function (i) { o[i.getAttribute('data-hw')] = i.value.trim(); });
                        return o;
                    }).filter(function (o) { return o.Task; });
                    act({ action: 'saveHomework', targets: targets, tasks: tasks }, 'Homework saved').catch(function () {});
                };
            }, 0);
        }
        else if (cur === 'timetable') html = flat('timetable');      // its own page: the "How reminders work" box explains it
        else if (cur === 'remdisplay') html = head('Reminder Display', 'Whether each child’s reminders show on their Child’s Rewards widget, on the day and from the evening before.') +
            '<div class="card" id="remDispBox"><h2>On the Child’s Rewards widgets</h2>' + (pp ? fields(pageTypeOf('boys').settings.filter(function (f) { return f.k === 'ShowReminders'; }), pp.settings || {}) : '') +
                '<p class="mute small">To add or change reminders (PE kit, library books…), go to the <a href="#" data-go="reminders">Reminders</a> page. The <b>Reminders</b> widget shows everyone’s together, whatever you choose here.</p>' +
                '<div class="sheet-actions"><button class="btn good" id="remDispSave">Save reminder display</button></div></div>';
        else if (cur === 'rules') html = head('Reward rules', 'How many points make a cash-in, what it’s worth, and the penalty and credit buttons on each child’s card.') +
            '<div class="card" id="rulesBox"><h2>The rules</h2>' + (pp ? fields(pageTypeOf('boys').settings.filter(function (f) { return f.k !== 'PenaltyOptions' && f.k !== 'TomorrowFrom' && f.k !== 'ShowReminders'; }), pp.settings || {}) : '') +
                '<h3 class="sub-h">Penalty and credit buttons</h3><p class="mute small">Quick buttons on each child’s card – a <b>penalty</b> takes points away, a <b>credit</b> gives them. Up to four.</p><div class="pens-ed" id="pensEd"></div>' +
                '<input type="hidden" data-f="PenaltyOptions" id="pensVal" value="' + esc(((pp || {}).settings || {}).PenaltyOptions || '10,20,50') + '">' +
                '<div class="sheet-actions"><button class="btn good" id="rulesSave">Save the rules</button><button class="btn ghost" id="rulesUndo">Undo changes</button></div></div>';
        else html = head('Manual adjustments', 'Put a child’s points right by hand – it goes on their statement. Below, each child’s card as it shows on the dashboard (you can tick things off and give points there too).') +
            '<div class="card">' + s.boys.map(function (b, bi) {
                return '<div class="adj-row"><span class="dot" style="background:' + esc(b.colour) + '"></span><b>' + esc(b.name) + '</b><span class="adj-bal">' + b.balance + ' points</span>' +
                    '<button class="btn ghost sm" data-bonus="' + bi + '">Add or take away points</button><button class="btn ghost sm" data-setbal="' + bi + '">Override the balance</button><button class="btn ghost sm" data-stmt="' + bi + '">See statement</button></div>';
            }).join('') + '</div><h3 class="sec">As on the dashboard</h3><div class="boys-row">' + boysCards() + '</div>';
        if (solo) html = howBox('reminders', 'How reminders work', '<p>Reminders are things a person needs on a day – PE kit, recorder, library books. Each one is every week on the days you pick, or on one date. All reminders display in the <b>Reminders</b> widget. If they relate to a child, they also show on that child’s Child’s Rewards widget, unless you turn that off in <a href="#" data-go="rewards/remdisplay">Rewards → Reminder Display</a>.</p>') + html;
        $('body').innerHTML = html;
        $('body').onclick = function (e) {
            var el = e.target.closest('[data-setbal]');
            if (el) { balanceSheet(s.boys[+el.getAttribute('data-setbal')]); return; }
            if (e.target.closest('#f_todos, #f_timetable')) return;
            pointsClick(e);
        };
        if ($('newTask')) $('newTask').onclick = function () { taskSheet(null); };
        if (cur === 'todos' || cur === 'timetable') wireListFold(cur);
        if ($('pensEd')) {      // points buttons: penalties (−) and credits (+), add and remove, no commas
            var drawPens = function () {
                var list = String($('pensVal').value).split(',').map(function (x) { x = x.trim(); var n = Math.abs(parseInt(x, 10)); return n ? (/^\+/.test(x) ? n : -n) : 0; }).filter(Boolean);
                $('pensEd').innerHTML = list.map(function (n, i) { return '<span class="pen-chip' + (n > 0 ? ' credit' : '') + '">' + (n > 0 ? '+' + n : '−' + -n) + '<button data-pdel="' + i + '" title="Remove">✕</button></span>'; }).join('') +
                    (list.length < 4 ? '<span class="pen-add"><select id="penSign" style="width:auto;margin:0"><option value="-1">− Penalty</option><option value="1">+ Credit</option></select><input id="penNew" type="number" min="1" max="500" placeholder="e.g. 30"><button class="btn sm" id="penAdd">+ Add a button</button></span>' : '');
                var put = function () { $('pensVal').value = list.map(function (n) { return n > 0 ? '+' + n : String(n); }).join(','); drawPens(); };
                $('pensEd').onclick = function (e) {
                    var d = e.target.closest('[data-pdel]');
                    if (d) { list.splice(+d.getAttribute('data-pdel'), 1); put(); }
                    if (e.target.closest('#penAdd')) { var n = Math.abs(parseInt($('penNew').value, 10)); if (!n) return; list.push(n * Number($('penSign').value)); list.sort(function (a, b) { return a - b; }); put(); }
                };
            };
            drawPens();
        }
        if ($('rulesUndo')) $('rulesUndo').onclick = function () { render(); };
        if ($('remDispSave')) $('remDispSave').onclick = function () {
            var c = $('remDispBox').querySelector('[data-f=ShowReminders]');
            act({ action: 'savePage', page: { id: pp.id, settings: { ShowReminders: !!(c && c.checked) } } }, 'Saved – the screen updates within a minute').then(function () { (pp.settings = pp.settings || {}).ShowReminders = !!(c && c.checked); }, function () {});
        };
        if ($('rulesSave')) $('rulesSave').onclick = function () {
            var vals = {}; Array.prototype.forEach.call($('rulesBox').querySelectorAll('[data-f]'), function (i) { vals[i.getAttribute('data-f')] = i.type === 'checkbox' ? i.checked : i.value.trim(); });
            act({ action: 'savePage', page: { id: pp.id, settings: vals } }, 'Saved – the screen updates within a minute');
        };
    }
    function balanceSheet(b) {
        sheet('<h2>Set ' + esc(b.name) + '’s balance</h2><p class="mute">Now ' + b.balance + ' points. The change goes on their statement as an adjustment.</p>' +
            '<label>New balance</label><input id="nbPts" type="number" inputmode="numeric" value="' + b.balance + '">' +
            '<div class="sheet-actions"><button class="btn ghost" id="nbCancel">Cancel</button><button class="btn good" id="nbSave">Save the balance</button></div>');
        $('nbCancel').onclick = closeSheet;
        $('nbSave').onclick = function () {
            var n = Math.round(Number($('nbPts').value)), d = n - b.balance;
            if (isNaN(n) || n < 0) { FD.toast('Enter a balance of 0 or more', true); return; }
            closeSheet(); if (!d) return;
            act({ action: 'adjust', boy: b.name, points: d, reason: 'Balance set to ' + n }, b.name + ': ' + n + ' points', true);
        };
    }
    /**
     * A page with a menu down the left (Rewards, Advanced): the first item tells you about the page; clicking an item
     * opens it on the right. The right-hand side becomes "body" while it's showing, so each section draws as usual.
     */
    function sidePane(tab, items, sub) {
        var real = items.filter(function (i) { return i[0] !== '-'; }), cur = real.some(function (i) { return i[0] === sub; }) ? sub : real[0][0];
        var outer = $('body');
        outer.innerHTML = '<div class="pane pane-' + tab + '"><nav class="pane-nav">' + items.map(function (i) {
            return i[0] === '-' ? '<div class="pn-h">' + esc(i[1]) + '</div>' : '<a class="pn' + (i[0] === 'info' ? ' pn-info' : '') + (i[0] === cur ? ' on' : '') + '" href="#/' + tab + '/' + i[0] + '"><span class="pn-i">' + i[1] + '</span><span class="pn-t"><b>' + esc(i[2]) + '</b>' + (i[3] || i[0] === 'info' ? '<small>' + esc(i[3] || 'Start here') + '</small>' : '') + '</span></a>';
        }).join('') + '</nav><div class="pane-body" id="paneIn"></div></div>';
        outer.id = 'bodyOuter'; $('paneIn').id = 'body';
        if (!DESK || PHONE) { var on = outer.querySelector('.pn.on'); if (on && on.scrollIntoView) setTimeout(function () { on.scrollIntoView({ inline: 'center', block: 'nearest' }); }, 0); }      // the phone's button row
        return cur;
    }
    /** Advanced: the settings that aren't screens, family or rewards – in a menu down the left. */
    function renderAdvanced(sub) {
        var line = function (k) { try { return sectionLine(k); } catch (e) { return ''; } };
        // Each with a short grey line – a warning instead when something needs doing
        var warn = function (k, plain) { var l = line(k); return /^⚠/.test(l) ? l : plain; };
        var items = [['info', 'ℹ️', 'How System works'],
            ['-', 'Settings'], ['places', '📍', 'Locations & home', warn('places', 'Home and other places')], ['keys', '🔑', 'External data keys', /^⚠/.test(line('keys')) ? '⚠ Keys needed' : 'Free keys for live data'],
            ['screen', '🌙', 'Display Sleep', 'Day, dimming and night hours'], ['licence', '🎫', 'Licence', /^⚠/.test(line('licence')) ? '⚠ Needs attention' : 'Your licence key'], ['updates', '⟳', 'Software updates', DATA.autoUpdate ? 'Version ' + (DATA.scriptVersion || '?') : '⚠ Automatic updates off'],
            ['-', 'My data'], ['mydata', '🗂️', 'My data (Google)', 'Your family’s Google Sheet'],
            ['-', 'My devices'], ['devices', '📱', 'Devices and Phones', 'Displays and phones'],
            ['-', 'Support'], ['support', '🩺', 'About & diagnostics', 'Versions and reports']];
        if (sub === 'system') sub = 'screen';
        var cur = sidePane('advanced', items, sub);
        if (cur !== 'info') { renderSection(cur); return; }
        title('System');
        $('body').innerHTML = explain('How System works',
            '<p>The settings you’ll rarely need – everything that isn’t the screens, the family or rewards. Pick one on the left.</p>' +
            '<ul class="small"><li><b>Locations &amp; home</b> – your home address, and the places widgets use (stations, routes, schools…).</li>' +
            '<li><b>External data (API) keys</b> – free keys some widgets need for live data: traffic, trains, buses, NASA, Spotify.</li>' +
            '<li><b>Display Sleep</b> – when the display dims and sleeps at night.</li><li><b>Licence</b> – your licence key.</li><li><b>Software updates</b> – the version of the Google script, and automatic updates.</li>' +
            '<li><b>My data</b> – your family’s information lives in a Google Sheet in your own Google account: your access code, starting afresh, moving to another account.</li>' +
            '<li><b>Devices</b> – the displays and phones connected to your dashboard, and connecting another.</li>' +
            '<li><b>About &amp; diagnostics</b> – every version number, what’s new, and a report to send if something goes wrong.</li></ul>') +
            '<p class="mute small">houserunner.app · Google script ' + esc(DATA.scriptVersion || '?') + '</p>';
    }
    function renderHelp() {
        title('Help');
        $('body').innerHTML = '<div class="frame-bar"><a class="link" href="' + esc(helpUrl()) + '" target="_blank" rel="noopener">Open in a new tab ↗</a></div><iframe class="desk-frame" src="' + esc(helpUrl()) + '" title="Help"></iframe>';
    }
    /** Feedback, a feature request or a support request – sent to HouseRunner support (through the family's own
     * Google script, which adds the licence key and installation number). Below: what you've sent and where it's up to. */
    var FB_KINDS = [['Support request', '🛠', 'Something isn’t working'], ['Feature request', '💡', 'An idea for something new'], ['Feedback', '💬', 'Tell us what you think']];
    function renderFeedback(sub) {
        title('Feedback and support');
        var kind = sub === 'support' ? 'Support request' : sub === 'idea' ? 'Feature request' : sub === 'feedback' ? 'Feedback' : (renderFeedback.kind || 'Support request');
        renderFeedback.kind = kind;
        $('body').innerHTML = '<div class="fb-wrap">' + card('Send something to HouseRunner support',
            '<div class="fb-kinds">' + FB_KINDS.map(function (k) { return '<button type="button" class="fb-kind' + (k[0] === kind ? ' on' : '') + '" data-kind="' + k[0] + '"><span>' + k[1] + '</span><b>' + k[0] + '</b><small>' + k[2] + '</small></button>'; }).join('') + '</div>' +
            '<label for="fbSubj">Subject</label><input id="fbSubj" maxlength="120" placeholder="' + (kind === 'Support request' ? 'e.g. The traffic widget says it can’t find my route' : kind === 'Feature request' ? 'e.g. A widget for the tide times' : 'In a few words') + '">' +
            '<label for="fbMsg">' + (kind === 'Support request' ? 'What’s happening – and what you expected' : 'Tell us more') + '</label><textarea id="fbMsg" rows="6" maxlength="8000"></textarea>' +
            '<label for="fbMail">Your email <span class="mute small">(optional – so support can reply by email; replies also show below)</span></label><input id="fbMail" type="email" maxlength="120" autocomplete="email">' +
            (kind === 'Support request' ? '<label class="tog"><input type="checkbox" id="fbDiag" checked><span>Attach a diagnostics report (recommended) – it shows support exactly what’s going on. Your access code, keys, addresses and names in it are locked so only support can read them.</span></label>' : '') +
            '<button class="btn wide" id="fbSend">Send</button><div id="fbOut"></div>') +
            card('What you’ve sent', '<div id="fbMine" class="mute">Looking…</div>') + '</div>';
        $('body').querySelector('.fb-kinds').onclick = function (e) { var b = e.target.closest('[data-kind]'); if (!b) return; renderFeedback.kind = b.getAttribute('data-kind'); renderFeedback(''); };
        $('fbSend').onclick = function () {
            var b = this, subj = $('fbSubj').value.trim(), msg = $('fbMsg').value.trim(), mail = $('fbMail').value.trim(), diag = $('fbDiag') && $('fbDiag').checked;
            if (!subj && !msg) { FD.toast('Write something first', true); return; }
            if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { FD.toast('That email address doesn’t look right', true); return; }
            b.disabled = true; b.textContent = diag ? '⏳ Making the diagnostics report… (up to a minute)' : '⏳ Sending…';
            (diag ? FD.get('diagnostics', { app: FD.VERSION }, 240000).then(buildReport) : Promise.resolve('')).then(function (report) {
                b.textContent = '⏳ Sending…';
                return FD.post({ action: 'feedback', type: kind, subject: subj, message: msg, email: mail, report: report });
            }).then(function (d) {
                $('fbOut').innerHTML = '<p class="pos"><b>✔ Sent – thank you.</b> Your reference is <b>' + esc(d.ref) + '</b>. Replies show below.</p>';
                $('fbSubj').value = ''; $('fbMsg').value = ''; b.disabled = false; b.textContent = 'Send another';
                fbMine();
            }, function (e) { b.disabled = false; b.textContent = 'Send'; $('fbOut').innerHTML = '<p class="bad">Couldn’t send it: ' + esc(e.message) + '</p>'; });
        };
        fbMine();
    }
    function fbMine() {
        FD.post({ action: 'myFeedback' }).then(function (d) {
            if (!$('fbMine')) return;
            $('fbMine').classList.remove('mute');
            $('fbMine').innerHTML = (d.rows || []).length ? d.rows.map(function (r) {
                var done = r.status === 'Resolved' || r.status === 'Closed';
                return '<div class="fb-row"><div class="fb-rh"><b>' + esc(r.subject || r.type) + '</b><span class="fb-st' + (done ? ' done' : '') + '">' + esc(r.status) + '</span></div>' +
                    '<div class="mute small">' + esc(r.type) + ' · ' + esc(r.ref) + ' · sent ' + esc(r.date) + (r.updated && r.updated !== r.date ? ' · updated ' + esc(r.updated) : '') + '</div>' +
                    (r.reply ? '<div class="fb-reply"><b>Support replied:</b> ' + esc(r.reply) + '</div>' : '') + '</div>';
            }).join('') : '<p class="mute">Nothing yet.</p>';
        }, function (e) { if ($('fbMine')) $('fbMine').textContent = 'Couldn’t check just now (' + e.message + ').'; });
    }
    /** The calendar app, on the computer – with a switch between calendar pages when there's more than one. */
    /** ⚙ Widgets → Calendar: a plain list of what's coming up, and a form to add an event. (The calendar itself is on the dashboard.) */
    var CALV = { data: null, page: null, at: 0 };
    function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
    function renderCalApp() {
        title('Calendar');
        var cps = (DATA.pages || []).filter(function (p) { return p.type === 'calendar'; }), cur = '';
        try { cur = localStorage.getItem('fdadmin.calPage') || ''; } catch (e) { /* fine */ }
        if (!cps.some(function (p) { return p.id === cur; })) cur = cps.length ? cps[0].id : '';
        var today = new Date(); today.setHours(0, 0, 0, 0);
        var end = new Date(today.getTime() + 35 * 86400000), D = CALV.page === cur ? CALV.data : null;
        var addable = D ? D.addable || [] : [];
        var days = D ? Object.keys(D.days || {}).sort() : [];
        var list = !D ? '<div class="empty">Loading…</div>' : !days.length ? '<p class="mute">Nothing in the next five weeks.</p>' : days.map(function (k) {
            var dd = new Date(k + 'T12:00:00'), lab = k === ymd(today) ? 'Today' : k === ymd(new Date(today.getTime() + 86400000)) ? 'Tomorrow' : nice(k);
            return '<div class="ev-day"><h3>' + esc(lab) + '</h3>' + D.days[k].map(function (e, n) {
                return '<div class="ev-row"><span class="ev-dot" style="background:' + esc(e.c || '#888') + '"></span><span class="ev-cat">' + esc(e.cat || '') + '</span><span class="ev-t"><b>' + esc(e.t) + '</b>' + (e.time ? '<span class="ev-time">' + esc(e.time) + '</span>' : '') + '</span>' +
                    '<button class="ev-x" title="Delete this event" data-del="' + esc(k) + '|' + n + '">✕</button>' + '</div>';
            }).join('') + '</div>';
        }).join('');
        $('body').innerHTML = howBox('calendar', 'How the calendar works', '<p>Add an event here and it goes into your family’s Google Calendar – choose who or what it’s for, and it gets that person’s or group’s colour on the dashboard. Below are the next five weeks; ✕ deletes an event.</p>' +
            '<p class="small">The colours, the categories and which Google Calendar each calendar page shows are set on the calendar page in <a href="#" data-go="layout">Screens</a>.</p>') +
            (cps.length > 1 ? '<div class="seg lseg" id="calPick">' + cps.map(function (p) { return '<button class="' + (p.id === cur ? 'on' : '') + '" data-cp="' + esc(p.id) + '">' + esc(p.title) + '</button>'; }).join('') + '</div>' : '') +
            card('Add an event', '<div class="ev-form">' +
                '<label><span>What</span><input id="evT" maxlength="120" placeholder="e.g. Dentist"></label>' +
                '<label><span>Who or what for</span><select id="evC">' + (addable.length ? addable.map(function (a) { return '<option>' + esc(a.name) + '</option>'; }).join('') : '<option value="">…</option>') + '</select></label>' +
                '<label><span>Day <b class="ev-nice" id="evSn">' + esc(nice(ymd(today))) + '</b></span><input type="date" id="evS" value="' + ymd(today) + '"></label>' +
                '<label><span>Until <span class="mute small">(optional)</span> <b class="ev-nice" id="evEn"></b></span><input type="date" id="evE"></label>' +
                '<label><span>Time <span class="mute small">(blank = all day)</span></span><input type="time" id="evH"></label>' +
                '<label class="ev-wide"><span>Notes <span class="mute small">(optional)</span></span><input id="evN" maxlength="300"></label></div>' +
                '<div class="ladd-row"><button class="btn" id="evAdd">+ Add an event</button></div>') +
            card('Coming up', '<p class="mute small">The next five weeks. The full calendar – week, month and year – is on the <a href="' + esc(appsRoot()) + 'dashboard/" target="_blank" rel="noopener">dashboard</a>.</p>' + list);
        // The chosen dates written the family's way (the date boxes follow the computer's own language)
        ['evS', 'evE'].forEach(function (k) { if ($(k)) $(k).oninput = function () { $(k + 'n').textContent = this.value ? nice(this.value) : ''; }; });
        if ($('calPick')) $('calPick').onclick = function (e) { var b = e.target.closest('[data-cp]'); if (!b) return; try { localStorage.setItem('fdadmin.calPage', b.getAttribute('data-cp')); } catch (x) { /* fine */ } render(); };
        var fetchCal = function () {
            var q = { start: ymd(today), end: ymd(end) }; if (cur) q.page = cur;
            FD.get('calendar', q).then(function (d) { CALV = { data: d, page: cur, at: Date.now() }; if (route().tab === 'calendar' && !hasEdits()) render(); }, function (e) { FD.toast(e.message, true); });
        };
        if (!D || Date.now() - CALV.at > 120000) fetchCal();
        $('evAdd').onclick = function () {
            var b = this, t = $('evT').value.trim(); if (!t) { FD.toast('Give the event a name', true); return; }
            var q = { action: 'addEvent', title: t, category: $('evC').value, start: $('evS').value, end: $('evE').value || $('evS').value, time: $('evH').value, note: $('evN').value.trim() };
            if (cur) q.page = cur;
            b.disabled = true; b.textContent = '⏳ Adding…';
            FD.post(q).then(function () { FD.toast('Added'); CALV.at = 0; fetchCal(); render(); }, function (e) { FD.toast(e.message, true); b.disabled = false; b.textContent = '+ Add an event'; });
        };
        $('body').querySelectorAll('[data-del]').forEach(function (x) {
            x.onclick = function () {
                var k = x.getAttribute('data-del').split('|'), e = D.days[k[0]][+k[1]];
                var all = e.rec && confirm('“' + e.t + '” repeats. Delete every one? (Cancel deletes just this one.)');
                if (!e.rec && !confirm('Delete “' + e.t + '”?')) return;
                FD.post({ action: 'deleteEvent', id: e.id, cal: e.cal, s: e.s, all: all }).then(function () { FD.toast('Deleted'); CALV.at = 0; fetchCal(); }, function (er) { FD.toast(er.message, true); });
            };
        });
    }
    /** On the phone: a page that's on the computer website instead. */
    function renderOnComputer(what) {
        title(what);
        $('body').innerHTML = card('💻 This is on the computer', '<p><b>' + esc(what) + '</b> is on <b>houserunner.app</b>, the website for computers. On a computer, open:</p>' +
            '<div class="desk-addr">' + esc(deskShort()) + '</div>' +
            '<p class="mute small">The first time, it shows a code: type it on this phone in <b>More → Connect a display</b>, or open it on the computer you used for setup.</p>' +
            '<button class="btn ghost wide" id="deskCopy">Copy the address</button>');
        $('deskCopy').onclick = function () { (navigator.clipboard ? navigator.clipboard.writeText(deskUrl()) : Promise.reject()).then(function () { FD.toast('Copied'); }, function () { prompt('Copy this address:', deskUrl()); }); };
    }
    function deskCard() {
        return card('💻 Everything else is at houserunner.app', '<p class="small">The Setup wizard, which widgets go on which screen, the family, the calendar’s categories, locations, data keys and your Google data are at <b>houserunner.app</b>, on a computer:</p>' +
            '<div class="desk-addr">' + esc(deskShort()) + '</div>');
    }

    /* ================================================================ notices: licence, privacy, weak code, updates */

    var LATEST = null, privacyOpen = false;
    function newer(a, b) {
        var x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number);
        for (var i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
        return false;
    }
    fetch('../version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (v) { LATEST = v; render(); }).catch(function () {});
    function notices() {
        if (!DATA || !('privacyAccepted' in DATA)) return '';
        var out = '', L = DATA.licence, r = route();
        if (loadErr && !fresh) out += '<div class="banner warn"><b>Can’t reach your family’s Google Sheet</b> – this shows what was saved on this ' + (DESK ? 'computer' : 'phone') + ', and changes can’t be saved. ' +
            '<button class="link" data-retry>Try again</button> · <button class="link" data-out>Disconnect this ' + (DESK ? 'computer' : 'phone') + '</button></div>';
        if (L && L.required && !L.ok && r.s !== 'licence') out += '<div class="banner warn"><b>🎫 ' + esc(L.message) + '</b> <button class="link" data-go="s/licence">Add your key</button></div>';
        else if (L && L.state === 'trial' && r.tab === 'family' && !r.w && !r.pts) out += '<div class="banner">' + esc(L.message) + ' <button class="link" data-go="s/licence">Add your key</button></div>';
        if (DATA.moving && r.s !== 'updates') out += '<div class="banner warn"><b>Moving to a new Sheet isn’t finished.</b> <button class="link" data-go="s/updates">What to do</button></div>';
        else if (DESK && DATA.versions && DATA.versions.warn && r.s !== 'updates' && !r.w) out += '<div class="banner warn"><b>The Google script has used ' + DATA.versions.used + ' of its ' + DATA.versions.max + ' saved versions.</b> <button class="link" data-go="s/updates">Sort it out</button></div>';
        if (DATA.codeWeak && r.tab === 'family' && !r.w && !r.pts) out += '<div class="banner warn"><b>Your access code is weak.</b> <button class="link" data-go="s/mydata">Fix it</button></div>';
        if (LATEST && DATA.scriptVersion && newer(LATEST.script, DATA.scriptVersion) && r.s !== 'updates' && !r.w && (r.tab === 'layout' || r.tab === 'settings'))
            out += '<div class="banner"><b>Google script update available</b> (' + esc(LATEST.script) + '). <button class="link" data-go="s/updates">Update now</button></div>';
        return out;
    }
    function privacyCheck() {
        var P = window.FD_PRIVACY;
        if (!P || !DATA || !fresh || !('privacyAccepted' in DATA) || DATA.privacyAccepted === P.version || privacyOpen) return;
        privacyOpen = true;
        sheet('<h2>' + (DATA.privacyAccepted ? 'The privacy notice has changed' : 'Privacy notice') + '</h2><ul class="pvl">' + P.summary.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>' +
            '<details class="adv"><summary>Read the full notice</summary><div class="pv-full">' + P.full + '</div></details>' +
            '<p class="mute small">Version ' + esc(P.version) + ', ' + esc(P.updated) + '.</p>' +
            '<div class="sheet-actions"><button class="btn good" id="pvOk">I accept</button></div>');
        $('sheetBg').onclick = null;     // must be accepted
        $('pvOk').onclick = function () {
            act({ action: 'acceptPrivacy', version: P.version, who: 'Family Admin app' }, 'Thank you').then(function () {
                DATA.privacyAccepted = P.version; privacyOpen = false;
                $('sheetBg').onclick = function (e) { if (e.target === $('sheetBg')) closeSheet(); };
                closeSheet(); load();
            }, function (e) {
                var b = $('pvOk'); if (!b) return;
                b.textContent = 'Try again';
                if (!$('pvErr')) b.insertAdjacentHTML('beforebegin', '<p class="small" id="pvErr" style="color:#f87171">Couldn’t save to your Google Sheet (' + esc(e.message) + '). Check the Sheet still exists, then try again – or <button class="link" id="pvOut">disconnect this ' + (DESK ? 'computer' : 'phone') + '</button>.</p>');
                $('pvOut').onclick = function () { privacyOpen = false; closeSheet(); disconnectHere(); };
            });
        };
    }

    /* ================================================================ helpers */

    /** A link into the setup app at one step, already connected to this family's Sheet. */
    function setupLink(step) {
        var c = FD.config(), base = guideUrl();
        return base + '#api=' + encodeURIComponent(c.url) + '&code=' + encodeURIComponent(c.code) + '&go=' + step + (step === 'welcome' ? '' : '&only');
    }
    function L() { return (DATA && DATA.limits) || { reminder: 12, boyName: 10, task: 32, todo: 32, destination: 16, reason: 30, maxPoints: 999 }; }
    function typeOf(t) { return (DATA.types || []).filter(function (x) { return x.type === t; })[0] || { name: t, icon: '', settings: [], sizes: ['full'] }; }
    function pageTypeOf(t) { return (DATA.pageTypes || []).filter(function (x) { return x.type === t; })[0] || { name: t, settings: [] }; }
    function pageOf(id) { return (DATA.pages || []).filter(function (p) { return p.id === id; })[0]; }
    function widgetOf(id) { return (DATA.widgets || []).filter(function (w) { return w.id === id; })[0]; }
    function widgetsOn(pid) { return (DATA.widgets || []).filter(function (w) { return w.page === pid; }); }
    function calPage() { return (DATA.pages || []).filter(function (p) { return p.type === 'calendar'; })[0]; }
    function pointsPage() { return (DATA.pages || []).filter(function (p) { return p.type === 'boys'; })[0]; }
    /** Points are in use: a child widget on a screen (or, on an older layout, the points page showing). */
    function pointsOn() { var pp = pointsPage(); return (DATA.widgets || []).some(function (w) { return w.type === 'child'; }) || !!(pp && pp.show !== false); }
    function lines(v) { return String(v || '').split('\n').map(function (l) { return l.split('|')[0].trim(); }).filter(Boolean); }
    var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    function nice(ymd) { var d = FD.parse(ymd); return DOW[d.getDay()] + ' ' + FD.dm(d.getDate(), d.getMonth()); }
    function daysTo(ymd) { var d = FD.parse(ymd), t = new Date(); t = new Date(t.getFullYear(), t.getMonth(), t.getDate()); return Math.round((d - t) / 864e5); }
    function wx(code) {
        code = +code;
        return code === 0 ? '☀️' : code <= 2 ? '🌤️' : code === 3 ? '☁️' : code === 45 || code === 48 ? '🌫️' : code >= 95 ? '⛈️' : code >= 80 ? '🌦️' : code >= 71 && code <= 77 ? '❄️' : code >= 51 ? '🌧️' : '☁️';
    }
    function card(h, body, cls) { return '<section class="card' + (cls ? ' ' + cls : '') + '">' + (h ? '<h2>' + h + '</h2>' : '') + body + '</section>'; }

    /* ================================================================ home */

    // Widgets with something to show or do in the app. ('do' = everyday things you add to or change.)
    var GLANCE = { birthdays: 1, weather: 1, traffic: 1, trains: 1, agenda: 1, bins: 1, countdown: 1, news: 1, flights: 1, bus: 1, photos: 1, apod: 1, words: 1, quote: 1, spotify: 1 };
    var EVERYDAY = { memo: 1, list: 1, todo: 1, whereabouts: 1 };

    /** One widget of each kind (two Memo widgets show the same notes; two lists of the same name are one list). */
    function distinct(filter) {
        var seen = {};
        return (DATA.widgets || []).filter(function (w) {
            if (!filter(w) || (!w.show && !filter.hidden)) return false;
            var k = w.type === 'memo' ? 'memo' : w.type === 'list' ? 'list:' + String(w.settings.ListName || '').toLowerCase() : w.type === 'photos' ? 'photos:' + (w.settings.DriveFolder || w.settings.AlbumLink) : w.id;
            if (seen[k]) return false; seen[k] = 1; return true;
        });
    }
    function tile(go, icon, name, line, cls) {
        return '<button class="tile' + (cls ? ' ' + cls : '') + '" data-go="' + esc(go) + '"><span class="t-ico">' + icon + '</span><b>' + esc(name) + '</b><small>' + (line || '') + '</small></button>';
    }
    function widgetName(w) {
        var T = typeOf(w.type);
        if (w.type === 'list') return w.settings.ListName || 'General List';
        if (w.type === 'todo') return 'To-Do (Google)';
        if (w.type === 'memo') return 'Notes';
        if (w.type === 'whereabouts') return 'Weasley Clock';
        if (w.type === 'countdown') return w.settings.Title || 'Countdown';
        return T.name.replace(/ \(.*\)$/, '');
    }
    function renderFamily() {
        var pp = pointsPage(), h = new Date().getHours();
        title(h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening');
        // Calendar (the calendar app – a new tab on the computer), today & tomorrow, the Weasley Clock, and reconfiguring the family.
        var cal = appsRoot() + 'dashboard/';
        var fam = distinct(function (w) { return FAMILY_W[w.type]; });
        var nTasks = (DATA.tasks || []).length, nTodos = (DATA.todos || []).length, nRem = (DATA.timetable || []).length, S = DATA.state;
        $('body').innerHTML = '<h3 class="sec">Family links and apps</h3><div class="tiles fam-tiles">' +
            '<a class="tile" href="' + esc(cal) + '"' + (DESK ? ' target="_blank" rel="noopener"' : '') + '><span class="t-ico">▦</span><b>The dashboard</b><small>' + (DESK ? 'Opens in a new tab' : 'The calendar, the children’s cards and every widget') + '</small></a>' +
            fam.map(function (w) { return tile('w/' + w.id, FDIco(typeOf(w.type)), widgetName(w), w.type === 'whereabouts' ? esc(everydayLine(w)) : glanceLine(w)); }).join('') +
            (DESK ? '<a class="tile" href="' + esc(setupLink('family')) + '"><span class="t-ico">👪</span><b>Reconfigure the family</b><small>Who’s in the family, who has points, calendar groups and colours</small></a>' : '') + '</div>' +
            (pp && pointsOn() ? '<h3 class="sec">Set up rewards – tasks, to-dos and reminders</h3><div class="tiles fam-tiles">' +
                tile('points/tasks', '✅', 'Set up Reward Tasks', nTasks + ' Reward Task' + (nTasks === 1 ? '' : 's') + ' – what earns points') +
                tile('points/todos', '☀️', 'Set up Daily To-Dos', nTodos + ' – daily or weekly checklists') +
                tile('reminders', IC('reminders', '🎒'), 'Set up reminders', nRem + ' – sports kit, library books…') +
                '<button class="tile" id="ptsRules"><span class="t-ico">⚖️</span><b>Set up reward rules</b><small>' + (S ? S.cashIn.points + ' points = £' + S.cashIn.value + ' · penalties ' + esc(S.penalties.join(', ')) : 'Cash-in and penalties') + '</small></button></div>' +
                '<h3 class="sec">Each child as they’ll show on the dashboard</h3><div class="boys-row">' + boysCards() + '</div>' : '') +
            (DESK ? '' : '<div class="link-card"><b>👪 Reconfigure the family</b><span class="mute small">Who’s in the family, who has points, calendar groups and colours – on <b>Setup</b>, on a computer: ' + esc(deskShort()) + ' → Reconfigure → Family &amp; calendar.</span></div>');
        if (pp && pointsOn()) $('body').onclick = pointsClick;
        if ($('ptsRules')) $('ptsRules').onclick = function (e) { e.stopPropagation(); rulesSheet(); };
        fetchGlance();
    }
    /** Other: like Rewards – every copy of every widget listed down the left (grouped), its settings on the right.
     * A widget can be on the screens more than once; each copy has its own settings, so copies are listed one by one
     * and numbered ("Flights overhead 1", "Flights overhead 2") in the order they appear on the screens. */
    function otherCopies() {
        var fi = function (w) { return INFO_W[w.type]; }, fr = function (w) { return tabFor(w.type) === 'other' && !INFO_W[w.type] && w.type !== 'child'; };   // children: on the Family tab
        var pages = (DATA.pages || []).map(function (p) { return p.id; });
        var all = (DATA.widgets || []).filter(function (w) { return fi(w) || fr(w); }).slice()
            .sort(function (a, b) { return (pages.indexOf(a.page) - pages.indexOf(b.page)) || ((a.order || 0) - (b.order || 0)); });
        var count = {}, seen = {};
        all.forEach(function (w) { var n = widgetName(w); count[n] = (count[n] || 0) + 1; });
        var label = function (w) { var n = widgetName(w); if (count[n] < 2) return n; seen[n] = (seen[n] || 0) + 1; return n + ' ' + seen[n]; };
        all.forEach(function (w) { w._label = label(w); });
        // Grouped by the screen they're on, in screen order then the order on the screen
        var groups = (DATA.pages || []).map(function (p) { return { name: p.title + ' screen', list: all.filter(function (w) { return w.page === p.id; }) }; });
        var lost = all.filter(function (w) { return pages.indexOf(w.page) < 0; });
        if (lost.length) groups.push({ name: 'At other times', list: lost });
        all.forEach(function (w) { var n = widgetName(w); w._copies = count[n]; w._copy = count[n] > 1 ? +w._label.slice(n.length + 1) : 0; });
        return { groups: groups, any: all.length > 0, unused: DATA.unused || [] };
    }
    function renderOther(sub) {
        var C = otherCopies();
        // "timed": the two widgets that share one space on a screen at different times (the main one and the one shown otherwise)
        var timed = function (w) { return !!(w.when && w.when.OtherTimes) || !!backupFor(w); };
        var where = function (w) {
            var how = backupFor(w) ? 'Timed (Secondary)' : w.when ? 'Timed (Primary)' : w.show ? 'Always shows' : 'Hidden';
            return how + (w._copies > 1 ? ' · copy ' + w._copy + ' of ' + w._copies : '');
        };
        var item = function (w) { return [w.id, FDIco(typeOf(w.type)), w._label, where(w)]; };
        var items = [['info', 'ℹ️', 'How widgets work']];
        C.groups.forEach(function (g) { if (g.list.length) items = items.concat([['-', g.name]], g.list.map(item)); });
        if (C.unused.length) items = items.concat([['-', 'Not in use']], C.unused.map(function (u) { return ['u-' + u.id, FDIco(typeOf(u.type)), typeOf(u.type).name.replace(/ \(.*\)$/, ''), 'Not on any screen']; }));
        var cur = sidePane('other', items, sub);
        if (cur === 'info') {
            title('Other widgets');
            $('body').innerHTML = explain('How widgets work',
                '<p>Each widget can be on your screens <b>more than once</b> – on different screens, or twice on the same one. <b>Each copy has its own settings</b>, so the copies can look or behave differently: say, <i>Flights overhead 1</i> around home and <i>Flights overhead 2</i> around the school.</p>' +
                '<p>That’s what the number after a name is for: it tells the copies apart, in the order they appear on your screens. A widget with only one copy has no number.</p>' +
                '<p>The list is <b>grouped by the screen</b> each widget is on, in the order they appear. Under each name:</p>' +
                '<ul class="small"><li><b>Always shows</b> – on the screen all the time.</li><li><b>Timed (Primary)</b> – shown at set times; <b>Timed (Secondary)</b> – the widget shown in its space the rest of the time. Open one to see its times.</li>' +
                '<li><b>Hidden</b> – on a screen but switched off for now.</li><li><b>copy 1 of 2</b> – there’s more than one of this widget, each with its own settings.</li>' +
                '<li><b>Not in use</b> (at the end) – widgets that aren’t on any screen. Their settings are kept, ready for when they’re added.</li></ul>' +
                '<p class="mute small">To add another copy of a widget, move one, or take one off, use <a href="#" data-go="layout">Screens</a>. The calendar, notes, lists and reminders have their own pages under ⚙ Widgets.</p>') +
                (C.any ? '' : card('Nothing here yet', '<p class="mute">Add widgets to your screens in Screens.</p>'));
            return;
        }
        if (/^u-/.test(cur)) {
            var u = C.unused.filter(function (x) { return 'u-' + x.id === cur; })[0];
            title('Other widgets');
            $('body').innerHTML = card(esc(typeOf(u.type).name), '<p>Not on any screen at the moment. Its settings are kept – change them now, ready for when it’s added in Screens.</p><div class="ladd-row"><button class="btn" id="uSet">Change its settings</button></div>');
            $('uSet').onclick = function () { settingsSheet(u); };
            return;
        }
        renderWidget(cur);
        var w = widgetOf(cur); if (w && w._label) title(w._label);
    }
    function everydayLine(w) {
        if (w.type === 'memo') { var n = (DATA.memos || []).length; return n ? n + ' note' + (n > 1 ? 's' : '') + ': ' + DATA.memos[n - 1].text : 'No notes'; }
        if (w.type === 'list' || w.type === 'todo') {
            var d = (DATA.lists || {})[w.id]; if (!d || d.error) return d && d.error ? '⚠ ' + d.error : '';
            var open = d.items.filter(function (i) { return !i.done; });
            return open.length ? open.length + ' to get/do: ' + open.slice(0, 3).map(function (i) { return i.text; }).join(', ') : 'Nothing on it';
        }
        if (w.type === 'whereabouts') {
            var wd = ((DATA.whereabouts || []).filter(function (x) { return x.id === w.id; })[0] || {}).data;
            return wd ? wd.people.map(function (p) { return p.name + ': ' + (p.place || '?'); }).join(' · ') : '';
        }
        return '';
    }
    function sectionLine(k) {
        var L = DATA.licence || {};
        if (k === 'family') return ((DATA.family || {}).people || []).map(function (p) { return p.name; }).join(', ');
        if (k === 'keys') { var miss = missingKeys(); return miss.length ? '⚠ Needed: ' + miss.join(', ') : 'All the keys your widgets need are in'; }
        if (k === 'licence') return L.required ? (L.ok ? (L.state === 'trial' ? L.message : '✔ ' + L.message) : '⚠ ' + L.message) : 'Not needed yet';
        if (k === 'updates') return 'Version ' + (DATA.scriptVersion || '?') + (DATA.autoUpdate ? ' · automatic updates on' : '') + (DATA.versions ? ' · ' + DATA.versions.used + ' of ' + DATA.versions.max + ' saved versions used' : '');
        if (k === 'system') { var sl = sectionLine('licence'); return (L.required && !L.ok ? sl : 'Sleep, licence, updates') + ' · ' + (DATA.autoUpdate ? 'updates itself' : '⚠ automatic updates off'); }
        if (k === 'places') { var ha = ((DATA.install || []).filter(function (f) { return f.k === 'HomeAddress'; })[0] || {}).value; return ha ? 'Home set · ' + placeWidgets().length + ' widgets use places' : '⚠ Add your home address'; }
        if (k === 'devices') { var n = (DATA.screens || []).length; return n + ' screen' + (n === 1 ? '' : 's') + (DATA.screensAllowed ? ' of ' + DATA.screensAllowed : '') + ' · add a phone or a screen'; }
        if (k === 'support') return 'Screen ' + ((DATA.screenSeen || {}).v || '?') + ' · script ' + (DATA.scriptVersion || '?') + ' · apps ' + FD.VERSION;
        return SECTIONS[k][2];
    }
    /** One line of live information for a tile. */
    function glanceLine(w) {
        var d = GL[w.id];
        if (d && d.error) return '<span class="err">⚠ ' + esc(d.error) + '</span>';
        if (!d) return w.type === 'quote' || w.type === 'spotify' ? esc(summary(w)) : '<span class="mute">…</span>';
        try {
            switch (w.type) {
                case 'weather': return wx(d.now.code) + ' ' + Math.round(d.now.temp) + '° now · ' + (d.days[0] ? Math.round(d.days[0].max) + '°/' + Math.round(d.days[0].min) + '°' : '') + (d.now.rain != null ? ' · ' + d.now.rain + '% rain' : '');
                case 'traffic': return esc(d.routes.map(function (r) { return r.name + ' ' + r.mins + ' min' + (r.delayMins > 0 ? ' (+' + r.delayMins + ')' : ''); }).join(' · '));
                case 'trains': var s = d.services.filter(function (x) { return !x.cancelled; })[0]; return s ? esc(s.std + ' to ' + (s.destination || d.to) + ' – ' + s.etd) : 'No trains soon';
                case 'agenda': return d.days.today.length + ' today · ' + d.days.tomorrow.length + ' tomorrow' + (d.days.today[0] ? ': ' + esc((d.days.today[0].time || '') + ' ' + d.days.today[0].t) : '');
                case 'bins': var b = d.upcoming[0]; return b ? esc((b.daysAway === 0 ? 'Today' : b.daysAway === 1 ? 'Tomorrow' : nice(b.date)) + ': ' + b.bins.map(function (x) { return x.bin; }).join(', ')) : 'No collections found';
                case 'birthdays': var bd = d.items[0]; return bd ? esc(bd.name + ' – ' + (daysTo(bd.date) === 0 ? 'today!' : 'in ' + daysTo(bd.date) + ' days')) : 'No birthdays on the calendar';
                case 'countdown': var c = d.items[0]; return c ? esc(c.name + ' in ' + daysTo(c.date) + ' days') : 'Nothing coming up';
                case 'news': return d.items[0] ? esc(d.items[0].title) : '';
                case 'flights': return d.planes.length + ' plane' + (d.planes.length === 1 ? '' : 's') + ' within ' + d.radiusMiles + ' miles';
                case 'bus': var dp = d.departures[0]; return dp ? esc(dp.service + ' to ' + dp.dest + ' at ' + dp.time) : 'No buses soon';
                case 'photos': return d.photos.length + ' photos';
                case 'apod': return esc(d.title);
                case 'words': return esc(d.users.map(function (u) { return u.name + ' 🔥' + u.streak; }).join(' · '));
                default: return esc(summary(w));
            }
        } catch (e) { return esc(summary(w)); }
    }

    /* ================================================================ one widget: live view on top, settings below */

    function renderWidget(id) {
        var w = widgetOf(id);
        if (!w) { title('Not found'); $('body').innerHTML = '<div class="empty">That widget has been removed.</div>'; return; }
        var T = typeOf(w.type), p = pageOf(w.page);
        title(widgetName(w));
        var view = VIEWS[w.type] ? VIEWS[w.type](w) : '';
        $('body').innerHTML = '<div class="w-head"><span class="w-ico">' + FDIco(T) + '</span><span class="mute small">' + esc(T.name) + ' · on the ' + esc(p ? p.title : '?') + ' screen' + timedSay(w) + '</span></div>' +
            // Its settings first, then what it's showing now
            card('Settings', (w.type === 'timer' ? '<div class="mins-show">' + String((w.settings || {}).Presets || '').split(',').filter(Boolean).map(function (n) { n = +n; return '<span>' + (n >= 60 && n % 60 === 0 ? n / 60 + ' hr' : n + ' min') + '</span>'; }).join('') + '</div>'
                : '') + '<p class="w-about">' + esc(T.about) + (function (sm) { sm = String(sm || '').replace(/\.+$/, ''); return w.type === 'timer' || !sm || T.about.indexOf(sm) === 0 ? '' : ' <span class="mute">Set to: ' + esc(sm) + '.</span>'; })(summary(w)) + '</p><div class="ladd-row"><button class="btn ghost" id="wSet">Change ' + esc(widgetName(w)) + ' settings</button>' +
                (DESK && !PHONE ? '<button class="btn ghost" data-go="layout">Where it goes on the screen ›</button>' : '') + '</div>' +
                (PHONE ? '<p class="mute small">Where it goes on the screen, and its height, are set on the computer: ' + esc(deskShort()) + '</p>' : ''), 'w-set') +
            '<div id="wView">' + view + '</div>';
        $('wSet').onclick = function () { settingsSheet(w); };
        if (WIRE[w.type]) WIRE[w.type](w);
        if (GLANCE[w.type] && !GL[w.id]) fetchWidget(w.id);
    }
    function waiting(w) { var d = GL[w.id]; return !d ? '<div class="empty">Loading…</div>' : d.error ? '<div class="err small">⚠ ' + esc(d.error) + '</div>' : ''; }
    function rows(list, fn, none) { return list.length ? '<div class="rows">' + list.map(fn).join('') + '</div>' : '<div class="empty">' + (none || 'Nothing to show') + '</div>'; }
    function row(left, right, sub, cls) { return '<div class="r' + (cls ? ' ' + cls : '') + '"><span class="r-l"><span class="r-main">' + left + '</span>' + (sub ? '<small>' + sub + '</small>' : '') + '</span>' + (right != null ? '<b class="r-r">' + right + '</b>' : '') + '</div>'; }

    var VIEWS = {
        memo: function () { return memoEditor(); },
        list: function (w) { return card(esc(widgetName(w)), listEditor(w)); },
        todo: function (w) { return card(esc(widgetName(w)), listEditor(w)); },
        whereabouts: function (w) { return card('Weasley Clock – where everyone is now', whereEditor(w)) + whereFace(w); },
        spotify: function () { return card('', spotifyBox()); },
        weather: function (w) {
            var d = GL[w.id]; if (!d || d.error) return card('', waiting(w));
            var hrs = d.hours.filter(function (x, i) { return i % 2 === 0; }).slice(0, 6);
            return card('Now', '<div class="wx-now"><span>' + wx(d.now.code) + '</span><b>' + Math.round(d.now.temp) + '°</b><small>Feels ' + Math.round(d.now.feels) + '° · wind ' + Math.round(d.now.wind) + ' mph' + (d.now.rain != null ? ' · ' + d.now.rain + '% rain' : '') + '</small></div>' +
                '<div class="wx-hrs">' + hrs.map(function (x) { return '<div><small>' + esc(x.time) + '</small><span>' + wx(x.code) + '</span><b>' + Math.round(x.temp) + '°</b><small>' + x.rain + '%</small></div>'; }).join('') + '</div>') +
                card('Next few days', rows(d.days, function (x, i) { return row(wx(x.code) + ' ' + (i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : nice(x.date)), Math.round(x.max) + '° / ' + Math.round(x.min) + '°', x.rain + '% rain'); }));
        },
        traffic: function (w) {
            var d = GL[w.id]; if (!d || d.error) return card('', waiting(w));
            // The same look as the traffic widget on the dashboard
            var ST = { green: 'Normal', amber: 'A bit slower', red: 'Much slower' };
            return card('Journey times now', (d.routes || []).length ? '<div class="tr-routes">' + d.routes.map(function (r) {
                if (r.error) return '<div class="tr-route"><div class="tr-l"><b>' + esc(r.name) + '</b><small>' + esc(r.error) + '</small></div></div>';
                var diff = r.mins - (r.usualMins || r.mins);
                return '<div class="tr-route ' + esc(r.status) + '"><div class="tr-l"><b>' + esc(r.name) + '</b><small>' + (diff > 0 ? '+' + diff + ' min · usually ' : 'Usually ') + (r.usualMins || r.mins) + ' min · ' + r.miles + ' mi</small></div>' +
                    '<span class="tr-pill ' + esc(r.status) + '">' + (ST[r.status] || '') + '</span><div class="tr-time"><b>' + r.mins + '</b> min</div></div>';
            }).join('') + '</div>' : '<p class="mute">No routes yet – add them in the settings</p>');
        },
        trains: function (w) {
            var d = GL[w.id]; if (!d || d.error) return card('', waiting(w));
            return card(esc(d.from) + ' → ' + esc(d.to), rows(d.services, function (s) {
                var late = s.cancelled || (s.etd !== 'On time' && s.etd !== s.std);
                return row(esc(s.std) + ' <span class="' + (late ? 'bad-t' : 'good-t') + '">' + esc(s.cancelled ? 'Cancelled' : s.etd) + '</span>', s.platform ? 'Plat ' + esc(s.platform) : '',
                    (s.arrive ? 'Arrives ' + esc(s.arrive) + ' · ' : '') + (s.reason ? esc(s.reason) : esc(s.operator || '')));
            }, 'No trains in the next few hours'));
        },
        agenda: function (w) {
            var d = GL[w.id]; if (!d || d.error) return card('', waiting(w));
            var ev = function (e) { return '<div class="ev-row"><span class="ev-dot" style="background:' + esc(e.c || '#888') + '"></span><span class="ev-cat">' + esc(e.k || '') + '</span><span class="ev-t"><b>' + esc(e.t) + '</b>' + (!e.allDay && e.time ? '<span class="ev-time">' + esc(e.time) + '</span>' : '') + '</span></div>'; };
            var day = function (l, none) { return l.length ? l.map(ev).join('') : '<div class="empty">' + none + '</div>'; };
            return card('Today', day(d.days.today, 'Nothing today')) + card('Tomorrow', day(d.days.tomorrow, 'Nothing tomorrow')) +
                '<a class="btn wide" href="' + esc(appsRoot() + 'dashboard/') + '">Open the dashboard</a>';
        },
        bins: function (w) {
            var d = GL[w.id], set = '<button class="btn wide" id="binSet">' + (d && !d.error ? 'Change how bin days are found' : 'Set up bin days') + '</button>';
            if (!d || d.error) return card('', waiting(w) + set);
            return card('Next collections', rows(d.upcoming, function (u) {
                return row(u.daysAway === 0 ? 'Today' : u.daysAway === 1 ? 'Tomorrow' : nice(u.date), u.daysAway > 1 ? 'in ' + u.daysAway + ' days' : '', esc(u.bins.map(function (b) { return b.bin; }).join(', ')));
            }, 'No collections found') + set);
        },
        countdown: function (w) {
            var d = GL[w.id]; if (!d || d.error) return card('', waiting(w));
            // The same look as the countdown widget on the dashboard: the next one big, then the rest
            var it = d.items || [], a0 = it[0];
            return card('Coming up', !a0 ? '<p class="mute">Nothing coming up</p>' : (function () {
                var n = daysTo(a0.date);
                return '<div class="cdg-main" style="--cc:' + esc(a0.colour || '#ffd54a') + '"><div class="cdg-left">' + (n === 0 ? '<b class="cdg-num today">Today!</b>' : '<b class="cdg-num">' + n + '</b><span class="cdg-lbl">' + (n === 1 ? 'sleep to go' : n < 15 ? 'sleeps to go' : 'days to go') + '</span>') + '</div>' +
                    '<div class="cdg-what"><span class="cdg-ico">🏖️</span><b>' + esc(a0.name) + '</b><span>' + esc(nice(a0.date)) + '</span></div></div>' +
                    (it.length > 1 ? '<div class="cdg-next">' + it.slice(1).map(function (x) { var dd = daysTo(x.date);
                        return '<div class="cdg-row"><i style="background:' + esc(x.colour || '#8a93a3') + '"></i><span>' + esc(x.name) + '</span><em>' + esc(nice(x.date)) + '</em><b>' + dd + ' day' + (dd === 1 ? '' : 's') + '</b></div>'; }).join('') + '</div>' : '');
            })()) +
                '<p class="mute small">Holidays come from the calendar (the categories in the settings) and from your own dates.</p>';
        },
        news: function (w) {
            var d = GL[w.id]; if (!d || d.error) return card('', waiting(w));
            return card(esc(d.title || 'News'), rows(d.items.slice(0, 12), function (n) { return row(esc(n.title), null, esc(n.text)); }));
        },
        flights: function (w) {
            var d = GL[w.id]; if (!d || d.error) return card('', waiting(w));
            return card('Within ' + d.radiusMiles + ' miles now', rows(d.planes.slice().sort(function (a, b) { return a.dist - b.dist; }).slice(0, 15), function (p) {
                return row((p.heli ? '🚁 ' : '✈️ ') + esc(p.cs || p.reg || p.hex), p.dist + ' mi', esc([p.model, p.alt ? p.alt.toLocaleString() + ' ft' : '', p.from && p.to ? p.from.city + ' → ' + p.to.city : ''].filter(Boolean).join(' · ')));
            }, 'No planes nearby right now'));
        },
        bus: function (w) {
            var d = GL[w.id]; if (!d || d.error) return card('', waiting(w));
            return card(esc(d.stop || 'Bus stop'), rows(d.departures, function (x) { return row('<b class="bus-no">' + esc(x.service) + '</b> ' + esc(x.dest), esc(x.time), x.live ? 'Live' : 'Timetable'); }, 'No buses soon') +
                (d.note ? '<p class="mute small">' + esc(d.note) + '</p>' : ''));
        },
        photos: function (w) {
            var d = GL[w.id]; if (!d || d.error) return card('', waiting(w));
            return card(esc(d.title || 'Photos') + ' <span class="mute small">(' + d.photos.length + ')</span>', '<div class="ph-grid">' + d.photos.slice(0, 12).map(function (p) {
                return '<img loading="lazy" src="' + esc(p.src.replace(/sz=w\d+/, 'sz=w400')) + '" alt="">'; }).join('') + '</div>');
        },
        apod: function (w) {
            var d = GL[w.id]; if (!d || d.error) return card('', waiting(w));
            return card(esc(d.title), (d.img && !d.video ? '<img class="apod" src="' + esc(d.img) + '" alt="">' : '') + '<p class="small">' + esc(d.text) + '</p><p class="mute small">' + esc(d.credit || '') + ' · ' + esc(d.date) + '</p>');
        },
        words: function (w) {
            var d = GL[w.id]; if (!d) return card('', waiting(w));
            return card('Duolingo streaks', rows((d && d.users) || [], function (u) { return row(esc(u.name), '🔥 ' + u.streak, (u.xp || 0).toLocaleString() + ' XP'); }, 'Add Duolingo usernames in the settings'));
        },
        quote: function (w) { var d = GL[w.id]; return d && d.q ? card('Showing now', '<blockquote>' + esc(d.q) + '</blockquote><p class="mute small">' + esc(d.a || '') + '</p>') : ''; },
    };
    var WIRE = { memo: function () { wireMemo(); }, list: wireList, todo: wireList, whereabouts: wireWhere, bins: function (w) { if ($('binSet')) $('binSet').onclick = function () { binWizard(w); }; } };

    /* ---- "Set up bin days": postcode → council → read it automatically if we can, otherwise enter the bins by hand. */
    var BIN_TYPES = [['Black bin', 'general waste'], ['Recycling', ''], ['Garden bin', 'green waste'], ['Food caddy', 'food waste'], ['Glass', ''], ['Paper & card', ''], ['Other', 'type a name']];
    function binWizard(w) {
        var S = { w: w, postcode: w.settings.Postcode || ((/\b([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\b/i.exec(((DATA.install || []).filter(function (f) { return f.k === 'HomeAddress'; })[0] || {}).value || '') || [])[1] || ''),
            house: w.settings.House || '', uprn: w.settings.UPRN || '', link: w.settings.CalendarLink || '', list: null, council: null, rows: null };
        function save(settings, msg) {
            act({ action: 'saveWidget', widget: { id: w.id, settings: settings } }, msg || 'Saved – the screen shows your bin days within a minute')
                .then(function () { closeSheet(); delete GL[w.id]; fetchWidget(w.id); }, function () {});
        }
        function preview(d) {
            return '<div class="rows">' + (d.upcoming || []).map(function (u) { return row(nice(u.date), u.daysAway > 1 ? 'in ' + u.daysAway + ' days' : u.daysAway === 1 ? 'tomorrow' : 'today', esc(u.bins.map(function (b) { return b.bin; }).join(', '))); }).join('') + '</div>';
        }
        function step1() {
            var ctry = ((DATA.install || []).filter(function (f) { return f.k === 'Country'; })[0] || {}).value || 'GB';
            if (ctry !== 'GB') { manual(); return; }      // finding bin days from the council works in the UK only
            sheet('<h2>🗑️ Set up bin days</h2><p class="mute small">We’ll find your council from your postcode and read your collection days from it if we can. If not, you can type your bins in – it takes a minute.</p>' +
                '<label>Postcode</label><input id="bwPc" value="' + esc(S.postcode) + '" autocapitalize="characters" autocomplete="postal-code" maxlength="10">' +
                '<button class="btn wide" id="bwFind">Find my council</button><div id="bwOut"></div>' +
                '<div class="sheet-actions"><button class="btn ghost" id="bwHand">Skip – enter my bins by hand</button></div>');
            $('bwHand').onclick = manual;
            $('bwFind').onclick = function () {
                S.postcode = $('bwPc').value.trim(); if (!S.postcode) { FD.toast('Type your postcode', true); return; }
                var b = this; b.disabled = true; b.textContent = 'Looking it up…';
                FD.get('binLookup', { postcode: S.postcode }).then(function (d) {
                    S.list = d.councils || []; S.council = d.council;
                    if (d.postcodeError) { b.disabled = false; b.textContent = 'Find my council'; $('bwOut').innerHTML = '<p class="neg small">' + esc(d.postcodeError) + '</p>'; return; }
                    step2();
                }, function (e) { b.disabled = false; b.textContent = 'Find my council'; FD.toast(/Unknown action/.test(e.message) ? 'Update the Google script first' : e.message, true); });
            };
        }
        function step2() {
            var c = S.council || {};
            sheet('<h2>🗑️ Your council</h2><p>Your bins are collected by <b id="bwName">' + esc(c.name || 'a council we don’t know') + '</b>. <button class="link" id="bwChange">Not right?</button></p>' +
                '<div id="bwPick" hidden><select id="bwC">' + (S.list || []).map(function (x) { return '<option value="' + esc(x.code) + '"' + (x.code === c.code ? ' selected' : '') + '>' + esc(x.name) + (x.ready ? ' ✔' : '') + '</option>'; }).join('') +
                (c.code && !(S.list || []).some(function (x) { return x.code === c.code; }) ? '<option value="' + esc(c.code) + '" selected>' + esc(c.name) + '</option>' : '') + '</select>' +
                '<p class="mute small">✔ = its bin days can be read automatically.</p></div><div id="bwHow"></div>' +
                '<div class="sheet-actions"><button class="btn ghost" id="bwBack">Back</button></div>');
            $('bwChange').onclick = function () { $('bwPick').hidden = false; this.hidden = true; };
            $('bwBack').onclick = step1;
            $('bwC').onchange = function () { $('bwName').textContent = this.options[this.selectedIndex].text.replace(/ ✔$/, ''); how(); }; how();
        }
        function how() {
            var code = $('bwC').value, x = (S.list || []).filter(function (y) { return y.code === code; })[0] || { code: code, name: S.council && S.council.name, how: 'none' };
            S.council = x;
            var needUprn = (x.needs || []).indexOf('uprn') >= 0, needHouse = (x.needs || []).indexOf('house') >= 0 || (x.needs || []).indexOf('house_number') >= 0;
            if (x.ready) {
                $('bwHow').innerHTML = '<p class="pos small"><b>✔ We can read ' + esc(x.name) + '’s bin days.</b></p>' +
                    (needHouse ? '<label>House name or number</label><input id="bwHouse" value="' + esc(S.house) + '">' : '') +
                    (needUprn ? '<label>Your property number (UPRN)</label><input id="bwUprn" inputmode="numeric" value="' + esc(S.uprn) + '" placeholder="e.g. 100121234567">' +
                        '<p class="mute small">Every home has one. Find yours at <a href="https://www.findmyaddress.co.uk/search" target="_blank" rel="noopener">findmyaddress.co.uk</a>: search your postcode, pick your address, and copy the <b>UPRN</b> number.</p>' : '') +
                    '<button class="btn wide" id="bwTry">Try it</button><div id="bwRes"></div>';
                $('bwTry').onclick = function () {
                    var set = { Source: 'My council (automatic)', Council: x.code, Postcode: S.postcode };
                    if ($('bwHouse')) set.House = S.house = $('bwHouse').value.trim();
                    if ($('bwUprn')) set.UPRN = S.uprn = $('bwUprn').value.replace(/\D/g, '');
                    var b = this; b.disabled = true; b.textContent = 'Asking ' + x.name + '…';
                    FD.post({ action: 'binTry', settings: set }).then(function (r) {
                        b.disabled = false; b.textContent = 'Try again';
                        if (!r.data || !(r.data.upcoming || []).length) throw new Error('No collections came back');
                        $('bwRes').innerHTML = '<p class="pos small"><b>✔ It works.</b> Your next collections:</p>' + preview(r.data) + '<button class="btn good wide" id="bwUse">Use this</button>';
                        $('bwUse').onclick = function () { set.UPRN = set.UPRN || ''; save(set); };
                    }).catch(function (e) {
                        b.disabled = false; b.textContent = 'Try again';
                        $('bwRes').innerHTML = '<p class="neg small"><b>That didn’t work:</b> ' + esc(e.message) + '</p><p class="small">Check the details above and try again – or enter your bins by hand.</p><button class="btn wide" id="bwM">Enter my bins by hand</button>';
                        $('bwM').onclick = manual;
                    });
                };
            } else {
                $('bwHow').innerHTML = '<p class="small">We can’t read this council’s bin days automatically' + (x.note ? ' – ' + esc(x.note.replace(/^Chichester’s bin-day page is /, 'its website is ').replace(/ – enter your bins by hand\.?$/, '')) : x.how === 'feed' || x.how === 'page' ? ' yet' : '') +
                    '. Entering them takes a minute – and an AI assistant can look them up for you.</p>' +
                    '<button class="btn wide" id="bwM">Enter my bins by hand</button><p class="small center"><button class="link" id="bwI">My council has an “add to calendar” link</button></p>';
                $('bwM').onclick = manual; $('bwI').onclick = ics;
            }
        }
        function ics() {
            sheet('<h2>🗑️ Council calendar link</h2><p class="small">On your council’s “check your bin day” page, look for <b>add to calendar</b>, <b>subscribe</b> or <b>iCal</b>, and copy that link (it ends .ics or starts webcal://).</p>' +
                '<label>Calendar link</label><input id="bwL" type="url" value="' + esc(S.link) + '"><button class="btn wide" id="bwTry">Try it</button><div id="bwRes"></div>' +
                '<div class="sheet-actions"><button class="btn ghost" id="bwBack">Back</button></div>');
            $('bwBack').onclick = step2;
            $('bwTry').onclick = function () {
                var set = { Source: 'Calendar link', CalendarLink: S.link = $('bwL').value.trim(), Postcode: S.postcode };
                FD.post({ action: 'binTry', settings: set }).then(function (r) {
                    $('bwRes').innerHTML = '<p class="pos small"><b>✔ It works.</b></p>' + preview(r.data) + '<button class="btn good wide" id="bwUse">Use this</button>';
                    $('bwUse').onclick = function () { save(set); };
                }, function (e) { $('bwRes').innerHTML = '<p class="neg small">' + esc(e.message) + '</p>'; });
            };
        }
        /* By hand: one row per bin – what it is, how often, and the next (or a recent) collection date. */
        function manual() {
            if (!S.rows) {
                S.rows = String(w.settings.Schedule || '').split('\n').map(function (l) { var p = l.split('|').map(function (x) { return x.trim(); }); return p.length >= 3 ? { name: p[0], weeks: +p[1] || 1, date: toIso(p[2]) } : null; }).filter(Boolean);
                if (!S.rows.length) S.rows = [{ name: 'Black bin', weeks: 2, date: '' }, { name: 'Recycling', weeks: 2, date: '' }];
            }
            var opt = function (r) {
                var known = BIN_TYPES.some(function (t) { return t[0] === r.name; });
                return '<select data-bt>' + BIN_TYPES.map(function (t) { var on = t[0] === r.name || (t[0] === 'Other' && !known); return '<option value="' + t[0] + '"' + (on ? ' selected' : '') + '>' + t[0] + (t[1] ? ' (' + t[1] + ')' : '') + '</option>'; }).join('') + '</select>' +
                    '<input data-bn placeholder="Name, e.g. Blue box" maxlength="22" value="' + esc(known ? '' : r.name) + '"' + (known ? ' hidden' : '') + '>';
            };
            sheet('<h2>🗑️ Your bins</h2><p class="mute small">For each bin: what it is, how often it’s collected, and the date of its next collection (look at your council’s bin calendar).</p>' +
                '<details class="card fold" id="bwAi"><summary><b>✨ Let an AI assistant look it up</b><span class="mute">ChatGPT, Claude, Gemini…</span></summary>' +
                '<p class="small">Copy this request into an AI assistant that can search the web. It finds your council’s bin calendar and replies in a form you paste straight back here.</p>' +
                '<label>House name or number (so it finds your exact address)</label><input id="bwAiHouse" value="' + esc(S.house) + '">' +
                '<textarea id="bwAiText" readonly rows="7" class="small"></textarea><button class="btn wide" id="bwAiCopy">Copy the request</button>' +
                '<label>Then paste the assistant’s answer here</label><textarea id="bwAiIn" rows="5" placeholder="Black bin | 2 | 2026-11-12"></textarea><button class="btn ghost wide" id="bwAiUse">Fill in my bins from this</button><p class="small" id="bwAiMsg"></p></details>' +
                '<div id="bwRows">' + S.rows.map(function (r, i) {
                    return '<div class="card bw-row" data-i="' + i + '">' + opt(r) + '<div class="two"><div><label>Every</label><select data-bw>' + [1, 2, 3, 4].map(function (n) { return '<option value="' + n + '"' + (n === r.weeks ? ' selected' : '') + '>' + (n === 1 ? 'week' : n + ' weeks') + '</option>'; }).join('') + '</select></div>' +
                        '<div><label>Next collection</label><input type="date" data-bd value="' + esc(r.date) + '"></div></div><button class="btn ghost sm" data-bx>Remove</button></div>';
                }).join('') + '</div><button class="btn wide" id="bwAdd">+ Add another bin</button>' +
                '<h3 class="sh">The next few collections</h3><div id="bwPrev" class="small"></div>' +
                '<div class="sheet-actions"><button class="btn ghost" id="bwCancel">Cancel</button><button class="btn good" id="bwSave">Save the bins</button></div>');
            function read() {
                S.rows = Array.prototype.map.call(document.querySelectorAll('.bw-row'), function (el) {
                    var t = el.querySelector('[data-bt]').value, n = el.querySelector('[data-bn]');
                    n.hidden = t !== 'Other';
                    return { name: t === 'Other' ? n.value.trim() : t, weeks: +el.querySelector('[data-bw]').value, date: el.querySelector('[data-bd]').value };
                });
            }
            function prev() {
                read();
                var ok = S.rows.filter(function (r) { return r.name && r.date; }), days = {};
                var today = new Date(); today = new Date(today.getFullYear(), today.getMonth(), today.getDate());
                ok.forEach(function (r) {
                    var d = FD.parse(r.date), step = r.weeks * 7;
                    while (d < today) d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + step);
                    for (var i = 0; i < 4; i++) { var k = d.toISOString().slice(0, 10), key = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); (days[key] = days[key] || []).push(r.name); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + step); }
                });
                var ks = Object.keys(days).sort().slice(0, 6);
                $('bwPrev').innerHTML = ks.length ? '<div class="rows">' + ks.map(function (k) { return row(nice(k), null, esc(days[k].join(', '))); }).join('') + '</div>' : '<p class="mute">Add a next-collection date to see them here.</p>';
            }
            $('bwRows').oninput = prev; $('bwRows').onchange = prev;
            function aiText() {
                var c = S.council && S.council.name ? S.council.name : 'my local council';
                return 'Please find the bin (waste and recycling) collection days for this home in the UK:\n' +
                    '  ' + ($('bwAiHouse').value.trim() || '[house name or number]') + ', ' + (S.postcode || '[postcode]') + ' – council: ' + c + '\n\n' +
                    'Search the council’s website (its “check your bin day” or bin calendar page) for this address. For every kind of bin or box ' +
                    '(general waste, recycling, food, garden, glass…), work out how often it’s collected and its next collection date on or after ' + new Date().toISOString().slice(0, 10) + '.\n\n' +
                    'Reply with ONLY these lines, one per bin, nothing else:\n' +
                    'Bin name | every how many weeks (1, 2, 3 or 4) | next collection date as YYYY-MM-DD\n\n' +
                    'Example:\nBlack bin | 2 | 2026-11-12\nRecycling | 2 | 2026-11-19\nFood caddy | 1 | 2026-11-12\n\n' +
                    'Keep bin names short (up to 22 letters). If you can’t find this address’s collection days, say so instead of guessing.';
            }
            $('bwAiText').value = aiText();
            $('bwAiHouse').oninput = function () { S.house = this.value; $('bwAiText').value = aiText(); };
            $('bwAiCopy').onclick = function () { var t = $('bwAiText'); try { navigator.clipboard.writeText(t.value).then(function () { FD.toast('Copied – paste it into the assistant'); }); } catch (e) { t.select(); document.execCommand('copy'); FD.toast('Copied'); } };
            $('bwAiUse').onclick = function () {
                var got = parseAi($('bwAiIn').value);
                if (!got.length) { $('bwAiMsg').innerHTML = '<span class="neg">Couldn’t find any “Bin | weeks | date” lines in that. Check the assistant replied in that form.</span>'; return; }
                S.rows = got; manual(); FD.toast(got.length + ' bin' + (got.length > 1 ? 's' : '') + ' filled in – check them, then Save');
            };
            $('bwRows').onclick = function (e) { var x = e.target.closest('[data-bx]'); if (x) { read(); S.rows.splice(+x.closest('.bw-row').getAttribute('data-i'), 1); manual(); } };
            $('bwAdd').onclick = function () { read(); S.rows.push({ name: 'Garden bin', weeks: 2, date: '' }); manual(); };
            $('bwCancel').onclick = closeSheet;
            $('bwSave').onclick = function () {
                read();
                var bad = S.rows.filter(function (r) { return !r.name || !r.date; });
                if (!S.rows.length || bad.length) { FD.toast('Each bin needs a name and its next collection date', true); return; }
                save({ Source: 'Repeating schedule', Schedule: S.rows.map(function (r) { return r.name + ' | ' + r.weeks + ' | ' + r.date; }).join('\n'), Postcode: S.postcode });
            };
            prev();
        }
        /** The assistant's reply → rows. Forgiving: bullets, code fences, "fortnightly", "every 2 weeks", 12/11/2026, 12 Nov 2026. */
        function parseAi(text) {
            var MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
            return String(text || '').split('\n').map(function (l) {
                l = l.replace(/^[\s>*•\-`#|0-9.)]*(?=[A-Za-z])/, '').replace(/`/g, '').trim();
                var p = l.split('|').map(function (x) { return x.trim(); });
                if (p.length < 3 || !p[0]) return null;
                var wk = /fortnight/i.test(p[1]) ? 2 : /week/i.test(p[1]) && !/\d/.test(p[1]) ? 1 : parseInt(p[1], 10);
                if (!(wk >= 1 && wk <= 4)) return null;
                var d = toIso(p[2]), m;
                if (!d && (m = /(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})/.exec(p[2])) && MON[m[2].toLowerCase()]) d = m[3] + '-' + ('0' + MON[m[2].toLowerCase()]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
                if (!d) return null;
                var name = p[0].replace(/\*/g, '').slice(0, 22), known = BIN_TYPES.filter(function (t) { return t[0].toLowerCase() === name.toLowerCase(); })[0];
                return { name: known ? known[0] : name, weeks: wk, date: d };
            }).filter(Boolean);
        }
        function toIso(t) { t = String(t || '').trim(); var m = /(\d{4})-(\d\d)-(\d\d)/.exec(t); if (m) return m[0]; m = /(\d\d?)\/(\d\d?)\/(\d{4})/.exec(t); return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : ''; }
        if (w.settings.Source === 'Repeating schedule' && w.settings.Schedule) manual(); else step1();
    }

    /* ================================================================ points */

    /** The points page as on the screen, with the parents' controls: penalties, bonus, cash in, ticking tasks and to-dos. */
    function boysCards() {
        var s = DATA.state;
        if (!s || !s.boys.length) return card('Nobody takes part in rewards yet', '<p class="mute">Tick ⭐ Rewards for the children in Family.</p><button class="btn wide" data-go="s/family">Family & calendar</button>');
        var target = s.cashIn.points;
        return s.boys.map(function (b, i) {
            var pct = Math.min(100, b.balance / target * 100), can = b.balance >= target;
            return '<section class="card boy" style="--c:' + esc(b.colour) + '">' +
                '<div class="boy-top"><h2>' + esc(b.name) + '</h2></div>' + reminders(b) +
                '<div class="score"><b>' + b.balance + '</b><span>points</span><span class="to">' + (can ? 'Ready to cash in!' : (target - b.balance) + ' to £' + s.cashIn.value) + '</span></div>' +
                '<div class="bar"><span style="width:' + pct + '%"></span></div>' +
                '<div class="row-btns">' + (s.pointButtons || s.penalties.map(function (p) { return -p; })).map(function (p) { return '<button class="pen' + (p > 0 ? ' credit' : '') + '" data-pen="' + i + ':' + p + '">' + (p > 0 ? '+' + p : '−' + -p) + '</button>'; }).join('') +
                    '<button class="bonus" data-bonus="' + i + '">+ Bonus</button></div>' +
                '<button class="btn wide cash' + (can ? '' : ' off') + '" data-cash="' + i + '"' + (can ? '' : ' disabled') + '>Cash in ' + target + ' for £' + s.cashIn.value + '</button>' +
                '<details class="boy-more"' + (DESK || openBoys[b.name] ? ' open' : '') + ' data-boy="' + esc(b.name) + '"><summary>Tasks ' + (b.allTasks || b.tasks).length + ' · this morning ' + b.todos.filter(function (t) { return t.done; }).length + '/' + b.todos.length + ' · statement</summary>' +
                '<h3>Tasks (' + (b.allTasks || b.tasks).length + ')</h3>' + ((b.allTasks || b.tasks).length ? (b.allTasks || b.tasks).map(function (t) {
                    return '<button class="task" data-task="' + i + ':' + esc(t.id) + '"><span class="tick"></span><span class="tx">' + esc(t.text) + '</span><b>+' + t.points + '</b></button>';
                }).join('') : '<div class="mute small">No tasks waiting</div>') +
                '<h3>This morning</h3>' + (b.todos.length ? b.todos.map(function (t, j) {
                    return '<button class="todo' + (t.done ? ' done' : '') + '" data-todo="' + i + ':' + j + '"><span class="box"></span>' + esc(t.item) + '</button>';
                }).join('') : '<div class="mute small">Nothing today</div>') +
                '<h3>Statement <button class="link" data-stmt="' + i + '">See all</button></h3>' + b.statement.slice(0, 3).map(function (l) {
                    return '<div class="st"><span>' + esc(l.text) + '</span><b class="' + (l.points < 0 ? 'neg' : 'pos') + '">' + (l.points > 0 ? '+' : '') + l.points + '</b></div>';
                }).join('') + '</details></section>';
        }).join('');
    }
    var openBoys = {};
    document.addEventListener('toggle', function (e) { var d = e.target; if (d.classList && d.classList.contains('boy-more')) openBoys[d.getAttribute('data-boy')] = d.open; }, true);
    /** Setting up the points page: tasks, morning to-dos, reminders, rules. */
    /** Setting up one part of the children's points (from the Family tab): tasks, morning to-dos or reminders. */
    function renderPointsSetup() {
        var s = DATA.state, sec = route().sec || 'tasks';
        var names = { tasks: 'Set up Reward Tasks', todos: 'Set up Daily To-Dos', timetable: 'Set up reminders' };
        title(names[sec] || 'Set up Reward Tasks');
        if (!s) { $('body').innerHTML = '<div class="empty">Loading…</div>'; return; }
        var tasks = (DATA.tasks || []).slice().sort(function (a, b) { return (+a.Order || 999) - (+b.Order || 999); });
        var other = Object.keys(names).filter(function (k) { return k !== sec; }).map(function (k) { return '<button class="chip" data-go="points/' + k + '">' + names[k] + '</button>'; }).join('') +
            '<button class="chip" id="rules">Set up reward rules</button>';
        var body = sec === 'tasks' ? '<details class="card fold" id="fTasks" open><summary><b>Tasks</b><span class="mute">' + tasks.length + ' · what earns points</span></summary>' +
                '<button class="btn wide top-btn" id="newTask">+ New task</button>' + (tasks.length ? tasks.map(function (t) {
                    return '<div class="trow' + (t.Active ? '' : ' paused') + '"><div class="tmain"><b>' + esc(t.Task) + '</b><span class="mute">' + esc(t.Boy || 'All') + ' · ' +
                        esc(t.Repeat || 'once') + (t.Active ? '' : ' · paused') + '</span></div><b class="pos">+' + esc(t.Points) + '</b>' +
                        '<button class="btn ghost sm" data-edit="' + esc(t.ID) + '">Edit</button></div>';
                }).join('') : '<div class="empty">No tasks yet</div>') + '<p class="mute small">Each child sees their next three open tasks on the screen, lowest order first.</p></details>'
            : listFold(sec).replace('<details class="card fold"', '<details class="card fold" open');
        $('body').innerHTML = body + '<div class="chips pts-more">' + other + '</div>';
        $('body').onclick = pointsClick;
        if ($('newTask')) $('newTask').onclick = function () { taskSheet(null); };
        $('rules').onclick = rulesSheet;
        if (sec !== 'tasks') wireListFold(sec);
    }
    /** Picking a Google calendar from the ones the family's Google account can see. */
    function calPick(label, attr, cur, family) {
        var list = ((DATA.calSetup || {}).calendars || []), o = [];
        if (family) o.push(['', 'The family’s calendar (as on the main calendar page)']);
        o.push(['default', 'Your main Google calendar' + (list.filter(function (c) { return c.main; }).map(function (c) { return ' (' + c.name + ')'; })[0] || '')]);
        list.filter(function (c) { return !c.main; }).forEach(function (c) { o.push([c.id, c.name]); });
        o.push(['all', 'Every calendar you can see']);
        if (cur && !o.some(function (x) { return x[0] === cur; })) o.push([cur, cur]);
        return '<label>' + esc(label) + '</label><select ' + attr + '>' + o.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (x[0] === cur ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('') + '</select>';
    }
    /** The points rules: points for a cash-in, what it's worth, the penalty buttons. */
    function rulesSheet() {
        var pp = pointsPage(); if (!pp) return;
        sheet('<h2>Reward rules</h2><p class="mute small">How many points make a cash-in, what it’s worth, and the penalty and credit buttons on each child’s card.</p>' + fields(pageTypeOf('boys').settings.filter(function (f) { return f.k !== 'TomorrowFrom'; }), pp.settings || {}) +
            '<div class="sheet-actions"><button class="btn ghost" id="rCancel">Cancel</button><button class="btn good" id="rSave">Save the rules</button></div>');
        $('rCancel').onclick = closeSheet;
        $('rSave').onclick = function () { act({ action: 'savePage', page: { id: pp.id, settings: readFields() } }, 'Saved – the screen updates within a minute').then(closeSheet, function () {}); };
    }
    var LISTS = {
        todos: { title: 'Daily To-Dos', one: 'To-Do', what: 'daily or weekly checklists', help: 'Pick who it’s for, and daily (on which days) or weekly (which day it resets). Use the arrows to put them in order.',
            cols: [['Item', 'To-do'], ['Boy', 'For who'], ['Days', 'How often']], ordered: true },
        timetable: { title: 'Reminders', one: 'reminder', sub: 'Each one is every week on the days you pick, or on one date. Shown on the day, and from the evening before.', what: 'shown on the day and the evening before', help: 'Shown on each child’s card on the day, and from the evening before (5pm, or the time set below) – every week on some days, or on one date.',
            cols: [['Reminder', 'Reminder'], ['Boy', 'For who'], ['Day', 'When']] },
    };
    function listFold(k) {
        var cfg = LISTS[k], rs = (DATA[k] || []).slice();
        if (cfg.ordered) rs.sort(function (a, b) { return (+a.Order || 999) - (+b.Order || 999); });
        if (!rs.length) rs.push({});
        return '<details class="card fold" id="f_' + k + '"><summary><b>' + cfg.title + '</b><span class="mute">' + (DATA[k] || []).length + ' · ' + cfg.what + '</span></summary>' +
            (DESK ? '<h2>Your ' + nm(cfg.title) + '</h2>' + (cfg.sub ? '<p class="mute small card-sub">' + cfg.sub + '</p>' : '') : '<p class="mute small help">' + esc(cfg.help) + '</p>') +
            (DESK ? '<div class="lhead l-' + k + '">' + (cfg.ordered ? '<span></span>' : '') + cfg.cols.map(function (c) { var n = maxFor(k, c[0]); return '<span>' + esc(c[1]) + (n ? ' <small>max ' + n + '</small>' : '') + '</span>'; }).join('') + '</div>' : '') +
            '<div class="lrows" id="rows_' + k + '">' + rs.map(function (r) { return rowCard(k, r); }).join('') + '</div>' +
            '<div class="ladd-row"><button class="btn fp-add" data-ladd="' + k + '">+ Add a ' + cfg.one + '</button>' +
                (k === 'timetable' ? '<button class="btn ghost fp-add" data-lclear title="Deletes every reminder whose date has passed. Weekly ones are kept.">🧹 Clear expired reminders</button>' : '') + '</div>' +
            (k === 'timetable' ? remFromRow() : '') +
            '<div class="sheet-actions"><button class="btn good" data-lsave="' + k + '">Save ' + nm(cfg.title) + '</button><button class="btn ghost" data-lundo="' + k + '">Undo changes</button></div></details>';
    }
    /** A list's name in a sentence: the named ones keep their capitals (Reward Tasks, Daily To-Dos). */
    function nm(t) { return /Reward|To-Do/.test(t) ? t : t.toLowerCase(); }
    /** When the screen switches from today's reminders to tomorrow's (a Rewards setting, set with the reminders). */
    function remFrom() { var pp = pointsPage(); return String(((pp && pp.settings) || {}).TomorrowFrom || '17:00'); }
    function remFromRow() {
        return '<div class="rem-from"><label for="remFrom">Switch to tomorrow’s reminders at</label><input type="time" id="remFrom" value="' + esc(remFrom()) + '">' +
            '<p class="mute small">Until this time the display shows today’s reminders (with a preview of tomorrow); from this time, tomorrow’s – so school things can be got ready the evening before.</p></div>';
    }
    function wireListFold(k) {
        var box = $('f_' + k);
        box.onchange = function (e) {
            var t = e.target, o = t.closest('.opick');
            if (o) {
                var weekly = o.querySelector('.op-mode').value === 'weekly';
                o.querySelector('.op-daily').hidden = weekly; o.querySelector('.op-weekly').hidden = !weekly;
                o.querySelector('.op-val').value = weekly ? 'Weekly ' + o.querySelector('.op-reset').value : o.querySelector('.op-daily input[type=hidden]').value;
                return;
            }
            var w = t.closest('.rpick'); if (!w) return;
            if (t.classList.contains('rp-mode')) { w.querySelector('.dpick').hidden = t.value !== 'week'; w.querySelector('.rp-date').hidden = t.value !== 'date';
                w.querySelector('.rp-val').value = t.value === 'week' ? w.querySelector('.dpick input[type=hidden]').value : dmy(w.querySelector('.rp-dt').value); }
            if (t.classList.contains('rp-dt')) { w.querySelector('.rp-val').value = dmy(t.value); w.querySelector('.rp-say').innerHTML = esc(longDate(t.value) || 'Pick a date') + ' <i>📅</i>'; }
        };
        box.addEventListener('click', function (e) {      // a day button inside a reminder: that's the reminder's value too
            var d = e.target.closest('.rpick .dp-day, .opick .dp-day'); if (!d) return;
            var w = d.closest('.rpick, .opick'); setTimeout(function () { (w.querySelector('.rp-val') || w.querySelector('.op-val')).value = w.querySelector('.dpick input[type=hidden]').value; }, 0);
        }, true);
        box.onclick = function (e) {
            e.stopPropagation();
            var el;
            if ((el = e.target.closest('[data-x]'))) el.closest('.lrow').remove();
            else if ((el = e.target.closest('[data-mv]'))) {      // ▲ ▼: the order on the card is the order in the list
                var row = el.closest('.lrow'), up = el.getAttribute('data-mv') === 'up', sib = up ? row.previousElementSibling : row.nextElementSibling;
                if (sib) row.parentNode.insertBefore(row, up ? sib : sib.nextSibling);
            }
            else if ((el = e.target.closest('.dp-day'))) {
                el.classList.toggle('on');
                var dp = el.closest('.dpick'), on = Array.prototype.map.call(dp.querySelectorAll('.dp-day'), function (b) { return b.classList.contains('on'); });
                dp.querySelector('input[type=hidden]').value = formatDays(on);
                dp.querySelector('.dp-say').textContent = daysSay(on);
            }
            else if (e.target.closest('[data-ladd]')) $('rows_' + k).insertAdjacentHTML('beforeend', rowCard(k, {}));
            else if (e.target.closest('[data-lundo]')) render();
            else if (e.target.closest('[data-lclear]')) {      // one-date reminders whose date has gone (weekly ones never expire)
                var d0 = new Date(), today = d0.getFullYear() * 1e4 + (d0.getMonth() + 1) * 100 + d0.getDate();
                var old = Array.prototype.filter.call(box.querySelectorAll('.lrow'), function (r) {
                    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(((r.querySelector('.rp-val') || {}).value || '').trim());
                    return m && +m[3] * 1e4 + +m[2] * 100 + +m[1] < today;
                });
                if (!old.length) { FD.toast('No reminders have expired – nothing to clear'); return; }
                var names = old.map(function (r) { var i = r.querySelector('[data-k=Reminder]'); return i && i.value.trim() || 'a reminder'; });
                if (!confirm('Delete ' + (old.length === 1 ? 'this reminder, whose date has passed' : 'these ' + old.length + ' reminders, whose dates have passed') + '?\n\n• ' + names.join('\n• '))) return;
                old.forEach(function (r) { r.remove(); });
                if (!box.querySelector('.lrow')) $('rows_' + k).insertAdjacentHTML('beforeend', rowCard(k, {}));
                box.querySelector('[data-lsave]').click();
            }
            else if (e.target.closest('[data-lsave]')) {
                var out = Array.prototype.map.call(box.querySelectorAll('.lrow'), function (r, i) {
                    var o = {}; r.querySelectorAll('[data-k]').forEach(function (inp) { o[inp.getAttribute('data-k')] = inp.value.trim(); });
                    if (LISTS[k].ordered) o.Order = i + 1;
                    return o;
                });
                var rf = $('remFrom'), pp = pointsPage();
                if (k === 'timetable' && rf && pp && rf.value && rf.value !== remFrom()) {
                    act({ action: 'savePage', page: { id: pp.id, settings: { TomorrowFrom: rf.value } } });
                    (pp.settings = pp.settings || {}).TomorrowFrom = rf.value; if (DATA.state) DATA.state.remindersFrom = rf.value;
                }
                act({ action: 'saveList', list: k, rows: out }, 'Saved').then(function () { var f = $('f_' + k); if (f) f.open = true; }, function () {});
            }
        };
    }
    function maxFor(list, col) {
        var m = { todos: { Item: L().todo }, timetable: { Reminder: L().reminder } }[list];
        return m && m[col];
    }
    function rowCard(k, r) {
        return '<div class="lrow l-' + k + '"><button class="x" data-x>✕</button>' + (LISTS[k].ordered ? '<span class="mv"><button data-mv="up" title="Move up">▲</button><button data-mv="down" title="Move down">▼</button></span>' : '') +
            LISTS[k].cols.map(function (c) {
                var n = maxFor(k, c[0]), v = r[c[0]] == null ? '' : String(r[c[0]]), lab = '<label>' + esc(c[1]) + (n ? ' <span class="cnt">max ' + n + '</span>' : '') + '</label>';
                if (c[0] === 'Boy') return '<div class="lc">' + lab + forWho(v, k === 'timetable') + '</div>';
                if (c[0] === 'Days') return '<div class="lc">' + lab + oftenPick(v || 'Mon-Fri') + '</div>';
                if (c[0] === 'Day') return '<div class="lc">' + lab + whenPick(v) + '</div>';
                return '<div class="lc">' + lab + '<input data-k="' + c[0] + '" value="' + esc(v) + '"' + (n ? ' maxlength="' + n + '"' : '') + ' autocomplete="off"></div>';
            }).join('') + '</div>';
    }
    /** For who. Daily To-Dos: everyone in Rewards, or one of them. Reminders (wide): Everyone, Everyone (in Rewards), then the
     *  children, then the adults – anyone in the family. */
    function forWho(v, wide) {
        var kids = ((DATA.state || {}).boys || []).map(function (b) { return b.name; });
        var ppl = ((DATA.family || {}).people || []);
        var kidsAll = wide ? kids.concat(ppl.filter(function (p) { return p.role === 'child' && kids.indexOf(p.name) < 0; }).map(function (p) { return p.name; })) : kids;
        var adults = wide ? ppl.filter(function (p) { return p.role === 'adult'; }).map(function (p) { return p.name; }) : [];
        var top = (wide ? [['Family', 'Everyone']] : []).concat([['All', 'Everyone (in Rewards)']]);
        var all = top.concat(kidsAll.map(function (n) { return [n, n]; }), adults.map(function (n) { return [n, n]; }));
        var sel = function (x) { return x[0].toLowerCase() === (v || 'All').toLowerCase() ? ' selected' : ''; };
        var opt = function (x) { return '<option value="' + esc(x[0]) + '"' + sel(x) + '>' + esc(x[1]) + '</option>'; };
        var extra = v && !all.some(function (x) { return x[0].toLowerCase() === v.toLowerCase(); }) ? opt([v, v]) : '';
        return '<select data-k="Boy">' + top.map(opt).join('') +
            (wide ? (kidsAll.length ? '<optgroup label="Children">' + kidsAll.map(function (n) { return opt([n, n]); }).join('') + '</optgroup>' : '') +
                (adults.length ? '<optgroup label="Adults">' + adults.map(function (n) { return opt([n, n]); }).join('') + '</optgroup>' : '')
                : kidsAll.map(function (n) { return opt([n, n]); }).join('')) + extra + '</select>';
    }
    var DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    function parseDays(spec) {
        var s = String(spec || '').trim().toLowerCase(), on = [0, 0, 0, 0, 0, 0, 0].map(function () { return false; });
        if (!s || s === 'all' || s === 'daily' || s === 'every day') return on.map(function () { return true; });
        if (s === 'weekdays') return on.map(function (x, i) { return i < 5; });
        if (s === 'weekends') return on.map(function (x, i) { return i > 4; });
        var idx = function (x) { return ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].indexOf(x.trim().slice(0, 3)); };
        s.split(',').forEach(function (part) {
            if (part.indexOf('-') > 0) { var a = idx(part.split('-')[0]), b = idx(part.split('-')[1]); if (a < 0 || b < 0) return; for (var i = a; ; i = (i + 1) % 7) { on[i] = true; if (i === b) break; } }
            else if (idx(part) >= 0) on[idx(part)] = true;
        });
        return on;
    }
    function formatDays(on) {
        var n = on.filter(Boolean).length;
        if (n === 7 || !n) return 'Daily';
        if (n === 2 && on[5] && on[6]) return 'Weekends';
        var first = on.indexOf(true), last = on.lastIndexOf(true);
        if (n > 2 && last - first + 1 === n) return DAYS[first] + '-' + DAYS[last];
        return DAYS.filter(function (d, i) { return on[i]; }).join(',');
    }
    function daysSay(on) {
        var f = formatDays(on);
        return f === 'Daily' ? 'every day' : f === 'Weekends' ? 'weekends' : f === 'Mon-Fri' ? 'school days (Mon–Fri)' : '';
    }
    function dayPick(key, v) {
        var on = parseDays(v);
        return '<div class="dpick">' + DAYS.map(function (d, i) { return '<button type="button" class="dp-day' + (on[i] ? ' on' : '') + '" title="' + d + '">' + d.slice(0, 2) + '</button>'; }).join('') +
            '<span class="dp-say mute small">' + esc(daysSay(on)) + '</span><input type="hidden"' + (key ? ' data-k="' + key + '"' : '') + ' value="' + esc(formatDays(on)) + '"></div>';
    }
    /** A to-do's "how often": daily on some days, or weekly – shown every day, reset on one day ("Weekly Sat"). */
    function oftenPick(v) {
        var m = String(v || '').match(/^weekly\s*(\w{3})/i), wk = !!m, rd = m ? m[1].slice(0, 1).toUpperCase() + m[1].slice(1, 3).toLowerCase() : 'Sat';
        return '<div class="opick"><select class="op-mode"><option value="daily"' + (wk ? '' : ' selected') + '>Daily, on…</option><option value="weekly"' + (wk ? ' selected' : '') + '>Weekly – resets on…</option></select>' +
            '<div class="op-daily"' + (wk ? ' hidden' : '') + '>' + dayPick('', wk ? 'Mon-Fri' : v) + '</div>' +
            '<div class="op-weekly"' + (wk ? '' : ' hidden') + '><select class="op-reset">' + DAYS.map(function (d) { return '<option' + (d === rd ? ' selected' : '') + '>' + d + '</option>'; }).join('') + '</select><span class="mute small">ticked off once a week</span></div>' +
            '<input type="hidden" class="op-val" data-k="Days" value="' + esc(wk ? 'Weekly ' + rd : formatDays(parseDays(v))) + '"></div>';
    }
    /** A reminder's "when": every week on some days, or on one date (shown as e.g. 23 December 2026). */
    function isoOf(v) {
        var s = String(v || '').trim(), m;
        if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/))) return s;
        if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})T/))) { var d = new Date(s); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
        if ((m = s.match(/^(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?$/))) { var y = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : String(new Date().getFullYear()); return y + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2); }
        return '';
    }
    function dmy(iso) { var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; }
    // A reminder's date: a button showing the date in words; pressing it opens the calendar to pick from.
    document.addEventListener('click', function (e) {
        var d = e.target.closest && e.target.closest('.rp-date'); if (!d) return;
        var inp = d.querySelector('.rp-dt'); try { if (inp.showPicker) { inp.showPicker(); e.preventDefault(); } else inp.focus(); } catch (x) { inp.focus(); }
    });
    function longDate(iso) { var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }) : ''; }
    function whenPick(v) {
        var iso = isoOf(v), date = !!iso;
        return '<div class="rpick"><select class="rp-mode"><option value="week"' + (date ? '' : ' selected') + '>Every week on…</option><option value="date"' + (date ? ' selected' : '') + '>On a date…</option></select>' +
            '<div class="rp-week">' + dayPick('', date ? 'Fri' : v || 'Fri').replace('<div class="dpick">', '<div class="dpick"' + (date ? ' hidden' : '') + '>') + '</div>' +
            '<div class="rp-date"' + (date ? '' : ' hidden') + '><span class="rp-say">' + esc(longDate(iso) || 'Pick a date') + ' <i>📅</i></span><input type="date" class="rp-dt" value="' + esc(iso) + '" aria-label="Date"></div>' +
            '<input type="hidden" class="rp-val" data-k="Day" value="' + esc(date ? dmy(iso) : formatDays(parseDays(v || 'Fri'))) + '"></div>';
    }
    /** Today's and tomorrow's reminders; from the switch time (5pm unless set on the Reminders page) only tomorrow's. */
    function reminders(b) {
        var at = String((DATA.state && DATA.state.remindersFrom) || '17:00'), d = new Date();
        if (at.length === 4) at = '0' + at;
        var evening = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) >= at, tmr = b.remindersTomorrow || [];
        function grp(label, list, cls) {
            return list.length ? '<div class="rems ' + cls + '"><em>' + label + '</em>' + list.map(function (r) { return '<span class="rem">' + esc(r) + '</span>'; }).join('') + '</div>' : '';
        }
        return evening ? grp('Tomorrow', tmr, 'now') : grp('Today', b.reminders || [], 'now') + grp('Tomorrow', tmr, 'next');
    }
    function pointsClick(e) {
        var s = DATA.state, el;
        if ((el = e.target.closest('[data-pen]'))) {
            var pp = el.getAttribute('data-pen').split(':'), b = s.boys[+pp[0]];
            var pv = +pp[1]; if (pv > 0 && !el.classList.contains('credit')) pv = -pv;
            act(pv > 0 ? { action: 'credit', boy: b.name, points: pv, reason: 'Credit' } : { action: 'penalty', boy: b.name, points: -pv, reason: 'Penalty' }, b.name + ' ' + (pv > 0 ? '+' + pv : '−' + -pv), true);
        } else if ((el = e.target.closest('[data-task]'))) {
            var tp = el.getAttribute('data-task').split(':'), bb = s.boys[+tp[0]], t = (bb.allTasks || bb.tasks).filter(function (x) { return x.id === tp[1]; })[0];
            el.classList.add('done');
            act({ action: 'complete', boy: bb.name, taskId: tp[1] }, bb.name + ' +' + t.points + ' for ' + t.text, true);
        } else if ((el = e.target.closest('[data-todo]'))) {
            var dp = el.getAttribute('data-todo').split(':'), b2 = s.boys[+dp[0]], td = b2.todos[+dp[1]];
            td.done = !td.done; el.classList.toggle('done', td.done);
            act({ action: 'todo', boy: b2.name, item: td.item, done: td.done });
        } else if ((el = e.target.closest('[data-cash]'))) {
            var b3 = s.boys[+el.getAttribute('data-cash')];
            if (confirm('Cash in ' + s.cashIn.points + ' points for £' + s.cashIn.value + ' for ' + b3.name + '?'))
                act({ action: 'cashin', boy: b3.name }, b3.name + ' cashed in £' + s.cashIn.value, true);
        } else if ((el = e.target.closest('[data-bonus]'))) {
            bonusSheet(s.boys[+el.getAttribute('data-bonus')]);
        } else if ((el = e.target.closest('[data-stmt]'))) {
            var who = s.boys[+el.getAttribute('data-stmt')].name;
            load().then(function () { statementSheet(DATA.state.boys.filter(function (x) { return x.name === who; })[0]); });
        } else if ((el = e.target.closest('[data-edit]'))) {
            taskSheet(DATA.tasks.filter(function (t) { return t.ID === el.getAttribute('data-edit'); })[0]);
        }
    }
    function bonusSheet(b) {
        sheet('<h2>Points for ' + esc(b.name) + '</h2><p class="mute">Use a minus number to take points off.</p>' +
            '<div class="chips quick">' + [5, 10, 20, 50].map(function (n) { return '<button class="chip" data-q="' + n + '">+' + n + '</button>'; }).join('') + '</div>' +
            '<label>Points</label><input id="bPts" type="number" inputmode="numeric" placeholder="e.g. 20 or -20">' +
            '<label>Reason <span class="cnt">max ' + L().reason + '</span></label><input id="bWhy" maxlength="' + L().reason + '" placeholder="e.g. Helped with shopping" autocomplete="off">' +
            '<div class="sheet-actions"><button class="btn ghost" id="bCancel">Cancel</button><button class="btn good" id="bSave">Save the points</button></div>');
        $('sheet').querySelector('.quick').onclick = function (e) { var q = e.target.closest('[data-q]'); if (q) $('bPts').value = q.getAttribute('data-q'); };
        $('bCancel').onclick = closeSheet;
        $('bSave').onclick = function () {
            var n = Number($('bPts').value);
            if (!n) { FD.toast('Enter some points', true); return; }
            closeSheet();
            act({ action: 'adjust', boy: b.name, points: n, reason: $('bWhy').value.trim() || (n > 0 ? 'Bonus' : 'Penalty') }, b.name + ' ' + (n > 0 ? '+' : '') + n, true);
        };
    }
    function statementSheet(b) {
        var rs = (DATA.ledger || []).filter(function (l) { return l.Boy === b.name; });
        sheet('<h2>' + esc(b.name) + '’s statement</h2><p class="mute">Balance ' + b.balance + ' points. Tap Remove to take an entry off.</p>' +
            (rs.length ? rs.map(function (l) {
                return '<div class="st big"><div><span>' + esc(l.Description) + '</span><small>' + esc(l.Timestamp) + '</small></div><b class="' + (l.Points < 0 ? 'neg' : 'pos') + '">' +
                    (l.Points > 0 ? '+' : '') + esc(l.Points) + '</b><button class="btn ghost sm" data-rm="' + esc(l.ID) + '">Remove</button></div>';
            }).join('') : '<div class="empty">Nothing yet</div>') + '<button class="btn ghost wide" id="sClose">Close</button>');
        $('sClose').onclick = closeSheet;
        $('sheet').onclick = function (e) {
            var r = e.target.closest('[data-rm]'); if (!r) return;
            if (!confirm('Remove this entry?')) return;
            closeSheet();
            act({ action: 'undo', id: r.getAttribute('data-rm') }, 'Removed').then(load);
        };
    }
    function taskSheet(t) {
        var names = ['All'].concat(DATA.boys.map(function (b) { return b.Name; }).filter(Boolean));
        t = t || { ID: '', Task: '', Points: '', Boy: 'All', Repeat: 'once', Order: '', Active: true };
        sheet('<h2>' + (t.ID ? 'Edit task' : 'New task') + '</h2>' +
            '<label>Task <span class="cnt">max ' + L().task + '</span></label><input id="tTask" maxlength="' + L().task + '" value="' + esc(t.Task) + '" placeholder="e.g. Tidy your bedroom" autocomplete="off">' +
            '<div class="two"><div><label>Points</label><input id="tPts" type="number" inputmode="numeric" value="' + esc(t.Points) + '"></div>' +
            '<div><label>Order</label><input id="tOrd" type="number" inputmode="numeric" value="' + esc(t.Order) + '" placeholder="10"></div></div>' +
            '<label>For</label><select id="tBoy">' + names.map(function (n) { return '<option' + (n === (t.Boy || 'All') ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '</select>' +
            '<label>Repeats</label><select id="tRep">' + [['once', 'Once (gone when done)'], ['daily', 'Daily (back tomorrow)'], ['always', 'Always available']].map(function (o) {
                return '<option value="' + o[0] + '"' + (o[0] === t.Repeat ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
            '<div class="sheet-actions"><button class="btn ghost" id="tCancel">Cancel</button><button class="btn good" id="tSave">Save the task</button></div>' +
            (t.ID ? '<div class="sheet-actions"><button class="btn ghost" id="tPause">' + (t.Active ? 'Pause' : 'Resume') + '</button><button class="btn bad" id="tDel">Delete</button></div>' : ''));
        $('tCancel').onclick = closeSheet;
        $('tSave').onclick = function () {
            var task = { ID: t.ID, Task: $('tTask').value.trim(), Points: $('tPts').value, Boy: $('tBoy').value, Repeat: $('tRep').value, Order: $('tOrd').value, Active: t.Active !== false };
            act({ action: 'saveTask', task: task }, 'Task saved').then(function () { closeSheet(); if ($('fTasks')) $('fTasks').open = true; }, function () {});
        };
        if (t.ID) {
            $('tPause').onclick = function () { act({ action: 'saveTask', task: Object.assign({}, t, { Active: !t.Active }) }, t.Active ? 'Paused' : 'Resumed').then(closeSheet, function () {}); };
            $('tDel').onclick = function () { if (confirm('Delete this task? Points already earned stay.')) act({ action: 'deleteTask', id: t.ID }, 'Deleted').then(closeSheet, function () {}); };
        }
    }

    /* ================================================================ lists: notes, shopping, to-dos together */

    function renderMemos() { renderListsOf('Notes', function (w) { return w.type === 'memo'; }, 'No notes on the screen', 'Add a Notes widget',
        howBox('notes', 'How notes work', '<p>Notes are the sticky notes on the dashboard’s Notes widget. Add one here, in Family Admin or by voice (“Note: dentist moved to Thursday”); tap one on the dashboard, or ✕ here, to take it off. They go by themselves after the number of days set in the widget’s settings.</p>')); }
    function renderLists() { renderListsOf('Lists and To-Dos', function (w) { return w.type === 'list' || w.type === 'todo'; }, 'No lists on the screen', 'Add a General List or To-Do List (Google) widget',
        howBox('lists', 'How lists work', '<p><b>To-Do (Google)</b> is linked to Google Tasks: it shows the tasks in your family’s Google account, with due dates and ★ priorities, so they also appear in Gmail, Google Calendar and the Google Tasks app.</p>' +
        '<p>All the others are <b>general lists</b> you make yourself – shopping, packing, anything. Each one is its own widget on the dashboard: tick things off there or here, then clear the ticked ones.</p>')); }
    function renderListsOf(name, which, none, how, explain) {
        title(name);
        var ws = distinct(which).sort(function (a, b) { return (b.type === 'todo') - (a.type === 'todo'); });      // To-Do (Google) first
        if (!ws.length) { $('body').innerHTML = card(none, '<p class="mute">' + how + ' on Setup, on a computer: ' + esc(deskShort()) + '.</p>'); return; }
        // Only one list at a time can be edited here (the editors share element ids), so the others show a summary.
        var open = sessionStorage.getItem('fdadmin.openList') || ws[0].id;
        if (!ws.some(function (w) { return w.id === open; })) open = ws[0].id;
        $('body').innerHTML = (explain || '') + (ws.length < 2 ? '<div id="lseg"></div>' : '<div class="seg lseg" id="lseg">' + ws.map(function (w) { return '<button data-l="' + esc(w.id) + '" class="' + (w.id === open ? 'on' : '') + '">' + FDIco(typeOf(w.type)) + ' ' + esc(widgetName(w)) + '</button>'; }).join('') + '</div>') +
            '<div id="lone">' + VIEWS[widgetOf(open).type](widgetOf(open)) + '</div>';
        $('lseg').onclick = function (e) { var b = e.target.closest('[data-l]'); if (b) { try { sessionStorage.setItem('fdadmin.openList', b.getAttribute('data-l')); } catch (x) { /* fine */ } render(); } };
        WIRE[widgetOf(open).type](widgetOf(open));
    }

    /* the List and To-do widgets' items, edited right here */
    function listEditor(w) {
        return '<div class="ls-add"><input id="lsNew" maxlength="' + (L().listItem || 30) + '" placeholder="Add an item…" autocomplete="off"><button class="btn fp-add" id="lsAdd">+ Add an item</button></div>' +
            '<div id="lsItems">' + listItems(w) + '</div>';
    }
    function listItems(w) {
        var d = (DATA.lists || {})[w.id];
        if (!d) return '<div class="mute small">Refresh to see the list.</div>';
        if (d.error) return '<div class="err small">' + esc(d.error) + '</div>';
        var done = d.items.filter(function (i) { return i.done; }).length;
        return (d.items.length ? d.items.map(function (i) {
            return '<div class="ls-row"><button class="todo' + (i.done ? ' done' : '') + '" data-ltog="' + esc(i.id) + '"><span class="box"></span><span class="ls-t">' + esc(i.text) +
                (i.due ? '<small>' + esc(daysTo(i.due) < 0 ? 'Overdue · ' + nice(i.due) : nice(i.due)) + '</small>' : '') + '</span></button>' +
                (w.type === 'todo' ? '<button class="star' + (i.star ? ' on' : '') + '" data-lstar="' + esc(i.id) + '" aria-label="Priority">' + (i.star ? '★' : '☆') + '</button>' : '') +
                '<button class="x" data-lrm="' + esc(i.id) + '">✕</button></div>';
        }).join('') : '<div class="mute small">Nothing on the list</div>') +
            (done ? '<div class="ladd-row"><button class="btn ghost fp-add" id="lsClear">Clear ' + done + ' ticked</button></div>' : '');
    }
    function wireList(w) {
        function op(body) {
            body.action = 'listItem'; body.widget = w.id;
            return act(body).then(function (d) { if (d && d.data) DATA.lists[w.id] = d.data; if ($('lsItems')) { $('lsItems').innerHTML = listItems(w); bindClear(); } });
        }
        function bindClear() { if ($('lsClear')) $('lsClear').onclick = function () { op({ op: 'clearDone' }); }; }
        $('lsAdd').onclick = function () { var t = $('lsNew').value.trim(); if (!t) return; $('lsNew').value = ''; op({ op: 'add', text: t }); };
        $('lsNew').onkeydown = function (e) { if (e.key === 'Enter') $('lsAdd').onclick(); };
        $('lsItems').onclick = function (e) {
            var el;
            if ((el = e.target.closest('[data-ltog]'))) { el.classList.toggle('done'); op({ op: 'toggle', id: el.getAttribute('data-ltog') }); }
            else if ((el = e.target.closest('[data-lstar]'))) { el.classList.toggle('on'); el.textContent = el.classList.contains('on') ? '★' : '☆'; op({ op: 'star', id: el.getAttribute('data-lstar') }); }
            else if ((el = e.target.closest('[data-lrm]'))) op({ op: 'remove', id: el.getAttribute('data-lrm') });
        };
        bindClear();
    }

    /* Memo widget: notes added from the phone */
    var NOTE_COLOURS = ['#ffe58a', '#ffc2d4', '#b9e6ff', '#c8f2b5', '#e3d1ff', '#ffd8a8', '#b2f0e6', '#d8e2ff'];
    /** The notes as they look on the screen (sticky notes, newest last), each with ✕ – then a box to add one. */
    function memoEditor() {
        var max = L().maxNotes || 6, n = (DATA.memos || []).length;
        return '<div id="mmItems">' + memoItems() + '</div>' +
            card('Add a note', n >= max ? '<p class="mute small">There are ' + max + ' notes – the most that fit (3 pages on the screen). Remove one to add another.</p>' :
                '<div class="ls-add"><input id="mmNew" maxlength="' + (L().memo || 80) + '" placeholder="Write a note…" autocomplete="off"></div>' +
                '<div class="ls-add"><input id="mmFrom" maxlength="12" placeholder="From (optional)" value="' + esc(localStorage.getItem('fdadmin.from') || '') + '" autocomplete="off"><button class="btn fp-add" id="mmAdd">+ Add a note</button></div>' +
                '<p class="mute small">' + n + ' of ' + max + ' notes. The screen shows two at a time and turns the page by itself.</p>');
    }
    function memoItems() {
        var m = DATA.memos || [];
        return m.length ? '<div class="stickies">' + m.map(function (x, i) {
            return '<div class="sticky' + (x.old ? ' old' : '') + '" style="--nc:' + NOTE_COLOURS[i % NOTE_COLOURS.length] + ';--rot:' + ((i % 3) - 1) * 1.2 + 'deg"><span>' + esc(x.text) + '</span><small>' + (x.from ? '— ' + esc(x.from) + ', ' : '') + esc(x.added) + '</small>' +
                (x.old ? '<small class="old-tag">Not on screens – over ' + (x.keepDays || 7) + ' days old</small>' : '') +
                '<button class="x" data-mrm="' + esc(x.id) + '" aria-label="Remove">✕</button></div>';
        }).join('') + '</div>' : card('', '<div class="mute small">No notes on the screen</div>');
    }
    function wireMemo() {
        function after() { return load(); }
        if ($('mmAdd')) $('mmAdd').onclick = function () {
            var t = $('mmNew').value.trim(), f = $('mmFrom').value.trim(); if (!t) return;
            try { localStorage.setItem('fdadmin.from', f); } catch (e) { /* ignore */ }
            $('mmNew').value = '';
            act({ action: 'memo', op: 'add', text: t, from: f }, 'Note saved').then(after, function () { $('mmNew').value = t; });
        };
        if ($('mmNew')) $('mmNew').onkeydown = function (e) { if (e.key === 'Enter') $('mmAdd').onclick(); };
        $('mmItems').onclick = function (e) { var b = e.target.closest('[data-mrm]'); if (b) act({ action: 'memo', op: 'remove', id: b.getAttribute('data-mrm') }, 'Removed').then(after, function () {}); };
    }

    /* Weasley Clock: move people by hand, and the links for phone automations */
    function whereEditor(w) {
        var d = ((DATA.whereabouts || []).filter(function (x) { return x.id === w.id; })[0] || {}).data;
        if (!d) return '<div class="mute small">Refresh to see everyone.</div>';
        var c = FD.config(), base = c.url + '?action=where&code=' + encodeURIComponent(c.code);
        return d.people.map(function (p) {
            return '<label>' + esc(p.name) + '</label><select data-who="' + esc(p.name) + '">' + ['<option value="">(not set)</option>'].concat(d.places.map(function (pl) {
                return '<option' + (pl === p.place ? ' selected' : '') + '>' + esc(pl) + '</option>'; })).join('') + '</select>';
        }).join('') +
        '<details class="adv"><summary>Move the hands automatically from phones</summary>' +
        '<p class="small">Each person’s phone can move their own hand when they arrive somewhere. Set it up once per place, on that person’s phone:</p>' +
        '<ol class="small wh-steps"><li>Choose the person and the place here, then <b>Copy the link</b>.</li>' +
        '<li><b>iPhone:</b> open <b>Shortcuts</b> → Automation → <b>+</b> → <b>Arrive</b> → choose the place on the map → Run Immediately → add the action <b>Get Contents of URL</b> and paste the link.<br>' +
        '<b>Android:</b> install <b>MacroDroid</b> → Add Macro → trigger <b>Location</b> (Enter area) → action <b>HTTP Request</b> → paste the link.</li>' +
        '<li>Repeat for each place they go. Tip: add a <b>Leave</b> automation for Home with the place set to Travelling.</li></ol>' +
        '<div class="wh-make"><select id="whWho">' + d.people.map(function (p) { return '<option>' + esc(p.name) + '</option>'; }).join('') + '</select>' +
        '<select id="whPl">' + d.places.map(function (pl) { return '<option>' + esc(pl) + '</option>'; }).join('') + '</select>' +
        '<button class="btn" id="whCopy">Copy the link</button></div>' +
        '<textarea readonly rows="2" id="whLink" data-base="' + esc(base) + '"></textarea>' +
        '<p class="mute small">The link contains your access code – only put it on family phones.</p>' +
        '<details class="adv"><summary>Other ways (for the technically minded)</summary>' +
        '<label>Send the phone’s position instead (it picks the nearest place, otherwise Travelling)</label><textarea readonly rows="3">' + esc(base + '&person=NAME&lat=LATITUDE&lon=LONGITUDE') + '</textarea>' +
        '<label>OwnTracks app (HTTP mode) URL</label><textarea readonly rows="3">' + esc(c.url + '?owntracks=1&code=' + encodeURIComponent(c.code) + '&person=NAME') + '</textarea></details></details>';
    }
    /** The clock face as it looks on the dashboard. */
    function whereFace(w) {
        var d = ((DATA.whereabouts || []).filter(function (x) { return x.id === w.id; })[0] || {}).data;
        if (!d || !d.places) return '';
        var P = d.places, n = Math.max(P.length, 2), ang = function (i) { return -90 + (360 / n) * i; }, f = function (v) { return v.toFixed(1); };
        var svg = '<circle r="98" class="wc-ring"/><circle r="90" class="wc-dial"/>';
        P.forEach(function (name, i) {
            var a = (ang(i) + 180 / n) * Math.PI / 180, b = ang(i) * Math.PI / 180;
            svg += '<line x1="' + f(Math.cos(a) * 62) + '" y1="' + f(Math.sin(a) * 62) + '" x2="' + f(Math.cos(a) * 90) + '" y2="' + f(Math.sin(a) * 90) + '" class="wc-tick"/>' +
                '<text x="' + f(Math.cos(b) * 76) + '" y="' + f(Math.sin(b) * 76) + '" class="wc-place" text-anchor="middle" dominant-baseline="central">' + esc(name) + '</text>';
        });
        var at = {};
        d.people.forEach(function (p) { var i = P.indexOf(p.place); if (i < 0) i = P.length - 1; (at[i] = at[i] || []).push(p); });
        Object.keys(at).forEach(function (k) {
            at[k].forEach(function (p, j, g) {
                var a = (ang(+k) + (j - (g.length - 1) / 2) * Math.min(16, 60 / g.length)) * Math.PI / 180, len = 60 - j * 9, x = f(Math.cos(a) * len), y = f(Math.sin(a) * len);
                svg += '<g class="wc-hand" style="--hc:' + esc(p.colour) + '"><line x1="0" y1="0" x2="' + x + '" y2="' + y + '"/><circle cx="' + x + '" cy="' + y + '" r="7.5"/><text x="' + x + '" y="' + y + '" text-anchor="middle" dominant-baseline="central">' + esc(p.name.charAt(0)) + '</text></g>';
            });
        });
        return card('How it looks on the screen', '<div class="wc-face"><svg viewBox="-100 -100 200 200">' + svg + '<circle r="5" class="wc-pin"/></svg></div>');
    }
    function wireWhere() {
        var link = $('whLink');
        if (link) {
            var mk = function () { link.value = link.getAttribute('data-base') + '&person=' + encodeURIComponent($('whWho').value) + '&place=' + encodeURIComponent($('whPl').value); };
            $('whWho').onchange = $('whPl').onchange = mk; mk();
            $('whCopy').onclick = function () {
                var done = function () { $('whCopy').textContent = 'Copied ✓'; setTimeout(function () { $('whCopy').textContent = 'Copy the link'; }, 1800); };
                if (navigator.clipboard) navigator.clipboard.writeText(link.value).then(done, function () { link.select(); document.execCommand('copy'); done(); });
                else { link.select(); document.execCommand('copy'); done(); }
            };
        }
        Array.prototype.forEach.call(document.querySelectorAll('#body [data-who]'), function (sel) {
            sel.onchange = function () {
                if (!sel.value) return;
                act({ action: 'where', person: sel.getAttribute('data-who'), place: sel.value, how: 'phone app' }, sel.getAttribute('data-who') + ' → ' + sel.value).then(function () { load(); }, function () {});
            };
        });
    }

    /* Spotify: one-off connection */
    function spotifyBox() {
        var c = FD.config(), ok = DATA.spotifyConnected;
        var hasKeys = (DATA.install || []).some(function (f) { return f.k === 'SpotifyClientId' && f.value; });
        return '<h3 class="sh">Spotify account</h3><p class="mute small">' + (ok ? '✅ Connected.' : hasKeys ? 'Not connected yet.' :
            'First create an app at developer.spotify.com and put its Client ID and secret in System → External data keys.') + ' Spotify needs Premium for play/pause/skip.</p>' +
            (hasKeys ? '<a class="btn wide" target="_blank" rel="noopener" href="' + esc(c.url + '?spotify=login&key=' + encodeURIComponent(c.code)) + '">' + (ok ? 'Reconnect Spotify' : 'Connect Spotify') + '</a>' : '<button class="btn ghost wide" data-go="s/keys">API keys</button>');
    }

    /* ================================================================ screen layout: pages & widgets */

    /** Same packing as the screen: a full widget takes a column, two half widgets share one. */
    function pack(ws) {
        var cols = [];
        ws.filter(function (w) { return w.show; }).forEach(function (w) {
            var last = cols[cols.length - 1];
            if (w.size === 'half' && last && last.length === 1 && last[0].size === 'half') last.push(w); else cols.push([w]);
        });
        return cols;
    }
    function preview(pid) {
        var cols = pack(widgetsOn(pid)), n = (DATA.limits && DATA.limits.columns) || 4, html = '';
        for (var i = 0; i < Math.max(n, cols.length); i++) {
            var c = cols[i] || [];
            html += '<div class="pv-col' + (i >= n ? ' over' : '') + '">' + (c.length ? c.map(function (w) {
                var T = typeOf(w.type);
                return '<button class="pv-w ' + w.size + '" data-w="' + esc(w.id) + '"><span>' + FDIco(T) + '</span><b>' + esc(T.name) + '</b></button>';
            }).join('') : '<span class="pv-empty">empty</span>') + '</div>';
        }
        var over = cols.length - n;
        return '<div class="pv">' + html + '</div>' + (over > 0 ? '<p class="err small">' + over + ' column' + (over > 1 ? 's' : '') + ' won’t fit on the screen – make some widgets half height, move them to another page or hide them.</p>' : '');
    }
    function renderLayout() {
        title('Screens');
        // The Setup website has the drag-and-drop editor (setup/editor.js).
        if (DESK && window.FDEditor) {
            window.FDEditor.render($('body'), { data: function () { return DATA; }, act: act, setData: setData, esc: esc, typeOf: typeOf, pageTypeOf: pageTypeOf,
                widgetSheet: function (id) { widgetSheet(widgetOf(id)); }, pageSheet: function (id) { pageSheet(pageOf(id)); }, summary: summary, toast: FD.toast,
                // A calendar page's own settings, shown under its picture in the editor.
                // The first calendar page also holds the family's calendars (Today & tomorrow, the countdown and the phone app use them too).
                pageForm: function (id) {
                    var p = pageOf(id); if (!p) return '';
                    var main = calPage() && calPage().id === id, defs = pageTypeOf(p.type).settings.filter(function (f) { return f.k === 'DefaultView' || f.k === 'AlignWeekdays'; });
                    var inst = function (k) { return ((DATA.install || []).filter(function (f) { return f.k === k; })[0] || {}).value || ''; };
                    // New events go in the same calendar (or your main one, when it shows every calendar).
                    return '<div class="ps-grid"><div class="ps-cal">' + (main ? calPick('Which Google Calendar to link to', 'data-set="CalendarIds"', inst('CalendarIds') || 'default', false)
                        : calPick('Which Google Calendar to link to', 'data-f="Calendars"', (p.settings || {}).Calendars || '', true)) + '</div>' +
                        '<div class="ps-look">' + fields(defs, p.settings || {}) + '</div></div>';
                },
                afterForm: applyWhen, familyLink: function () { return '#/famcfg'; },
                calSetup: function (el, id) { if (window.FDCalSetup) window.FDCalSetup.render(el, id, { data: function () { return DATA; }, act: act, toast: FD.toast }); },
                savePageSettings: function (id, vals, inst) {
                    if (inst && 'CalendarIds' in inst) inst.AddToCalendar = inst.CalendarIds === 'all' ? 'default' : inst.CalendarIds;
                    if ('Calendars' in vals) vals.AddTo = vals.Calendars && vals.Calendars !== 'all' ? vals.Calendars : '';
                    var p = pageOf(id); if (p) Object.keys(vals).forEach(function (k) { (p.settings = p.settings || {})[k] = vals[k]; });
                    var first = inst && Object.keys(inst).length ? act({ action: 'saveInstall', values: inst }) : Promise.resolve();
                    return first.then(function () { return act({ action: 'savePage', page: { id: id, settings: vals } }, 'Saved – the screen updates within a minute'); }); } });
            return;
        }
        var pages = DATA.pages || [];
        $('body').innerHTML = '<p class="mute small help">Which widgets go on each page, and how tall. Each widget is a quarter of the screen wide, full or half height; two half-height widgets share a column. ' +
            'Tap a widget to move, resize or hide it – its own settings are on its page in Family, Lists or Other.</p>' +
            '<details class="card fold"><summary><b>One layout for every screen</b><span class="mute">Corsair XENEON EDGE, tablet and computer</span></summary><p class="small">' +
            '<b>Corsair XENEON EDGE:</b> all four columns. <b>Tablet:</b> two columns at a time – a page with more than two columns gets two buttons, e.g. Home 1 and Home 2. The children’s page fits 3 children a screen (on a tablet each child’s card is stacked, thinner and taller), with more buttons if needed. ' +
            '<b>Computer:</b> the Corsair XENEON EDGE layout, scaled to fit the window (the calendar’s Year view uses the whole window). So you only set it up once.</p></details>' +
            pages.map(function (p, i) {
                var ws = widgetsOn(p.id), isW = p.type === 'widgets';
                return '<section class="card pg' + (p.show ? '' : ' off') + '"><div class="pg-top"><span class="pg-ico">' + esc(p.icon) + '</span><h2>' + esc(p.title) + '</h2>' +
                    '<span class="badge">' + esc(isW ? ws.length + ' widget' + (ws.length === 1 ? '' : 's') : pageTypeOf(p.type).name) + '</span>' + (p.show ? '' : '<span class="badge">hidden</span>') +
                    '<button class="mini" data-pmove="' + esc(p.id) + ':-1"' + (i ? '' : ' disabled') + '>▲</button><button class="mini" data-pmove="' + esc(p.id) + ':1"' + (i < pages.length - 1 ? '' : ' disabled') + '>▼</button>' +
                    '<button class="btn ghost sm" data-pedit="' + esc(p.id) + '">Edit</button></div>' +
                    (isW ? preview(p.id) + '<div class="wl">' + ws.map(function (w, j) {
                        var T = typeOf(w.type);
                        var bk = backupFor(w), tm = w.when ? '⏰ ' + w.when.ShowDays + ' ' + w.when.ShowFrom + '–' + w.when.ShowUntil + (w.when.OtherTimes ? ', then ' + typeOf(w.when.OtherTimes).name : '') : '';
                        return '<div class="wrow' + (w.show ? '' : ' off') + (w.pending ? ' pending' : '') + '"><button class="wmain" data-w="' + esc(w.id) + '"><span class="wico">' + FDIco(T) + '</span><span class="wtx"><b>' + esc(T.name) + '</b><small>' +
                            esc(bk ? '⏰ Shown in place of ' + bk + ' at other times' : tm || summary(w)) + '</small></span><span class="badge">' + (bk || (w.when && w.when.OtherTimes) ? 'timed' : w.show ? w.size : 'hidden') + '</span></button>' +
                            '<button class="mini" data-wmove="' + esc(w.id) + ':-1"' + (j ? '' : ' disabled') + '>▲</button><button class="mini" data-wmove="' + esc(w.id) + ':1"' + (j < ws.length - 1 ? '' : ' disabled') + '>▼</button></div>';
                    }).join('') + '</div><button class="btn wide" data-wadd="' + esc(p.id) + '">+ Add a widget to ' + esc(p.title) + '</button>' : '') +
                    '</section>';
            }).join('') +
            '<button class="btn wide" id="pAdd">+ New widget page</button>';
        $('pAdd').onclick = function () { newPageSheet(); };
        $('body').onclick = function (e) {
            var el;
            if ((el = e.target.closest('[data-w]'))) widgetSheet(widgetOf(el.getAttribute('data-w')));
            else if ((el = e.target.closest('[data-wmove]'))) { var a = el.getAttribute('data-wmove').split(':'); moveNow('w', a[0], +a[1]); }
            else if ((el = e.target.closest('[data-pmove]'))) { var b = el.getAttribute('data-pmove').split(':'); moveNow('p', b[0], +b[1]); }
            else if ((el = e.target.closest('[data-pedit]'))) pageSheet(pageOf(el.getAttribute('data-pedit')));
            else if ((el = e.target.closest('[data-wadd]'))) addWidgetSheet(el.getAttribute('data-wadd'));
        };
    }
    /** One line under each widget's name: its key settings. */
    function summary(w) {
        var s = w.settings || {};
        switch (w.type) {
            case 'trains': return s.From + ' → ' + s.To;
            case 'traffic': return lines(s.Destinations).join(', ');
            case 'weather': return s.Location || 'Home';
            case 'bins': return s.Source === 'Calendar link' ? 'your council’s calendar link' : s.Source === 'Repeating schedule' ? (lines(s.Schedule).length ? 'entered by hand – ' + lines(s.Schedule).join(', ') : 'not set up yet') : s.Postcode || s.Council ? 'your council, automatically' + (s.Postcode ? ' (' + s.Postcode + ')' : '') : 'not set up yet';
            case 'flights': return 'Within ' + s.RadiusMiles + ' miles';
            case 'news': return s.Feed;
            case 'photos': return s.Source + ((s.Source === 'Google Drive folder' ? s.DriveFolder : s.AlbumLink) ? '' : ' – link needed');
            case 'clock': return lines(s.Zones).join(', ') || 'Local time';
            case 'list': return s.ListName + ' · ' + s.Source;
            case 'timer': return String(s.Presets || '').split(',').filter(Boolean).map(function (n) { n = +n; return n >= 60 && n % 60 === 0 ? n / 60 + ' hr' : n + ' min'; }).join(' · ');
            case 'countdown': return s.Categories ? 'Calendar: ' + s.Categories : 'Your own dates';
            case 'whereabouts': return lines(s.People).join(', ');
            case 'bus': return s.StopName || (s.StopCode ? s.StopCode : 'Nearest stop to home');
            case 'todo': return 'Google Tasks' + (s.TasksList ? ' · ' + s.TasksList : '');
            case 'words': return s.Language + (s.Duolingo ? ' · Duolingo: ' + s.Duolingo : '');
            case 'spotify': return DATA.spotifyConnected ? 'Connected' : 'Not connected yet';
            case 'quote': return 'quotes from ' + (/^Another/.test(s.Source || '') ? 'your own link' : /^Zen/.test(s.Source || '') ? 'ZenQuotes' : 'the built-in list') + ', a new one ' + String(s.Change || 'Every day').toLowerCase();
            default: return typeOf(w.type).about || '';
        }
    }

    /** Form fields from the setting definitions sent by the Google script. */
    /** Calendar categories as tick boxes – stored as "Holiday, School holiday". */
    var MONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    function catsField(f, v, lab, help) {
        var cs = DATA.calSetup;
        if (!cs || !cs.groups) return null;
        var have = String(v == null ? '' : v).split(',').map(function (x) { return x.trim(); }).filter(Boolean);
        var key = function (x) { return String(x).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); };
        var names = cs.generals.map(function (c) { return c.name; }).concat(cs.groups.map(function (c) { return c.name; }));
        have.forEach(function (h) { if (!names.some(function (n) { return key(n) === key(h); })) names.push(h); });
        var colour = function (n) { var c = cs.generals.concat(cs.groups).filter(function (x) { return x.name === n; })[0]; return c ? c.colour : '#999'; };
        var on = function (n) { return have.some(function (h) { return key(h) === key(n); }); };
        return lab + '<div class="cd-cats" data-cd="cats">' + (names.length ? names.map(function (n) {
            return '<label class="cd-cat"><input type="checkbox" value="' + esc(n) + '"' + (on(n) ? ' checked' : '') + '><i style="background:' + esc(colour(n)) + '"></i><span>' + esc(n) + '</span></label>';
        }).join('') : '<p class="mute small">No calendar categories yet – add them under Calendar.</p>') +
            '<textarea hidden data-f="' + esc(f.k) + '">' + esc(have.join(', ')) + '</textarea></div>' + help;
    }
    /** "Your own dates" as rows: name, date picker, every year – stored as "Name | 3/4/2027" or "Name | 25 Dec". */
    function datesField(f, v, lab, help) {
        var rows = String(v == null ? '' : v).split('\n').map(function (line) {
            var p = line.split('|'); if (p.length < 2) return null;
            var name = p[0].trim(), spec = p.slice(1).join('|').trim().toLowerCase(), m, y = '', mo = '', d = '';
            if ((m = spec.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) { y = m[1]; mo = m[2]; d = m[3]; }
            else if ((m = spec.match(/^(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?$/))) { d = m[1]; mo = m[2]; y = m[3] || ''; }
            else if ((m = spec.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*\.?(?:\s+(\d{2,4}))?$/))) { d = m[1]; mo = MONS.map(function (x) { return x.toLowerCase(); }).indexOf(m[2]) + 1; y = m[3] || ''; }
            if (!d || !mo) return { name: name, iso: '', yearly: false };
            if (y && y.length === 2) y = '20' + y;
            var yearly = !y; if (yearly) y = String(new Date().getFullYear());
            return { name: name, iso: y + '-' + pad(mo) + '-' + pad(d), yearly: yearly };
        }).filter(Boolean);
        return lab + '<div class="cd-dates" data-cd="dates" data-max="' + (f.maxLines || 6) + '"><div class="cd-rows">' + rows.map(dateRow).join('') + '</div>' +
            '<button type="button" class="btn ghost small cd-add"' + (rows.length >= (f.maxLines || 6) ? ' disabled' : '') + '>+ Add a date</button>' +
            '<textarea hidden data-f="' + esc(f.k) + '">' + esc(v || '') + '</textarea></div>' + help;
    }
    function pad(n) { n = String(Number(n)); return n.length < 2 ? '0' + n : n; }
    function dateRow(r) {
        r = r || { name: '', iso: '', yearly: false };
        return '<div class="cd-row"><input class="cd-name" placeholder="e.g. Florida" maxlength="30" value="' + esc(r.name) + '">' +
            '<input class="cd-date" type="date" value="' + esc(r.iso) + '">' +
            '<label class="cd-yr" title="Comes round on this date every year"><input type="checkbox"' + (r.yearly ? ' checked' : '') + '><span>Every year</span></label>' +
            '<button type="button" class="cd-x" title="Remove" aria-label="Remove this date">✕</button></div>';
    }
    function cdSync(box) {
        var out = box.querySelector('[data-f]');
        if (box.getAttribute('data-cd') === 'cats') {
            out.value = Array.prototype.filter.call(box.querySelectorAll('input[type=checkbox]'), function (c) { return c.checked; }).map(function (c) { return c.value; }).join(', ');
            return;
        }
        out.value = Array.prototype.map.call(box.querySelectorAll('.cd-row'), function (row) {
            var name = row.querySelector('.cd-name').value.replace(/\|/g, ' ').trim(), iso = row.querySelector('.cd-date').value, yearly = row.querySelector('.cd-yr input').checked;
            if (!name || !iso) return '';
            var p = iso.split('-');
            return name + ' | ' + (yearly ? Number(p[2]) + ' ' + MONS[Number(p[1]) - 1] : Number(p[2]) + '/' + Number(p[1]) + '/' + p[0]);
        }).filter(Boolean).join('\n');
        var add = box.querySelector('.cd-add');
        add.disabled = box.querySelectorAll('.cd-row').length >= Number(box.getAttribute('data-max'));
    }
    document.addEventListener('input', function (e) { var b = e.target.closest && e.target.closest('[data-cd]'); if (b) cdSync(b); });
    document.addEventListener('change', function (e) { var b = e.target.closest && e.target.closest('[data-cd]'); if (b) cdSync(b); });
    document.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('[data-cd=dates]'); if (!b) return;
        if (e.target.closest('.cd-add')) {
            if (b.querySelectorAll('.cd-row').length >= Number(b.getAttribute('data-max'))) return;
            b.querySelector('.cd-rows').insertAdjacentHTML('beforeend', dateRow());
            var rs = b.querySelectorAll('.cd-name'); rs[rs.length - 1].focus();
        } else if (e.target.closest('.cd-x')) e.target.closest('.cd-row').remove();
        else return;
        cdSync(b);
    });

    /* A list setting as rows of boxes, instead of typing "Name | address" lines. The server says what's in each row
     * (f.rows); it's still stored as one line per row, the parts separated by |. With f.timed, each row can be shown all
     * the time or only on some days and between two times. */
    var TZS = [['Europe/London', 'UK'], ['Europe/Dublin', 'Ireland'], ['Atlantic/Canary', 'Canary Islands'], ['Europe/Lisbon', 'Portugal'], ['Europe/Paris', 'France, and most of Europe'], ['Europe/Madrid', 'Spain'],
        ['Europe/Athens', 'Greece, Cyprus'], ['Europe/Istanbul', 'Turkey'], ['Africa/Cairo', 'Egypt'], ['Africa/Johannesburg', 'South Africa'], ['Asia/Dubai', 'Dubai'], ['Asia/Kolkata', 'India'],
        ['Asia/Bangkok', 'Thailand'], ['Asia/Singapore', 'Singapore'], ['Asia/Hong_Kong', 'Hong Kong'], ['Asia/Shanghai', 'China'], ['Asia/Tokyo', 'Japan'], ['Australia/Perth', 'Perth'],
        ['Australia/Sydney', 'Sydney, Melbourne'], ['Pacific/Auckland', 'New Zealand'], ['America/New_York', 'New York, Orlando (US Eastern)'], ['America/Chicago', 'Chicago (US Central)'],
        ['America/Denver', 'Denver (US Mountain)'], ['America/Los_Angeles', 'Los Angeles (US Pacific)'], ['America/Toronto', 'Toronto'], ['America/Sao_Paulo', 'Brazil'], ['UTC', 'UTC']];
    function rwInput(c, i, v) {
        var a = ' class="rw-in" data-c="' + i + '"';
        if (c.type === 'colour') return '<input type="color"' + a + ' value="' + esc(/^#[0-9a-f]{6}$/i.test(v) ? v : '#3fa9f5') + '">';
        if (c.type === 'number') return '<input type="number" inputmode="numeric"' + a + (c.min != null ? ' min="' + c.min + '"' : '') + (c.max != null ? ' max="' + c.max + '"' : '') + ' placeholder="' + esc(c.ph || '') + '" value="' + esc(v) + '">';
        if (c.type === 'date') { var m = /^(\d\d?)\/(\d\d?)\/(\d{4})$/.exec(v || ''); return '<input type="date"' + a + ' value="' + esc(m ? m[3] + '-' + pad(m[2]) + '-' + pad(m[1]) : v) + '">'; }
        if (c.type === 'tz') {
            var list = TZS.slice(); if (v && !list.some(function (z) { return z[0] === v; })) list.push([v, v]);
            return '<select' + a + '>' + list.map(function (z) { return '<option value="' + esc(z[0]) + '"' + (z[0] === (v || 'America/New_York') ? ' selected' : '') + '>' + esc(z[1]) + '</option>'; }).join('') + '</select>';
        }
        return '<input' + a + (c.max ? ' maxlength="' + c.max + '"' : '') + ' placeholder="' + esc(c.ph || '') + '" value="' + esc(v) + '">';
    }
    function rwRow(f, parts) {
        parts = parts || [];
        var main = f.rows.map(function (c, i) {
            if (c.type === 'days' || c.type === 'span') return '';
            return '<label class="rw-c rw-' + c.type + '"><small>' + esc(c.label) + '</small>' + rwInput(c, i, parts[i] || '') + '</label>';
        }).join('');
        var when = '';
        if (f.timed) {
            var di = f.rows.findIndex(function (c) { return c.type === 'days'; }), ti = f.rows.findIndex(function (c) { return c.type === 'span'; });
            var days = parts[di] || '', t = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/.exec(parts[ti] || ''), some = !!(days || t);
            var hm = function (x) { return x ? pad(x.split(':')[0]) + ':' + x.split(':')[1] : ''; };
            when = '<div class="rw-when"><select class="rw-mode"><option value="all"' + (some ? '' : ' selected') + '>Show it all the time</option><option value="some"' + (some ? ' selected' : '') + '>Only on some days and times…</option></select>' +
                '<div class="rw-some"' + (some ? '' : ' hidden') + '>' + dayPick(null, days || 'Mon-Fri') +
                '<span class="rw-span">from <input type="time" class="rw-from" title="Leave both times empty for all day" value="' + esc(t ? hm(t[1]) : '') + '"> to <input type="time" class="rw-until" value="' + esc(t ? hm(t[2]) : '') + '"></span>' +
                '</div></div>';
        }
        return '<div class="rw-row"><div class="rw-main">' + main + '<button type="button" class="rw-x" title="Remove" aria-label="Remove">✕</button></div>' + when + '</div>';
    }
    function rowsField(f, v, lab, help) {
        var lines = String(v == null ? '' : v).split('\n').filter(function (l) { return l.trim(); });
        var max = f.maxLines || 6;
        return lab + help + '<div class="rw" data-rows="' + esc(f.k) + '" data-max="' + max + '"><div class="rw-list">' +
            lines.map(function (l) { return rwRow(f, l.split('|').map(function (x) { return x.trim(); })); }).join('') + '</div>' +
            '<button type="button" class="btn ghost small rw-add"' + (lines.length >= max ? ' disabled' : '') + '>' + esc(f.addLabel || '+ Add') + '</button>' +
            '<textarea hidden data-f="' + esc(f.k) + '">' + esc(v || '') + '</textarea></div>';
    }
    var RW = {};      // the row definitions of each list setting on show, by key
    function rwSync(box) {
        var f = RW[box.getAttribute('data-rows')]; if (!f) return;
        box.querySelector('[data-f]').value = Array.prototype.map.call(box.querySelectorAll('.rw-row'), function (row) {
            var parts = f.rows.map(function (c, i) {
                if (c.type === 'days' || c.type === 'span') {
                    if (row.querySelector('.rw-mode').value !== 'some') return '';
                    if (c.type === 'days') { var d = formatDays(Array.prototype.map.call(row.querySelectorAll('.dp-day'), function (b) { return b.classList.contains('on'); })); return d === 'Daily' ? '' : d; }
                    var a = row.querySelector('.rw-from').value, b = row.querySelector('.rw-until').value;
                    return a && b ? a + '-' + b : '';
                }
                var inp = row.querySelector('[data-c="' + i + '"]'); return inp ? inp.value.replace(/\|/g, ' ').trim() : '';
            });
            if (!parts[0]) return '';
            while (parts.length && !parts[parts.length - 1]) parts.pop();
            return parts.join(' | ');
        }).filter(Boolean).join('\n');
        box.querySelector('.rw-add').disabled = box.querySelectorAll('.rw-row').length >= Number(box.getAttribute('data-max'));
    }
    document.addEventListener('input', function (e) { var b = e.target.closest && e.target.closest('[data-rows]'); if (b) rwSync(b); });
    document.addEventListener('change', function (e) {
        var b = e.target.closest && e.target.closest('[data-rows]'); if (!b) return;
        if (e.target.classList.contains('rw-mode')) e.target.closest('.rw-when').querySelector('.rw-some').hidden = e.target.value !== 'some';
        rwSync(b);
    });
    document.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('[data-rows]'); if (!b) return;
        var f = RW[b.getAttribute('data-rows')], t;
        if ((t = e.target.closest('.rw-add'))) {
            if (b.querySelectorAll('.rw-row').length >= Number(b.getAttribute('data-max'))) return;
            b.querySelector('.rw-list').insertAdjacentHTML('beforeend', rwRow(f, []));
            var ins = b.querySelectorAll('.rw-row'); var first = ins[ins.length - 1].querySelector('.rw-in'); if (first) first.focus();
        } else if ((t = e.target.closest('.rw-x'))) t.closest('.rw-row').remove();
        else if ((t = e.target.closest('.dp-day'))) {
            t.classList.toggle('on');
            var dp = t.closest('.dpick'), on = Array.prototype.map.call(dp.querySelectorAll('.dp-day'), function (x) { return x.classList.contains('on'); });
            dp.querySelector('.dp-say').textContent = daysSay(on);
        } else return;
        rwSync(b);
    });

    function field(f, v) {
        var id = 'f_' + f.k, help = f.help ? '<div class="mute small hint">' + esc(f.help) + '</div>' : '';
        var lab = '<label for="' + id + '">' + esc(f.label) + (f.max && f.type === 'text' ? ' <span class="cnt">max ' + f.max + '</span>' : '') + '</label>';
        if (f.ui === 'rows' && f.rows) { RW[f.k] = f; return rowsField(f, v, '<label>' + esc(f.label) + '</label>', help); }
        if (f.type === 'minutes') return '<label>' + esc(f.label) + '</label>' + minutesPick(f.k, v == null ? f.def : v) + help;
        if (f.ui === 'cats' || f.ui === 'dates') {
            var lab2 = '<label>' + esc(f.label) + '</label>', h = f.ui === 'cats' ? catsField(f, v, lab2, help) : datesField(f, v, lab2, help);
            if (h) return h;
        }
        if (f.type === 'bool') return '<label class="tog"><input type="checkbox" id="' + id + '" data-f="' + esc(f.k) + '"' + (v ? ' checked' : '') + '><span>' + esc(f.label) + '</span></label>' + help;
        if (f.type === 'select') return lab + '<select id="' + id + '" data-f="' + esc(f.k) + '">' + f.options.map(function (o) { return '<option' + (o === v ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '</select>' + help;
        if (f.type === 'lines') return lab + '<textarea id="' + id + '" data-f="' + esc(f.k) + '" rows="' + Math.max(2, (f.maxLines || 3)) + '">' + esc(v) + '</textarea>' + help;
        var t = f.type === 'number' ? ' type="number" inputmode="numeric"' + (f.min != null ? ' min="' + f.min + '"' : '') + (f.max != null ? ' max="' + f.max + '"' : '')
            : f.type === 'url' ? ' type="url" inputmode="url"' : f.type === 'time' ? ' type="time"' : f.type === 'crs' ? ' maxlength="3" autocapitalize="characters"' : (f.max ? ' maxlength="' + f.max + '"' : '');
        return lab + '<input id="' + id + '" data-f="' + esc(f.k) + '" value="' + esc(v) + '"' + t + ' autocomplete="off">' + help;
    }
    function fields(defs, vals) {
        var main = defs.filter(function (f) { return !f.advanced; }), adv = defs.filter(function (f) { return f.advanced; });
        // A setting that only matters for some choices of another (e.g. Bins: the calendar link only for "Calendar link").
        var one = function (f) { var h = field(f, vals[f.k]); return f.when ? '<div class="fwhen" data-wk="' + esc(f.when[0]) + '" data-wv="' + esc(JSON.stringify(f.when[1])) + '">' + h + '</div>' : h; };
        return main.map(one).join('') + (adv.length ? '<details class="adv"><summary>More settings</summary>' + adv.map(one).join('') + '</details>' : '');
    }
    function applyWhen() {
        Array.prototype.forEach.call(document.querySelectorAll('.fwhen'), function (d) {
            var ctl = document.querySelector('[data-f="' + d.getAttribute('data-wk') + '"]'); if (!ctl) return;
            var ok = []; try { ok = JSON.parse(d.getAttribute('data-wv')); } catch (e) { /* show */ }
            d.style.display = ok.indexOf(ctl.value) >= 0 ? '' : 'none';
        });
    }
    document.addEventListener('change', function (e) { if (e.target.closest && e.target.closest('[data-f]')) applyWhen(); });
    /** Tap the minutes you want as quick buttons (up to 6) – no typing. */
    var MINS = [1, 2, 3, 4, 5, 8, 10, 12, 15, 20, 25, 30, 40, 45, 60, 90, 120];
    function minutesPick(k, v) {
        var on = String(v || '').split(',').map(function (x) { return +x.trim(); }).filter(Boolean);
        var all = MINS.concat(on.filter(function (n) { return MINS.indexOf(n) < 0; })).sort(function (a, b) { return a - b; });
        return '<div class="mins-pick" data-mins><input type="hidden" data-f="' + esc(k) + '" value="' + esc(on.join(',')) + '">' + all.map(function (n) {
            return '<button type="button" class="mp' + (on.indexOf(n) >= 0 ? ' on' : '') + '" data-m="' + n + '">' + (n >= 60 && n % 60 === 0 ? n / 60 + ' hr' : n + ' min') + '</button>';
        }).join('') + '</div>';
    }
    document.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('.mins-pick .mp'); if (!b) return;
        var box = b.closest('.mins-pick'), inp = box.querySelector('[data-f]');
        if (!b.classList.contains('on') && box.querySelectorAll('.mp.on').length >= 6) { FD.toast('Up to 6 – tap one to take it off first', true); return; }
        b.classList.toggle('on');
        inp.value = Array.prototype.map.call(box.querySelectorAll('.mp.on'), function (x) { return x.getAttribute('data-m'); }).join(',');
    });
    function readFields() {
        var out = {};
        Array.prototype.forEach.call(document.querySelectorAll('#sheet [data-f]'), function (i) { out[i.getAttribute('data-f')] = i.type === 'checkbox' ? i.checked : i.value.trim(); });
        return out;
    }

    /** A widget, clicked on the screen layout: how it appears (left) and its own settings (right), saved together.
     * A widget that only stands in for another at other times gets just its settings – its height and times are the other one's. */
    function widgetSheet(w) {
        if (!w) return;
        var T = typeOf(w.type), bk = backupFor(w) && !w.show ? backupFor(w) : '';
        var defs = T.settings, extra = '';
        if (w.type === 'bins') {   // where the bin days come from is set by "Set up bin days"; only the reminder is a setting
            defs = defs.filter(function (f) { return f.k === 'ReminderFrom'; });
            extra = '<p class="small"><b>Bin days come from:</b> ' + esc(summary(w)) + '</p><button class="btn ghost wide" id="wBins">Set up bin days</button>';
        }
        if (w.type === 'kidrem') extra += '<p class="ws-note">🎒 The reminders themselves, and the time it switches to tomorrow’s, are set ' + (DESK ? 'on the <a href="#" data-go="reminders">Reminders</a> page.' : 'on the <a href="#" data-go="reminders">Reminders</a> tab (Reminders).') + '</p>';
        if (w.type === 'homework') extra += '<p class="ws-note">📚 To set the homework time target and add homework tasks, use <a href="#" data-go="rewards">Rewards</a> → Homework.</p>';
        if (w.type === 'child') extra += '<p class="ws-note">⭐ To set up the reward system – Reward Tasks, Daily To-Dos, reminders and the reward rules – use the <a href="#" data-go="rewards">Rewards</a> tab at the top.</p>';
        var own = '<section class="ws-set"><h3 class="ws-h">' + esc(T.name) + ' settings</h3>' + extra +
            (defs.length ? fields(defs, w.settings) : '<p class="mute small">Nothing to set up – it works as it is.</p>') + '</section>';
        var place = bk ? '' : '<section class="ws-place"><h3 class="ws-h">On the screen</h3>' +
            '<label>Height</label><select id="wSize"' + (T.sizes.length < 2 ? ' disabled' : '') + '>' + T.sizes.map(function (z) { return '<option value="' + z + '"' + (z === w.size ? ' selected' : '') + '>' + (z === 'full' ? 'Full height' : 'Half height') + '</option>'; }).join('') + '</select>' +
            '<label class="tog"><input type="checkbox" id="wShow"' + (w.show ? ' checked' : '') + '><span>Show on the screen</span></label>' +
            whenHtml(w, T) +
            '<button class="btn bad wide" id="wDel">Remove this widget</button></section>';
        sheet('<h2>' + FDIco(T) + ' ' + esc(widgetName(w)) + '</h2><p class="mute small">' + esc(T.about) + '</p>' +
            (bk ? '<p class="ws-note">⏰ Shown in place of <b>' + esc(bk) + '</b> at other times, in the same space – its height and times are set on ' + esc(bk) + '.</p>' : '') +
            '<div class="ws-cols' + (bk ? ' one' : '') + '">' + place + own + '</div>' +
            '<div class="sheet-actions"><button class="btn ghost" id="wCancel">Cancel</button><button class="btn good" id="wSave">Save the settings</button></div>');
        $('sheet').classList.add('wide');
        applyWhen();
        if ($('wBins')) $('wBins').onclick = function () { binWizard(w); };
        // At other times: only kinds of widget that can be this height.
        var fitElse = function () {
            var z = $('wSize').value;
            Array.prototype.forEach.call($('whElse').options, function (o) {
                var ok = !o.value || (o.getAttribute('data-sizes') || '').split(' ').indexOf(z) >= 0;
                o.hidden = !ok; o.disabled = !ok;
                if (!ok && o.selected) $('whElse').value = '';
            });
        };
        if ($('wSize')) { $('wSize').onchange = fitElse; fitElse(); }
        if ($('whMode')) $('whMode').onchange = function () { $('whMore').hidden = this.value === 'always'; };
        $('wCancel').onclick = closeSheet;
        $('wSave').onclick = function () {
            var vals = readFields(), body = { id: w.id, settings: vals };
            if (!bk) {
                body.size = $('wSize').value; body.show = $('wShow').checked;
                body.when = { ShowDays: $('whDays').value, ShowFrom: $('whFrom').value.slice(0, 5) || '00:00', ShowUntil: $('whUntil').value.slice(0, 5) || '24:00', OtherTimes: $('whElse').value };
                if ($('whMode') && $('whMode').value === 'always') body.when = { ShowDays: 'Every day', ShowFrom: '00:00', ShowUntil: '24:00', OtherTimes: '' };
            }
            // Shown straight away; the Google script catches up in the background (an error puts it back).
            savingNow(w, function () {
                Object.keys(vals).forEach(function (k) { w.settings[k] = vals[k]; });
                if (bk) return;
                w.size = body.size; w.show = body.show; w.when = body.when.ShowDays === 'Every day' && body.when.ShowFrom === '00:00' && body.when.ShowUntil === '24:00' ? null : body.when;
            });
            var tried = JSON.parse(JSON.stringify(w)); Object.keys(vals).forEach(function (k) { tried.settings[k] = vals[k]; });
            if (!bk) { tried.size = body.size; tried.show = body.show; tried.when = body.when; }
            act({ action: 'saveWidget', widget: body }, 'Saved – the screen updates within a minute')
                .then(function () { closeSheet(); delete GL[w.id]; if (route().w === w.id) fetchWidget(w.id); }, function (e) {
                    // Not saved: back to the form with what you typed, and the box that needs fixing picked out
                    if (!$('sheetBg').classList.contains('on')) widgetSheet(tried);
                    setTimeout(function () { FD.flagField(e && e.message); }, 100);
                });
        };
        if ($('wDel')) $('wDel').onclick = function () {
            var others = (DATA.widgets || []).some(function (x) { return x.id !== w.id && x.type === w.type; });
            if (!confirm('Remove the ' + T.name + ' widget from the screen?' + (others ? '' : ' Its settings are kept, in case you add it again.'))) return;
            // Gone from the layout straight away; if the Google script says no (e.g. it's another widget's backup), it comes back with the reason.
            DATA.widgets = DATA.widgets.filter(function (x) { return x.id !== w.id; }); closeSheet(); setData(DATA);
            act({ action: 'deleteWidget', id: w.id }, 'Removed').then(function () { if (route().w) go('layout'); }, function () {});
        };
    }
    /** The widgets this one stands in for at other times ("When to show"), by name – or ''. */
    /** For a widget's page: when a timed widget shows, and what shows in its space the rest of the time. */
    function timedSay(w) {
        var bk = backupFor(w), nm = function (t) { return typeOf(t).name.replace(/ \(.*\)$/, ''); };
        var span = function (t) { return (t.ShowDays || 'Every day') + ', ' + (t.ShowFrom || '00:00') + '–' + (t.ShowUntil || '24:00'); };
        if (bk) {
            var main = (DATA.widgets || []).filter(function (x) { return x.when && x.when.OtherTimes === w.type; })[0];
            return ' · Timed (Secondary): shown in place of ' + esc(bk) + ' when it isn’t showing' + (main ? ' – outside ' + esc(span(main.when)) : '');
        }
        if (w.when) return ' · Timed (Primary): shown ' + esc(span(w.when)) + '; at other times ' + (w.when.OtherTimes ? esc(nm(w.when.OtherTimes)) + ' shows in its place' : 'the space is empty');
        return w.show ? ' · Always shows' : ' · Hidden';
    }
    function backupFor(w) {
        var src = (DATA.widgets || []).filter(function (x) { return x.type === w.type && !x.pending; })[0];
        if (!src || src.id !== w.id) return '';
        return (DATA.widgets || []).filter(function (x) { return x.when && x.when.OtherTimes === w.type; }).map(function (x) { return typeOf(x.type).name; }).join(' and ');
    }
    /** Show a change on the phone at once and close the form, while it's saved in the background. */
    function savingNow(w, apply) {
        if (CHECKED_W[w.type]) return;      // checked by the Google script first (addresses, codes…): the box stays open until it's saved
        apply(); closeSheet(); setData(DATA);
        FD.toast('Saving…');
    }
    var CHECKED_W = { traffic: 1, bins: 1, clock: 1, timer: 1, trains: 1 };
    /** A time picked from a list (every half hour) – phone keyboards often have no colon. */
    function timeSel(id, v, end) {
        var opts = [];
        for (var m = end ? 30 : 0; m <= (end ? 1440 : 1410); m += 30) opts.push(('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + m % 60).slice(-2));
        if (v && opts.indexOf(v) < 0) { opts.push(v); opts.sort(); }
        return '<select id="' + id + '">' + opts.map(function (t) { return '<option value="' + t + '"' + (t === v ? ' selected' : '') + '>' + t + (t === '24:00' ? ' (midnight)' : t === '00:00' ? ' (midnight)' : t === '12:00' ? ' (midday)' : '') + '</option>'; }).join('') + '</select>';
    }
    /** "When to show": only some days and times, with another kind of widget in its space at other times. */
    function whenHtml(w, T) {
        var W = w.when || { ShowDays: 'Every day', ShowFrom: '00:00', ShowUntil: '24:00', OtherTimes: '' };
        var days = ['Every day', 'Monday to Friday', 'Monday to Thursday', 'Weekends'];
        return '<div class="when"><label>When to show</label><select id="whMode"><option value="always"' + (w.when ? '' : ' selected') + '>Always</option><option value="some"' + (w.when ? ' selected' : '') + '>Only on some days or at some times…</option></select>' +
            '<div id="whMore"' + (w.when ? '' : ' hidden') + '><p class="mute small">For example, trains on weekday mornings only, with the holiday countdown in the same space the rest of the time.</p>' +
            '<label>Show on</label><select id="whDays">' + days.map(function (d) { return '<option' + (d === W.ShowDays ? ' selected' : '') + '>' + d + '</option>'; }).join('') + '</select>' +
            '<div class="two"><div><label>From</label>' + timeSel('whFrom', W.ShowFrom, false) + '</div>' +
            '<div><label>Until</label>' + timeSel('whUntil', W.ShowUntil, true) + '</div></div>' +
            '<label>At other times show</label><select id="whElse"><option value="">Nothing – leave the space empty</option>' +
            DATA.types.filter(function (x) { return x.type !== w.type; }).map(function (x) { return '<option value="' + esc(x.type) + '" data-sizes="' + esc(x.sizes.join(' ')) + '"' + (x.type === W.OtherTimes ? ' selected' : '') + '>' + esc(x.icon + ' ' + x.name) + '</option>'; }).join('') + '</select>' +
            '<p class="mute small">Only widgets that can be the same height are offered. Midnight to midday is 00:00 until 12:00.</p></div></div>';
    }
    /** A widget's own settings (from its page in Family / Lists / Other). Where it goes is on the Screen tab. */
    function settingsSheet(w) {
        var T = typeOf(w.type), defs = T.settings, extra = '';
        if (w.type === 'bins') {   // where the bin days come from is set by "Set up bin days"; only the reminder is a setting
            defs = defs.filter(function (f) { return f.k === 'ReminderFrom'; });
            extra = '<p class="small"><b>Bin days come from:</b> ' + esc(summary(w)) + '</p><button class="btn ghost wide" id="wBins">Set up bin days</button>';
        }
        sheet('<h2>' + FDIco(T) + ' ' + esc(widgetName(w)) + ' settings</h2><p class="mute small">' + esc(T.about) + '</p>' + extra + fields(defs, w.settings) +
            '<div class="sheet-actions"><button class="btn ghost" id="wCancel">Cancel</button><button class="btn good" id="wSave">Save the settings</button></div>');
        applyWhen();
        if ($('wBins')) $('wBins').onclick = function () { binWizard(w); };
        $('wCancel').onclick = closeSheet;
        $('wSave').onclick = function () {
            var vals = readFields();
            var tried = JSON.parse(JSON.stringify(w)); Object.keys(vals).forEach(function (k) { tried.settings[k] = vals[k]; });
            savingNow(w, function () { Object.keys(vals).forEach(function (k) { w.settings[k] = vals[k]; }); });
            act({ action: 'saveWidget', widget: { id: w.id, settings: vals } }, 'Saved – the screen updates within a minute')
                .then(function () { closeSheet(); delete GL[w.id]; if (route().w === w.id) fetchWidget(w.id); }, function (e) {
                    // Not saved: back to the form with what you typed, and the box that needs fixing picked out
                    if (!$('sheetBg').classList.contains('on')) settingsSheet(tried);
                    setTimeout(function () { FD.flagField(e && e.message); }, 100);
                });
        };
    }
    function addWidgetSheet(pid) {
        var page = pageOf(pid);
        sheet('<h2>Add a widget to ' + esc(page.title) + '</h2><div class="types">' + DATA.types.map(function (T) {
            return '<button class="type" data-type="' + esc(T.type) + '"><span class="wico">' + FDIco(T) + '</span><span class="wtx"><b>' + esc(T.name) + '</b><small>' + esc(T.about) + '</small></span>' +
                '<span class="badge">' + T.sizes.join(' / ') + '</span></button>';
        }).join('') + '</div><button class="btn ghost wide" id="aCancel">Cancel</button>');
        $('aCancel').onclick = closeSheet;
        $('sheet').querySelector('.types').onclick = function (e) {
            var b = e.target.closest('[data-type]'); if (!b) return;
            var ty = b.getAttribute('data-type'), T = typeOf(ty);
            // On the phone straight away (greyed until the Google script has added it).
            var defs = {}; (T.settings || []).forEach(function (f) { defs[f.k] = f.def; });
            DATA.widgets.push({ id: 'new-' + Date.now(), page: pid, type: ty, size: T.sizes[0], show: true, order: 999, settings: defs, when: null, pending: true });
            closeSheet(); setData(DATA); FD.toast('Adding…');
            act({ action: 'addWidget', page: pid, type: ty }, 'Added – its settings are on its page in Family, Lists or Other').catch(function () { /* load() puts it back */ });
        };
    }
    function pageSheet(p) {
        if (!p) return;
        var PT = pageTypeOf(p.type), icons = ['⌂', '◈', '✦', '☀', '♫', '✈', '☕', '⚑', '●', '▲', '★', '▦'];
        sheet('<h2>' + esc(p.title) + ' page</h2><p class="mute small">' + esc(PT.name) + '</p>' +
            '<label>Name in the side bar <span class="cnt">max ' + (L().pageTitle || 10) + '</span></label><input id="pTitle" maxlength="' + (L().pageTitle || 10) + '" value="' + esc(p.title) + '" autocomplete="off">' +
            '<label>Icon</label><div class="chips icons" id="pIcons">' + icons.map(function (i) { return '<button class="chip' + (i === p.icon ? ' on' : '') + '" data-i="' + i + '">' + i + '</button>'; }).join('') + '</div>' +
            '<label class="tog"><input type="checkbox" id="pShow"' + (p.show ? ' checked' : '') + '><span>Show this page</span></label>' +
            (PT.settings.length && !(DESK && p.type === 'calendar') ? '<h3 class="sh">Settings</h3>' + fields(PT.settings, p.settings || {}) : '') +
            (DESK && p.type === 'calendar' ? '<p class="mute small">This calendar page’s settings (which calendars, what it opens on…) are under its picture on the Screens page.</p>' : '') +
            '<div class="sheet-actions"><button class="btn ghost" id="pCancel">Cancel</button><button class="btn good" id="pSave">Save the screen</button></div>' +
            (p.type === 'widgets' || (p.type === 'calendar' && (DATA.pages || []).filter(function (x) { return x.type === 'calendar'; }).length > 1) ? '<div class="sheet-actions"><button class="btn bad" id="pDel">Delete this page</button></div>' : ''));
        var icon = p.icon;
        $('pIcons').onclick = function (e) { var b = e.target.closest('[data-i]'); if (!b) return; icon = b.getAttribute('data-i');
            Array.prototype.forEach.call($('pIcons').children, function (c) { c.classList.toggle('on', c === b); }); };
        $('pCancel').onclick = closeSheet;
        $('pSave').onclick = function () {
            var pg = { id: p.id, title: $('pTitle').value.trim(), icon: icon, show: $('pShow').checked };
            if (!(DESK && p.type === 'calendar')) pg.settings = readFields();
            act({ action: 'savePage', page: pg }, 'Saved').then(closeSheet, function () {});
        };
        if ($('pDel')) $('pDel').onclick = function () { if (confirm('Delete the ' + p.title + ' page?')) act({ action: 'deletePage', id: p.id }, 'Deleted').then(closeSheet, function () {}); };
    }
    function newPageSheet() {
        sheet('<h2>New widget page</h2><label>Name <span class="cnt">max ' + (L().pageTitle || 10) + '</span></label><input id="npTitle" maxlength="' + (L().pageTitle || 10) + '" placeholder="e.g. Kitchen" autocomplete="off">' +
            '<div class="sheet-actions"><button class="btn ghost" id="npCancel">Cancel</button><button class="btn good" id="npSave">+ Add the screen</button></div>');
        $('npCancel').onclick = closeSheet;
        $('npSave').onclick = function () { act({ action: 'addPage', title: $('npTitle').value.trim() }, 'Page added').then(closeSheet, function () {}); };
    }

    /* ================================================================ settings */

    function renderSettings() {
        title('Settings');
        $('body').innerHTML = '<div class="menu">' + menuKeys().map(function (k) {
            var x = SECTIONS[k];
            return '<button class="mrow" data-go="s/' + k + '"><span class="m-ico">' + x[0] + '</span><span class="m-tx"><b>' + esc(x[1]) + '</b><small>' + esc(sectionLine(k)) + '</small></span><i>›</i></button>';
        }).join('') + '<a class="mrow" href="' + esc(helpUrl()) + '" target="_blank" rel="noopener"><span class="m-ico">❓</span><span class="m-tx"><b>Help</b><small>Plain-English answers, step by step</small></span><i>›</i></a></div>' +
            (DESK ? '' : deskCard()) + '<p class="mute small center">' + (DESK ? 'houserunner.app' : 'HouseRunner – a family dashboard<br>Family Admin') + ' · Google script ' + esc(DATA.scriptVersion || '?') + '</p>';
    }
    /** Disconnect this phone or computer from the family's dashboard: it goes back to "connect to a dashboard". */
    function disconnectHere(e) {
        if (e && e.preventDefault) e.preventDefault();
        if (!confirm('Disconnect this ' + (DESK ? 'computer' : 'phone') + ' from the dashboard? It goes back to the start, where you connect it – to this family or another one – with a code or link from a family phone.')) return;
        // Forget the family everywhere on this device – including the setup wizard's copy, or it would connect again by itself.
        var keepKey = ''; try { var dr = JSON.parse(localStorage.getItem('fdsetup.v1') || '{}') || {}; if (!dr.connected) keepKey = dr.licKey || ''; } catch (x) { /* fine */ }   // an unfinished setup's key from the order email
        FD.clearConfig(); ['fdapp.cfg.v1', 'fdsetup.v1', 'familyDashboard.cfg.v1', 'fdadmin.data', 'fdadmin.glance'].forEach(function (k) { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (x) { /* ignore */ } });
        if (keepKey) try { localStorage.setItem('fdsetup.v1', JSON.stringify({ licKey: keepKey })); } catch (x) { /* fine */ }   // the licence key from the order email stays
        location.hash = ''; location.reload();
    }
    document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('#hmOut, [data-out]')) disconnectHere(e); });
    /** "Set up a new family": this computer lets go of the family it's connected to (their dashboard isn't touched), then the wizard starts from the beginning, here. */
    document.addEventListener('click', function (e) {
        var a = e.target.closest && e.target.closest('[data-newfam]'); if (!a) return;
        e.preventDefault();
        var fam = String((DATA && DATA.familyName) || '').trim();
        if (!confirm('Set up a new family?\n\nThis computer disconnects from ' + (fam ? 'the ' + fam + ' family’s' : 'the') + ' dashboard first. Their dashboard, Sheet, screens and phones aren’t changed – you can connect this computer to it again later with a code from Family Admin.\n\nThen the setup wizard starts from the beginning.')) return;
        FD.clearConfig(); ['fdapp.cfg.v1', 'fdsetup.v1', 'familyDashboard.cfg.v1', 'fdadmin.data', 'fdadmin.glance'].forEach(function (k) { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (x) { /* ignore */ } });
        location.href = guideUrl();
    });
    /** The phone's More: help and support, then the few settings that are on the phone, then the Configurator. */
    function renderMore() {
        title('More');
        var row = function (go, ico, name, what) { return '<button class="mrow" data-go="' + go + '"><span class="m-ico">' + ico + '</span><span class="m-tx"><b>' + esc(name) + '</b><small>' + esc(what) + '</small></span><i>›</i></button>'; };
        $('body').innerHTML = '<h3 class="sec">Help and support</h3><div class="menu">' +
            row('help', '❓', 'Help', 'Answers to common questions, by topic') +
            row('feedback', '💬', 'Feedback and support', 'Ask for help, suggest something, tell us what you think – and see replies') +
            row('s/support', '🩺', 'About & diagnostics', SECTIONS.support[2]) + '</div>' +
            '<h3 class="sec">Settings</h3><div class="menu">' + ['screen', 'licence', 'devices', 'updates'].map(function (k) { return row('s/' + k, SECTIONS[k][0], SECTIONS[k][1], sectionLine(k)); }).join('') + '</div>' +
            '<h3 class="sec">This phone</h3><div class="menu"><button class="mrow" data-out><span class="m-ico">⏏</span><span class="m-tx"><b>Disconnect this phone</b><small>Connected to ' + familyDash().replace(/<[^>]+>/g, '') + '</small></span><i>›</i></button></div>' +
            '<h3 class="sec">Advanced</h3>' + deskCard() + '<p class="mute small center">HouseRunner – a family dashboard<br>Family Admin · ' + esc(FD.VERSION) + ' · Google script ' + esc(DATA.scriptVersion || '?') + '</p>';
    }
    function renderSection(k) {
        title(SECTIONS[k][1]);
        ({ family: secFamily, places: secPlaces, keys: secKeys, system: secSystem, screen: secScreen, licence: secLicence, updates: secUpdates, mydata: secMyData, devices: secDevices, support: secSupport })[k]();
    }
    /** Installation settings of one group, with a Save button. */
    function installFields(group, keys) {
        var list = (DATA.install || []).filter(function (f) { return keys ? keys.indexOf(f.k) >= 0 : f.group === group; });
        return list.map(function (f) {
            var need = keyNeeded(f.k);
            // Country and time zone: chosen from lists (the computer's own time zone is suggested)
            if (f.k === 'Country' && window.FD_countrySelect) return '<label>Country</label>' + FD_countrySelect('setCountry', f.value || 'GB').replace('<select ', '<select data-set="Country" ') +
                '<div class="mute small hint">' + esc(f.help || '') + '</div>';
            if (f.k === 'TimeZone' && window.FD_tzSelect) return '<label>Time zone</label>' + FD_tzSelect('setTz', f.value || 'Europe/London').replace('<select ', '<select data-set="TimeZone" ') +
                '<div class="mute small hint">Your computer’s time zone is ' + esc((Intl.DateTimeFormat().resolvedOptions() || {}).timeZone || '?') + '.</div>';
            if (f.k === 'WeekStart' && window.FD_weekSelect) return '<label>Weeks start on</label>' + FD_weekSelect('setWeek', f.value, ' data-set="WeekStart"') +
                '<div class="mute small hint">The first day of each week on the calendars.</div>';
            if (f.k === 'DateOrder' && window.FD_orderSelect) return '<label>How dates are written</label>' + FD_orderSelect('setOrder', f.value, ' data-set="DateOrder"') +
                '<div class="mute small hint">On the dashboard and in the phone apps.</div>';
            return '<label>' + esc(f.label) + (need && !f.value ? ' <span class="need">needed</span>' : '') + '</label><input data-set="' + esc(f.k) + '" value="' + esc(f.value) + '" autocomplete="off" autocapitalize="off" spellcheck="false">' +
                '<div class="mute small hint">' + (f.uses ? '<b>Used by:</b> ' + esc(f.uses) + '. ' : '') + esc(f.help || '') + '</div>';
        }).join('');
    }
    function saveInstallBtn(id, text) { return '<button class="btn good wide" id="' + id + '">' + (text || 'Save') + '</button>'; }
    function wireSaveInstall(id, scope) {
        $(id).onclick = function () {
            var values = {}; (scope || document).querySelectorAll('[data-set]').forEach(function (i) { values[i.getAttribute('data-set')] = i.value.trim(); });
            act({ action: 'saveInstall', values: values }, 'Saved – the screen picks it up within a minute');
        };
    }
    var KEY_WIDGETS = { TomTomKey: ['traffic'], RailDataKey: ['trains'], NasaKey: [], TransportApiId: ['bus'], TransportApiKey: ['bus'], SpotifyClientId: ['spotify'], SpotifyClientSecret: ['spotify'] };
    function keyNeeded(k) { return (KEY_WIDGETS[k] || []).some(function (t) { return (DATA.widgets || []).some(function (w) { return w.type === t && w.show; }); }); }
    function missingKeys() {
        return (DATA.install || []).filter(function (f) { return f.group === 'keys' && !f.value && keyNeeded(f.k); }).map(function (f) { return f.label.replace(/ (API )?(key|app ID|app key|Client ID|Client secret)$/i, ''); })
            .filter(function (x, i, a) { return a.indexOf(x) === i; });
    }
    // Each service, the keys it gives you, what it's for, and how to get them (the same steps as the setup wizard).
    var KEY_HELP = [
        { keys: ['TomTomKey'], name: 'TomTom', ico: '🚗', need: 'Traffic times and all the maps (traffic and flights)', free: 'Free: 2,500 requests a day – plenty.',
          steps: ['Go to <a href="https://developer.tomtom.com/" target="_blank" rel="noopener">developer.tomtom.com</a> and click <b>Register</b> (free).',
                  'Confirm your email, then sign in and open your <b>Dashboard</b>.',
                  'Under <b>Keys</b> you’ll see “My first API key” – click it, copy the key and paste it above.'] },
        { keys: ['RailDataKey'], name: 'National Rail (UK only)', ico: '🚆', need: 'The live train departure board', free: 'Free.',
          steps: ['Go to <a href="https://realtime.nationalrail.co.uk/OpenLDBWSRegistration" target="_blank" rel="noopener">realtime.nationalrail.co.uk/OpenLDBWSRegistration</a> and fill in the form (free).',
                  'National Rail emails you a <b>token</b> that looks like <code>xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx</code> – paste it above.',
                  'Or a <b>Live Departure Board</b> key from <a href="https://raildata.org.uk/" target="_blank" rel="noopener">raildata.org.uk</a> works too.'] },
        { keys: ['TransportApiId', 'TransportApiKey'], name: 'TransportAPI (UK only)', ico: '🚌', need: 'Live bus times', free: 'Free: 30 updates a day (the screen spreads them over the school run).',
          steps: ['Go to <a href="https://developer.transportapi.com/signup" target="_blank" rel="noopener">developer.transportapi.com/signup</a> and sign up for the free plan.',
                  'Sign in and open <b>Applications</b> (or the Dashboard).',
                  'Copy the <b>Application ID</b> and the <b>Key</b> into the two boxes above.'] },
        { keys: ['NasaKey'], name: 'NASA', ico: '🔭', need: 'The NASA Daily Picture', free: 'Free. It works for a while without one, but that runs out.',
          steps: ['Go to <a href="https://api.nasa.gov/" target="_blank" rel="noopener">api.nasa.gov</a> and fill in the short form under <b>Generate API Key</b>.',
                  'The key appears straight away (and is emailed to you) – copy it above.'] },
        { keys: ['SpotifyClientId', 'SpotifyClientSecret'], name: 'Spotify', ico: '🎵', need: 'What’s playing, with play, pause and skip (needs Spotify Premium)', free: 'Free; needs a Premium account.',
          steps: ['Go to <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">developer.spotify.com/dashboard</a>, log in and click <b>Create app</b>.',
                  'Any name and description. For <b>Redirect URI</b> paste your web app address: <button type="button" class="btn ghost sm" data-copyurl>Copy it</button>. Tick <b>Web API</b>, agree and save.',
                  'Open the app’s <b>Settings</b>: copy the <b>Client ID</b>, then <b>View client secret</b> and copy that too – into the two boxes above.',
                  'Save here, then in Widgets → Other → Spotify: <b>Connect Spotify</b> (one-off).'] },
    ];
    function secKeys() {
        title('External data (API) keys');
        var inst = function (k) { return (DATA.install || []).filter(function (f) { return f.k === k; })[0]; };
        var listed = {};
        var cards = KEY_HELP.map(function (h) {
            var fs = h.keys.map(inst).filter(Boolean); if (!fs.length) return '';
            fs.forEach(function (f) { listed[f.k] = 1; });
            var have = fs.every(function (f) { return f.value; }), need = fs.some(function (f) { return keyNeeded(f.k); });
            var pill = have ? '<span class="kc-pill ok">✔ Added</span>' : need ? '<span class="kc-pill warn">Needed – a widget on your screen uses it</span>' : '<span class="kc-pill">Not added – optional</span>';
            return '<section class="kc' + (have ? ' have' : need ? ' needs' : '') + '"><header><span class="kc-ico">' + h.ico + '</span><div><h3>' + esc(h.name) + '</h3><small>For: ' + esc(h.need) + '</small></div>' + pill + '</header>' +
                fs.map(function (f) { return '<label>' + esc(f.label) + '</label><input data-set="' + esc(f.k) + '" value="' + esc(f.value) + '" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste the ' + esc(f.label.toLowerCase()) + ' here">'; }).join('') +
                '<details class="kc-how"' + (have ? '' : ' open') + '><summary>' + (have ? 'How to get a new one' : 'How to get one – about 5 minutes') + '</summary><ol>' + h.steps.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol><p class="mute small">' + esc(h.free) + '</p></details></section>';
        }).join('');
        // Any key not described above (a newer one): as a plain box.
        var rest = (DATA.install || []).filter(function (f) { return f.group === 'keys' && !listed[f.k]; });
        $('body').innerHTML = '<p class="mute small help">Each service below gives the dashboard live information – it’s free, and you sign up once. The ones marked <span class="need">needed</span> are for widgets on your screen; the others only matter if you add those widgets.</p>' +
            '<div class="kcs">' + cards + (rest.length ? '<section class="kc"><header><span class="kc-ico">🔑</span><div><h3>Other keys</h3></div></header>' + installFields(null, rest.map(function (f) { return f.k; })) + '</section>' : '') + '</div>' +
            saveInstallBtn('kSave', 'Save the keys');
        wireSaveInstall('kSave');
        Array.prototype.forEach.call(document.querySelectorAll('[data-copyurl]'), function (b) {
            b.onclick = function () { var u = FD.config().url; (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(function () { FD.toast('Copied'); }, function () { prompt('Copy this address:', u); }); };
        });
    }
    /** Widgets whose settings hold an address or a place (weather location, traffic routes, bins, whereabouts…). */
    var PLACE_KEYS = ['Location', 'From', 'Destinations', 'Postcode', 'House', 'Places', 'Centre', 'Stop', 'StopCode', 'Station'];
    function placeWidgets() {
        return (DATA.widgets || []).filter(function (w) { return typeOf(w.type).settings.some(function (f) { return PLACE_KEYS.indexOf(f.k) >= 0 && (w.type !== 'trains'); }); });
    }
    function secPlaces() {
        var pw = placeWidgets();
        $('body').innerHTML = card('Where you live and location settings', installFields('home', ['HomeAddress']) + '<hr class="sep">' + installFields('home', ['Country', 'TimeZone', 'Currency', 'WeekStart', 'DateOrder']) + saveInstallBtn('hSave', 'Save where you live and location settings'), 'sx-home') +
            (pw.length ? card('Places your widgets use', '<p class="mute small">Each of these has its own addresses or places. Left blank, they use the home address.</p>' + pw.map(function (w) {
                var pg = pageOf(w.page), vals = typeOf(w.type).settings.filter(function (f) { return PLACE_KEYS.indexOf(f.k) >= 0; }).map(function (f) { return lines(w.settings[f.k]).join(', '); }).filter(Boolean).join(' · ');
                return '<button class="mrow" data-go="w/' + esc(w.id) + '"><span class="m-ico">' + FDIco(typeOf(w.type)) + '</span><span class="m-tx"><b>' + esc(widgetName(w)) + (pg ? ' <span class="mute small">(' + esc(pg.title) + ')</span>' : '') + '</b><small>' +
                    esc(vals || 'Uses the home address') + (w.show ? '' : ' · hidden') + '</small></span><i>›</i></button>';
            }).join('')) : '');
        wireSaveInstall('hSave', document.querySelector('.sx-home'));
        // Choosing a country fills in its currency, time zone, week start and date order
        if ($('setCountry')) $('setCountry').onchange = function () {
            var c = (window.FD_COUNTRIES || []).filter(function (x) { return x[0] === this.value; }, this)[0]; if (!c) return;
            var cur = document.querySelector('[data-set=Currency]'); if (cur) cur.value = c[2].trim();
            if ($('setTz')) $('setTz').value = c[3];
            var lc = window.FD_localeFor ? FD_localeFor(c[0]) : null;
            if (lc && $('setWeek')) $('setWeek').value = lc.WeekStart;
            if (lc && $('setOrder')) $('setOrder').value = lc.DateOrder;
        };
    }
    function secSystem() {
        $('body').innerHTML = card('Display Sleep', installFields('screen') + saveInstallBtn('scSave', 'Save') +
                '<p class="mute small">On the Windows PC the start file offers to keep the screen switched on, so the dashboard’s own sleep screen is in charge and a touch always wakes it.</p>') +
            ['licence', 'updates'].map(function (k) { return '<a class="link-card" data-go="s/' + k + '" href="#"><b>' + SECTIONS[k][0] + ' ' + esc(SECTIONS[k][1]) + ' ›</b><span class="mute small">' + esc(sectionLine(k)) + '</span></a>'; }).join('') +
            '<a class="link-card" data-go="layout" href="#"><b>▦ Screens ›</b><span class="mute small">Pages, widgets and what goes where.</span></a>';
        wireSaveInstall('scSave');
    }
    function secScreen() {
        title('Display Sleep');
        var val = function (k) { var f = (DATA.install || []).filter(function (x) { return x.k === k; })[0]; return f ? String(f.value == null ? '' : f.value) : ''; };
        var mins = val('SleepMinutes') || '30', style = /black/i.test(val('SleepStyle')) ? 'Black' : 'Clock', night = val('NightHours');
        var nm = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/.exec(night.trim()), pad = function (t) { return t.length === 4 ? '0' + t : t; };
        var from = nm ? pad(nm[1]) : '23:30', to = nm ? pad(nm[2]) : '06:30';
        var dm = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/.exec(val('DimHours').trim());
        var dFrom = dm ? pad(dm[1]) : '09:00', dTo = dm ? pad(dm[2]) : '17:00';
        var opt = function (v, t, d) { return '<button type="button" class="ss-opt' + (style === v ? ' on' : '') + '" data-ss="' + v + '"><b>' + t + '</b><small>' + d + '</small></button>'; };
        $('body').innerHTML =
            explain('How display sleep works', '<p>The day has three kinds of time:</p><ul><li><b>Day</b> – the screen stays on.</li>' +
                '<li><b>Day (dims)</b> – when nobody has touched it for a while it goes dark; a touch wakes it.</li>' +
                '<li><b>Night</b> – the screen sleeps; a touch wakes it for 2 minutes.</li></ul>' +
                '<p>On a <b>Raspberry Pi</b> set up with houserunner.app/pi, the backlight goes right down when it’s dark, and at night the screen can switch off completely – woken by a push button or motion sensor. ' +
                'Each screen’s own brightness, button and sensor are set on that screen: tap the version number at the bottom of its side bar → <b>This screen</b>.</p>') +
            card('Go dark after', '<p class="mute small">With nobody touching the screen, it goes dark after this many minutes. 0 = never.</p>' +
                '<div class="ss-row"><input type="number" min="0" max="600" id="ssMin" value="' + esc(mins) + '"><span>minutes</span></div>') +
            card('What the sleeping screen shows', '<div class="ss-opts">' + opt('Clock', '🕒 A small clock', 'Black, with a small, dim clock') + opt('Black', '⬛ Nothing', 'Completely black') + '</div>') +
            card('When it goes dark in the day', '<p class="mute small">All day, or only between two times – outside them the screen stays on (Day).</p>' +
                '<label class="tog"><input type="checkbox" id="ssDim"' + (dm ? ' checked' : '') + '><span>Only between these times</span></label>' +
                '<div class="ss-row" id="ssDimTimes"' + (dm ? '' : ' style="opacity:.45;pointer-events:none"') + '><span>from</span><input type="time" id="ssDFrom" value="' + esc(dFrom) + '"><span>to</span><input type="time" id="ssDTo" value="' + esc(dTo) + '"></div>') +
            card('Night hours', '<p class="mute small">Between these times the screen sleeps – if someone touches it, it goes back to sleep after 2 minutes.</p>' +
                '<label class="tog"><input type="checkbox" id="ssNight"' + (nm ? ' checked' : '') + '><span>Sleep at night</span></label>' +
                '<div class="ss-row" id="ssTimes"' + (nm ? '' : ' style="opacity:.45;pointer-events:none"') + '><span>from</span><input type="time" id="ssFrom" value="' + esc(from) + '"><span>to</span><input type="time" id="ssTo" value="' + esc(to) + '"></div>') +
            card('On the Windows PC', '<p class="mute small">Set Windows <b>Settings → System → Power → “Turn off my screen”</b> to <b>Never</b>, so the dashboard’s own sleep screen is in charge and a touch always wakes it. (The start file – the one you download from <b>houserunner.app/windows</b> – offers to do this for you.)</p>') +
            '<div class="sheet-actions"><button class="btn good" id="scSave">Save display sleep</button><button class="btn ghost" id="scUndo">Undo changes</button></div>' +
            '<input type="hidden" data-set="SleepMinutes" id="ssV1"><input type="hidden" data-set="SleepStyle" id="ssV2" value="' + style + '"><input type="hidden" data-set="NightHours" id="ssV3"><input type="hidden" data-set="DimHours" id="ssV4">';
        var sync = function () {
            $('ssV1').value = String(Math.max(0, parseInt($('ssMin').value, 10) || 0));
            $('ssV3').value = $('ssNight').checked && $('ssFrom').value && $('ssTo').value ? $('ssFrom').value + '-' + $('ssTo').value : '';
            $('ssV4').value = $('ssDim').checked && $('ssDFrom').value && $('ssDTo').value ? $('ssDFrom').value + '-' + $('ssDTo').value : '';
        };
        document.querySelectorAll('[data-ss]').forEach(function (b) { b.onclick = function () {
            document.querySelectorAll('[data-ss]').forEach(function (x) { x.classList.toggle('on', x === b); }); $('ssV2').value = b.getAttribute('data-ss'); }; });
        $('ssNight').onchange = function () { var t = $('ssTimes'); t.style.opacity = this.checked ? '' : '.45'; t.style.pointerEvents = this.checked ? '' : 'none'; };
        $('ssDim').onchange = function () { var t = $('ssDimTimes'); t.style.opacity = this.checked ? '' : '.45'; t.style.pointerEvents = this.checked ? '' : 'none'; };
        $('body').addEventListener('input', sync); $('body').addEventListener('change', sync); sync();
        $('scUndo').onclick = function () { render(); };
        wireSaveInstall('scSave');
    }
    function secMyData() {
        var fresh = guideUrl();
        $('body').innerHTML = explain('How your data is kept', '<p>Everything your family puts in the dashboard lives in <b>your own Google Sheet</b>, in your Google account. Nothing is stored anywhere else.</p>') +
            versionsCard() + accessCard() +
            card('Start again from scratch', '<p class="small">Set up a brand-new family from nothing, in a new Sheet. Your old Sheet stays in Google Drive as a backup. ' +
                'To keep your people, points and lists, move them instead (above).</p><p class="small"><b>Before you start, free your licence key</b> so the new Sheet can use it: go to <a href="#" data-go="s/licence">System → Licence</a> and press <b>Free up my licence key</b>. Then type the key into the new Sheet when the setup wizard asks for it – it’s in your order email, and shown on the Licence page.</p>' +
                '<a class="btn ghost wide" href="' + esc(fresh) + '" target="_blank" rel="noopener">Open the setup wizard for a new family</a>') +
            stepsCard();
        wireAfresh(); wireAccess();
    }

    /* ---- licence */
    function secLicence() {
        var Lc = DATA.licence || {};
        title('Licence');
        var day = function (t) { return t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; };
        var dl = function (rows) { return '<dl class="lic-dl">' + rows.filter(function (r) { return r[1]; }).map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>'; }).join('') + '</dl>'; };
        var n = Lc.screens || 1, used = Lc.screensUsed;
        var keyHtml = DATA.licenceKey ? '<span class="row-between"><b class="mono" style="user-select:all">' + esc(DATA.licenceKey) + '</b><button class="btn ghost sm" id="licCopy">Copy</button></span>' : Lc.key ? '…' + esc(Lc.key) : '';
        var details = !Lc.required ? '<p class="mute">Licence keys aren’t being checked yet. You can still add yours now.</p>' + dl([['Your key', keyHtml]])
            : '<p class="' + (Lc.ok ? (Lc.state === 'trial' ? '' : 'pos') : 'neg') + '"><b>' + (Lc.ok ? (Lc.state === 'trial' ? '⏳ ' : '✔ ') : '⚠ ') + esc(Lc.message) + '</b></p>' +
              dl(Lc.state === 'active' ? [
                  ['Licensed to', esc(Lc.name || '')],
                  ['Your key', keyHtml],
                  ['Displays', n + ' display' + (n > 1 ? 's' : '') + ' at once' + (used != null ? ' · ' + used + ' in use now' : '') + ' <a href="#" data-go="s/devices" class="small">see which ›</a><br><span class="mute small">The Corsair, a tablet or a computer showing the dashboard. Phones with the apps don’t count – connect as many as you like.</span>'],
                  ['Valid until', 'No end date – it’s a one-off purchase, and updates are included'],
                  ['Activated', day(Lc.activated)],
                  ['Last checked', Lc.lastOk ? day(Lc.lastOk) + ' <span class="mute small">(checked automatically once a day)</span>' : '']
                ] : Lc.state === 'trial' ? [['Displays', '1 display during the trial'], ['Trial ends', day(Date.now() + (Lc.daysLeft || 0) * 864e5)], ['Your key', keyHtml]] : [['Your key', keyHtml]]);
        $('body').innerHTML = '<p class="mute small help">A licence is your permission to use the HouseRunner software. You buy it once and get a <b>licence key</b> (FD- then four groups of five letters and numbers) in your order email. ' +
                'The key is linked to this dashboard – your family’s Google Sheet – and says how many displays can show it. Your family’s information never goes to the seller: only the key and a random installation number are checked. ' +
                'The <a href="' + appsRoot() + 'licence.html" target="_blank" rel="noopener">licence agreement</a> is one short page.</p>' +
            card('Your licence', details) +
            card(Lc.key || DATA.licenceKey ? 'Change the key' : 'Add your key', '<p class="mute small">It’s in your order email: FD- then four groups of five letters and numbers.</p>' +
                '<input id="licKey" class="mono" placeholder="FD-XXXXX-XXXXX-XXXXX-XXXXX" value="' + esc(DATA.licenceKey || '') + '" autocomplete="off" autocapitalize="characters" spellcheck="false">' +
                '<button class="btn good wide" id="licGo">Check and save</button>' + (Lc.key ? '<button class="btn ghost wide" id="licRe">Check my licence again now</button>' : '')) +
            (Lc.key ? card('Starting again from scratch?', '<p class="small">If you’re setting up a brand-new Sheet with the setup wizard (not moving, which takes your licence by itself), free your key here first. ' +
                'You can then enter it in the new Sheet. This Sheet will ask for a key again.</p><button class="btn ghost wide" id="licFree">Free up my licence key</button><div id="licFreeOut"></div>') : '') +
            '<p class="mute small help">A key works on one dashboard at a time. If you move to a new Google Sheet or account, ask the seller to release it first. Once a day your Google script checks the key with the seller; if that can’t happen for 21 days, the display asks for help.</p>';
        if ($('licCopy')) $('licCopy').onclick = function () { try { navigator.clipboard.writeText(DATA.licenceKey).then(function () { FD.toast('Copied'); }); } catch (e) { FD.toast('Couldn’t copy', true); } };
        $('licGo').onclick = function () {
            var k = $('licKey').value.trim(); if (!k) { FD.toast('Type in your key', true); return; }
            var b = this; b.disabled = true; b.textContent = 'Checking…';
            FD.post({ action: 'setLicence', key: k }).then(function (d) { FD.toast(d.message || 'Saved'); DATA.licence = d.licence; load(); }, function (e) {
                b.disabled = false; b.textContent = 'Check and save'; FD.toast(/Unknown action/.test(e.message) ? 'Update the Google script first (Settings → System → Updates)' : e.message, true);
            });
        };
        if ($('licFree')) $('licFree').onclick = function () {
            if (!confirm('Free your licence key from this Sheet? This dashboard will ask for a key again.')) return;
            FD.post({ action: 'releaseLicence' }).then(function (d) {
                $('licFreeOut').innerHTML = '<p class="pos small"><b>✔ Freed.</b> Your key – write it down for the new Sheet:</p><p class="mono" style="user-select:all">' + esc(d.key) + '</p>';
                DATA.licence = d.licence;
            }, function (e) { FD.toast(/Unknown action/.test(e.message) ? 'Update the Google script first' : e.message, true); });
        };
        if ($('licRe')) $('licRe').onclick = function () {
            FD.post({ action: 'licence', recheck: true }).then(function (d) { DATA.licence = d.licence; FD.toast(d.licence.message, !d.licence.ok); render(); }, function (e) { FD.toast(e.message, true); });
        };
    }

    /* ---- updates */
    function secUpdates() {
        var mine = DATA.scriptVersion || '?', newest = LATEST && LATEST.script, behind = newest && DATA.scriptVersion && newer(newest, DATA.scriptVersion);
        var last = {}; try { last = JSON.parse(DATA.lastUpdate || '{}'); } catch (e) { last = {}; }
        // Is everything up to date? The three parts: the application held within Google, the dashboard screen, and these apps.
        var appNew = LATEST && LATEST.app, ss = DATA.screenSeen || {}, when = function (iso) { return iso ? String(iso).slice(0, 16).replace('T', ' ') : ''; };
        var vrow = function (what, sub, ver, latest, note) {
            var ok = !latest || !ver || ver === '?' || !newer(latest, ver);
            return '<div class="up-row"><span class="up-ok ' + (ok ? 'pos' : 'neg') + '">' + (ok ? '✔' : '⬆') + '</span><span class="up-t"><b>' + what + '</b><small>' + sub + '</small></span>' +
                '<span class="up-v">' + esc(ver || '?') + (ok ? '' : '<small>' + esc(latest) + ' available</small>') + (note ? '<small>' + note + '</small>' : '') + '</span></div>';
        };
        $('body').innerHTML = card('Is everything up to date?',
                vrow('Application held within Google (Google script)', 'your family’s own copy, in your Google account', mine, newest, '') +
                vrow('The dashboard screen', 'updates itself when nobody is using it', ss.v || '?', appNew, ss.at ? 'last seen ' + esc(when(ss.at)) : '') +
                vrow('This website and the phone apps', 'update themselves when opened', FD.VERSION, appNew, '') +
                '<p class="mute small">Only the dashboard display tells the Sheet its version, so other tablets and phones aren’t listed – they update themselves the same way. You can see the display’s and this device’s versions on <a href="#" data-go="s/support">About &amp; diagnostics</a>.</p>') +
            card('Application held within Google (Google script)', '<p>' + (behind ? '<b>Version ' + esc(newest) + ' is available</b> – you have ' + esc(mine) + '.' : 'Up to date: version ' + esc(mine) + '.') + '</p>' +
            '<button class="btn wide' + (behind ? '' : ' ghost') + '" id="suNow">' + (behind ? 'Update the Google script now' : 'Check for an update now') + '</button>' +
            (DATA.loader ? '<p class="pos small" style="margin-top:12px"><b>✔ Updates itself.</b> Your script loads its program from GitHub, so new versions arrive within 5 minutes – nothing to switch on, and no saved versions used.</p>' +
                (DATA.loader.newerLoader ? '<p class="neg small"><b>A newer loader is available.</b> Paste <b>Scripts/MainSpreadsheet/Loader.gs</b> into the “Code” file of your Sheet’s Apps Script once more, save, and deploy a new version.</p>' : '')
            : '<div class="row-between" style="margin-top:14px"><span><b>Automatic updates</b><br><span class="mute small">Updates itself within minutes of a new version (and checks hourly)</span></span>' +
            '<button class="btn ' + (DATA.autoUpdate ? 'good' : 'ghost') + '" id="suAuto">' + (DATA.autoUpdate ? 'On' : 'Off') + '</button></div>' +
            '<p class="small"><b>Easier:</b> switch to the loader – one small file you paste in once, after which the script always runs the newest program from GitHub. <a href="' + esc(helpUrl()) + '#updates" target="_blank" rel="noopener">How</a></p>') +
            (function () { var lc = {}; try { lc = JSON.parse(DATA.lastCheck || '{}'); } catch (e) { lc = {}; }
                return lc.at ? '<p class="mute small">Last check of GitHub: ' + esc(String(lc.at).slice(0, 16).replace('T', ' ')) + ' (' + esc(lc.how || '') + ') – ' + esc(lc.result || '') + '</p>' : ''; })() +
            (last.at ? '<p class="mute small">Last automatic update: ' + esc(String(last.at).slice(0, 16).replace('T', ' ')) + ' – ' + esc(last.result || '') + (last.to ? ' (' + esc(last.to) + ')' : '') + (last.message ? '<br>' + esc(last.message) : '') + '</p>' : '') +
            (DATA.loader ? '' : '<details class="adv"><summary>What automatic updates need</summary><p class="small">Once per Google account, switch on <b>Google Apps Script API</b> at ' +
            '<a href="https://script.google.com/home/usersettings" target="_blank" rel="noopener">script.google.com/home/usersettings</a>. ' +
            'Your script then downloads new versions from ' + esc(DATA.appsAddress || '') + ' – only turn this on if you trust whoever publishes that site.</p></details>')) +
            savedCard() +
            (LATEST && LATEST.notes ? card('What’s new in the latest version (' + esc(LATEST.app || '') + ')', '<ul class="pvl">' + LATEST.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>' +
                '<p class="small">The changes are to the whole system – the dashboard, the phone apps and the Google script; each part updates as above.</p>' +
                '<a class="btn ghost wide" href="' + esc(appsRoot() + 'whatsnew.html') + '" target="_blank" rel="noopener">Show full version history ↗</a>') : '') +
            '<a class="link-card" data-go="s/support" href="#"><b>Go to About &amp; diagnostics ›</b><span class="mute small">Use this settings page to see all the different version numbers on different devices, and to generate diagnostic reports for use by support.</span></a>';
        $('suNow').onclick = function () {
            var b = $('suNow'); b.disabled = true; b.textContent = 'Updating… (up to a minute)';
            FD.post({ action: 'selfUpdate', why: 'app' }).then(function (r) {
                FD.toast(r.updated ? 'Updated to ' + r.to : r.upToDate ? 'Already up to date' : (r.message || 'Done'), !r.updated && !r.upToDate);
                load();
            }).catch(function (e) {
                FD.toast(e.message, true); b.disabled = false; b.textContent = 'Try again';
                if (/Apps Script API/.test(e.message)) sheet(apiHelp(e.message));
            });
        };
        if ($('suAuto')) $('suAuto').onclick = function () {
            act({ action: 'autoUpdate', on: !DATA.autoUpdate }).then(function (r) {
                FD.toast(r.autoUpdate ? 'Automatic updates on' : 'Automatic updates off');
                if (r.warning) sheet(apiHelp(r.warning));
                load();
            }, function () {});
        };
    }

    /** What to do when the Google script can't use the Apps Script API. Two different switches can be off. */
    function apiHelp(msg) {
        var cloud = /https:\/\/console\.cloud\.google\.com\/\S+?(?=[,)\s]|$)/.exec(msg || '');
        return '<h2>One-time switch needed</h2><p>' + esc(msg) + '</p>' + (cloud
            ? '<ol><li>On a computer, signed in as the Sheet’s owner, open:<br><a class="btn wide" href="' + esc(cloud[0]) + '" target="_blank" rel="noopener">Google Cloud: Apps Script API</a></li><li>Click <b>Enable</b>.</li><li>Wait 5 minutes, then press Update again.</li></ol>'
            : '<ol><li>Open <a href="https://script.google.com/home/usersettings" target="_blank" rel="noopener">script.google.com/home/usersettings</a>, signed in as the Sheet’s owner (check the account at the top right).</li><li>Switch <b>Google Apps Script API</b> on.</li><li>Wait 5 minutes, then press Update again.</li></ol>') +
            '<p class="mute small">Tap outside this box to close it.</p>';
    }

    /* ---- versions and diagnostics */
    function versionTable() {
        var L = LATEST || {}, ss = DATA.screenSeen || {};
        var rowv = function (name, mine, latest, note) {
            var behind = mine && latest && newer(latest, mine);
            return '<div class="r"><span class="r-l">' + name + (note ? '<small>' + note + '</small>' : '') + '</span><b class="r-r ' + (behind ? 'neg' : '') + '">' + esc(mine || '?') +
                (behind ? ' <small>→ ' + esc(latest) + '</small>' : '') + '</b></div>';
        };
        var ago = ss.at ? Math.round((Date.now() - Date.parse(ss.at)) / 60000) : null;
        return '<div class="rows">' +
            rowv('Screen', ss.v, L.app, ago == null ? 'not seen yet' : 'last heard from ' + (ago < 2 ? 'just now' : ago < 120 ? ago + ' min ago' : Math.round(ago / 60) + ' hours ago')) +
            rowv('Phone apps (this phone)', FD.VERSION, L.app) +
            rowv('Application held within Google (Google script)', DATA.scriptVersion, L.script, DATA.loader ? 'loader ' + DATA.loader.loader + ' – updates itself' : DATA.autoUpdate ? 'updates itself' : 'automatic updates off') +
            rowv('Licence server', DATA.licenceServerVersion || (DATA.licence && DATA.licence.required ? '?' : 'not in use'), null) +
            rowv('Newest on GitHub', L.app ? 'apps ' + L.app + ' · script ' + L.script : '?', null) +
            '<div class="r"><span class="r-l">Saved versions (Google script)<small>Google allows ' + ((DATA.versions || {}).max || 200) + '; each update uses one</small></span><b class="r-r ' + (DATA.versions && DATA.versions.warn ? 'neg' : '') + '">' +
                (DATA.loader ? 'not used (loader)' : DATA.versions ? DATA.versions.used + ' used · ' + (DATA.versions.max - DATA.versions.used) + ' left' : '?') + '</b></div>' +
            '<div class="r"><span class="r-l">Privacy notice accepted</span><b class="r-r">' + esc(DATA.privacyAccepted || '–') + '</b></div></div>';
    }
    function secSupport() {
        $('body').innerHTML = card('Versions', versionTable()) + card('This device', '<div class="rows" id="devRows"><div class="mute small">Finding out…</div></div>') +
            card('Diagnostics report', '<p class="small">Makes a text file describing your dashboard – versions, settings, which widgets work and the last errors – to send to support if something’s wrong.</p>' +
                '<p class="mute small">Your access code, API keys, addresses, names and calendar details go in a <b>locked</b> part that only HouseRunner support can open. Nothing is sent anywhere until you send the file yourself.</p>' +
                '<button class="btn wide" id="diag">Generate diagnostics</button><div id="diagOut"></div>');
        if (window.FDPlatform) FDPlatform().then(function (p) { if ($('devRows')) $('devRows').innerHTML = FDPlatformRows(p).map(function (r) { return '<div class="r"><span class="r-l">' + esc(r[0]) + '</span><b class="r-r">' + esc(r[1]) + '</b></div>'; }).join(''); });
        $('diag').onclick = function () {
            var b = this; b.disabled = true; b.textContent = '⏳ Checking everything – this can take up to a minute…';
            FD.get('diagnostics', { app: FD.VERSION }, 240000).then(function (d) { return buildReport(d); }).then(function (txt) {
                b.disabled = false; b.textContent = 'Generate again';
                var name = 'family-dashboard-diagnostics-' + new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '') + '.txt';
                var file = new File([txt], name, { type: 'text/plain' });
                var canShare = navigator.canShare && navigator.canShare({ files: [file] });
                $('diagOut').innerHTML = '<p class="pos small" style="margin-top:12px"><b>✔ Ready</b> (' + Math.round(txt.length / 1024) + ' KB).</p>' +
                    (canShare ? '<button class="btn wide" id="dShare">Share / email it</button>' : '') +
                    '<button class="btn ghost wide" id="dSave">Download the file</button><button class="btn ghost wide" id="dCopy">Copy the text</button>' +
                    '<details class="adv"><summary>See what’s in it</summary><textarea readonly rows="14" class="mono" style="font-size:11px">' + esc(txt) + '</textarea></details>';
                if ($('dShare')) $('dShare').onclick = function () { navigator.share({ files: [file], title: 'HouseRunner diagnostics', text: 'Diagnostics report for HouseRunner support' }).catch(function () {}); };
                $('dSave').onclick = function () { var a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); a.remove(); };
                $('dCopy').onclick = function () { try { navigator.clipboard.writeText(txt).then(function () { FD.toast('Copied'); }); } catch (e) { FD.toast('Couldn’t copy', true); } };
            }).catch(function (e) { b.disabled = false; b.textContent = 'Try again'; FD.toast(/Unknown action/.test(e.message) ? 'Update the Google script first' : e.message, true); });
        };
    }
    function b64(buf) { var s = '', b = new Uint8Array(buf); for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); }
    function buildReport(d) { return FD.diagReport(d, DESK ? 'Configurator' : 'Family Admin'); }

    /* ---- saved versions and starting afresh */
    function versionsCard() {
        var v = DATA.versions, mv = DATA.moving;
        if (mv && mv.mode === 'account') return card('Moving to ' + esc(mv.email), '<p>The moving pack is ready. On a computer signed in as <b>' + esc(mv.email) + '</b>, open the setup wizard link from when you made it (or make a new pack below), set up, and press <b>Bring everything across</b>.</p>' +
            '<p class="mute small">Until then everything carries on working from this Sheet.</p>') + card('Make a new moving pack', '<label>New Google account’s email</label><input id="mvEmail" type="email" value="' + esc(mv.email) + '"><button class="btn ghost wide" id="mvGo">Make a new moving pack</button><div id="mvOut"></div>');
        if (mv) return card('Finish moving to the new Sheet', '<p>The new Sheet is ready. Open it, wait for the <b>🏠 HouseRunner</b> menu, and choose <b>Finish moving here</b> – Google asks you to allow the script, as it did the first time.</p>' +
            '<a class="btn wide" href="' + esc(mv.sheetUrl) + '" target="_blank" rel="noopener">Open the new Sheet</a><p class="mute small">Until then everything carries on working from this Sheet.</p>');
        var pct = v ? Math.min(100, v.used / v.max * 100) : 0;
        if (DATA.loader && !v) return card('Port my data to a different Google account', '<p class="small">For example a new Gmail account just for the dashboard, so its permissions aren’t on your main account. ' +
            'Everything comes across – people, points, lists, settings and your licence – and the screen and phones switch over by themselves. The new account is emailed the steps.</p>' +
            '<label>The new Google account’s email address</label><input id="mvEmail" type="email" placeholder="name@example.com" autocomplete="off" autocapitalize="off">' +
            '<button class="btn wide" id="mvGo">Make a moving pack</button><div id="mvOut"></div>');
        return card('Saved versions', (v ? '<p><b>' + v.used + ' of ' + v.max + '</b> used' + (v.stale ? ' (last count)' : '') + ' – each update of the Google script uses one.</p>' +
                '<div class="bar' + (v.warn ? ' warnbar' : '') + '"><span style="width:' + pct + '%"></span></div>'
                : '<p class="mute">Not known – switch on the Google Apps Script API (see Automatic updates above).</p>') +
            (v && v.warn ? '<p class="neg"><b>Nearly full.</b> When it’s full the script can’t update. Copy everything to a fresh Sheet below (easiest), or delete old versions in Apps Script → Project history.</p>' : '') +
            (DATA.loader ? '' : '<details class="adv"' + (v && v.warn ? ' open' : '') + '><summary>Copy everything to a fresh Sheet (when saved versions run out)</summary><p class="small">Makes a brand-new Google Sheet with its own script (0 versions used) and copies <b>everything</b> into it: every tab and its data, the settings, your licence, and automatic updates. ' +
            'The display and phones follow by themselves. This Sheet is kept as a backup.</p><p class="small">You’ll need to open the new Sheet once and click Allow, as when you first set up.</p>' +
            '<button class="btn wide" id="afresh">Start afresh</button></details>') +
            '<details class="adv"><summary>Port my data to a different Google account</summary><p class="small">For example a new Gmail account just for the dashboard, so its permissions aren’t on your main account. ' +
            'Everything comes across – people, points, lists, settings and your licence – and the screen and phones switch over by themselves. The new account is emailed the steps.</p>' +
            '<label>The new Google account’s email address</label><input id="mvEmail" type="email" placeholder="name@example.com" autocomplete="off" autocapitalize="off">' +
            '<button class="btn wide" id="mvGo">Make a moving pack</button><div id="mvOut"></div></details>');
    }
    /** Saved versions only (the Updates page); moving house is in My data. */
    function savedCard() {
        var v = DATA.versions; if (!v) return '';
        var pct = Math.min(100, v.used / v.max * 100);
        return card('Saved versions', '<p><b>' + v.used + ' of ' + v.max + '</b> used – each update of the Google script uses one.</p><div class="bar' + (v.warn ? ' warnbar' : '') + '"><span style="width:' + pct + '%"></span></div>' +
            (v.warn ? '<p class="neg"><b>Nearly full.</b> <a href="#" data-go="s/mydata">Start afresh in My data</a> to get a fresh 200.</p>' : ''));
    }
    function wireAfresh() {
        if ($('mvGo')) $('mvGo').onclick = function () {
            var email = $('mvEmail').value.trim(); if (!email) { FD.toast('Type the new account’s email address', true); return; }
            var b = this; b.disabled = true; b.textContent = 'Making the moving pack…';
            FD.post({ action: 'packForAccount', email: email }).then(function (d) {
                b.textContent = 'Moving pack made ✔';
                $('mvOut').innerHTML = (d.emailed ? '<p class="pos small"><b>✔ Emailed to ' + esc(d.email) + '</b> – the email has these steps, and what happens to your screens and phones. You can also do it now:</p>' : '') + '<ol class="small"><li>On a <b>computer</b>, sign in to Google as <b>' + esc(d.email) + '</b> (or open a private window and sign in there).</li>' +
                    '<li>Open this link – it’s the setup wizard, in “moving” mode:</li></ol><textarea readonly rows="3" id="mvLink">' + esc(d.setupLink) + '</textarea>' +
                    '<button class="btn ghost wide" id="mvCopy">Copy the link</button>' + (navigator.share ? '<button class="btn ghost wide" id="mvShare">Send it to yourself</button>' : '') +
                    '<ol class="small" start="3"><li>Follow the setup steps for the new account (make the Sheet, publish it). At “Publish &amp; connect” press <b>Bring everything across</b>.</li>' +
                    '<li>That’s it – the screen, phones and licence switch over by themselves within a few minutes; you don’t connect them again. If one is switched off at the time, reload it when it’s back on (if it asks for a code, connect it again from Devices). This Sheet is kept as a backup.</li></ol>';
                $('mvCopy').onclick = function () { try { navigator.clipboard.writeText(d.setupLink).then(function () { FD.toast('Copied'); }); } catch (e) { $('mvLink').select(); } };
                if ($('mvShare')) $('mvShare').onclick = function () { navigator.share({ title: 'Move HouseRunner', text: 'Open on a computer, signed in as ' + d.email + ':', url: d.setupLink }).catch(function () {}); };
            }, function (e) { b.disabled = false; b.textContent = 'Make a moving pack'; FD.toast(/Unknown action/.test(e.message) ? 'Update the Google script first' : e.message, true); });
        };
        if (!$('afresh')) return;
        $('afresh').onclick = function () {
            if (!confirm('Make a new Sheet and copy everything into it?')) return;
            var b = this; b.disabled = true; b.textContent = 'Copying everything… (up to a minute)';
            FD.post({ action: 'startAfresh' }).then(function (d) { FD.toast('New Sheet ready'); DATA.moving = { sheetUrl: d.sheetUrl, url: d.url }; render(); load(); },
                function (e) { b.disabled = false; b.textContent = 'Start afresh'; FD.toast(/Unknown action/.test(e.message) ? 'Update the Google script first' : e.message, true); });
        };
    }

    /* ---- screens counted by the licence */
    function screensCard() {
        var list = DATA.screens || [], allowed = DATA.screensAllowed;
        var ago = function (t) { var m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 2 ? 'just now' : m < 120 ? m + ' min ago' : m < 2880 ? Math.round(m / 60) + ' hours ago' : Math.round(m / 1440) + ' days ago'; };
        return card('Your displays', '<p class="mute small">' + (allowed ? 'Your licence allows <b>' + allowed + ' display' + (allowed > 1 ? 's' : '') + '</b> (Corsair XENEON EDGE, tablet or computer). Phones don’t count. ' +
                'A display not used for 30 days frees its place by itself; a new display over the limit offers to take over from another.' : 'Every display that shows the dashboard.') + '</p>' +
            (list.length ? '<div class="rows" id="scrRows">' + list.map(function (x) {
                return '<div class="r"><span class="r-l"><b>' + esc(x.name) + '</b><small>' + esc(x.fmt === 'standard' ? 'Tablet / computer layout' : 'Wide layout') + ' · last used ' + ago(x.last) + '</small></span>' +
                    '<button class="btn ghost sm" data-sren="' + esc(x.id) + '">Rename</button><button class="btn ghost sm" data-sdel="' + esc(x.id) + '">Disconnect</button></div>';
            }).join('') + '</div>' : '<p class="mute small">No displays yet.</p>'));
    }
    function wireScreens() {
        var box = $('scrRows'); if (!box) return;
        box.onclick = function (e) {
            var b = e.target.closest('[data-sdel],[data-sren]'); if (!b) return;
            var id = b.getAttribute('data-sdel') || b.getAttribute('data-sren');
            if (b.hasAttribute('data-sdel')) {
                if (!confirm('Disconnect this display? It frees its place on the licence; if it’s still switched on it will offer to take a place back.')) return;
                FD.post({ action: 'forgetScreen', id: id }).then(function (d) { DATA.screens = d.screens; render(); FD.toast('Disconnected'); }, function (e2) { FD.toast(e2.message, true); });
            } else {
                var n = prompt('Name for this display (e.g. Kitchen, Lounge tablet):'); if (!n) return;
                FD.post({ action: 'renameScreen', id: id, name: n }).then(function (d) { DATA.screens = d.screens; render(); }, function (e2) { FD.toast(e2.message, true); });
            }
        };
    }

    /* ---- access code (My data) */
    function codeProblem(v) {
        if (v.length < 8) return 'at least 8 characters';
        if (/\s/.test(v)) return 'no spaces';
        if (!/[A-Za-z]/.test(v) || !/[0-9]/.test(v)) return 'letters and numbers';
        if (!/[^A-Za-z0-9]/.test(v)) return 'at least one special character, e.g. ! * - _ . ~';
        return '';
    }
    function accessCard() {
        return card('Access code', '<p class="small"><b>What it is:</b> the access code is your dashboard’s password. Every display and phone sends it with each request to your Google Sheet, and the Sheet only answers if it’s right – so nobody else can see or change your family’s information, even if they find your links.</p>' + (DATA.codeWeak ? '<div class="redbox"><b>⚠ Your access code is weak.</b> It’s easy to guess, and anyone with your links and code can use your dashboard. Make a new strong one below.</div>' : '') +
            '<p class="mute small">After changing it, every other phone and display needs connecting again (Devices and Phones). ' + (DESK ? 'This computer' : 'This phone') + ' updates itself.</p>' +
            '<button class="btn wide" id="cNew">Make a new strong code for me</button>' +
            '<label>Or choose your own <span class="cnt">8+ characters, letters, numbers and a special character</span></label>' +
            '<input id="cOwn" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="e.g. Garden-Gnome-42">' +
            '<div class="mute small hint" id="cHint"></div><button class="btn ghost wide" id="cSet">Use this code</button><div id="cDone"></div>');
    }
    function wireAccess() {
        $('cOwn').oninput = function () { var p = codeProblem($('cOwn').value); $('cHint').textContent = $('cOwn').value ? (p ? 'Needs ' + p : '✔ Good') : ''; };
        function changeCode(newCode) {
            if (!confirm('Change the access code? Other phones, tablets and the display will need connecting again.')) return;
            act({ action: 'changeCode', newCode: newCode }).then(function (d) {
                var cc = FD.config();
                FD.setConfig(cc.url, d.code);
                $('cDone').innerHTML = '<p class="small"><b>✔ Changed.</b> Now reconnect the other phones and screens: <a href="#" data-go="s/devices">Devices ›</a></p>';
                DATA.codeWeak = false;
            }, function () {});
        }
        $('cNew').onclick = function () { changeCode(''); };
        $('cSet').onclick = function () { var v = $('cOwn').value.trim(), p = codeProblem(v); if (p) { FD.toast('The code needs ' + p, true); return; } changeCode(v); };
    }

    /* ---- devices: this phone, another person's phone, another screen */
    function appLink(app) { var c = FD.config(); return appsRoot() + (app === 'admin' ? '' : app + '/') + '#api=' + encodeURIComponent(c.url) + '&code=' + encodeURIComponent(c.code); }
    function qrSvg(text) {
        if (!window.qrcode) return '';
        try { var q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch (e) { return ''; }
    }
    var devPick = 'admin';
    function secDevices() {
        var c = FD.config(), base = appsRoot();
        var APPS = { admin: ['⚙ Family Admin (adults / admins)', 'For whoever runs the dashboard: add notes, lists and reminders, change everyday settings, and look after the display and licence – and, if you use the reward system, give points and tick off tasks.'],
            dashboard: ['▦ Family Dashboard (everyone)', 'The dashboard itself on a phone: the calendar (it opens on it), the children’s cards and every widget, one under another. Add events from its calendar. It can’t change settings, and phones don’t count as displays.'] };
        if (!APPS[devPick]) devPick = 'admin';
        $('body').innerHTML =
            explain('How devices and phones work', '<p>There are two kinds of device. <b>Displays</b> show the dashboard – the Corsair XENEON EDGE, a tablet or a computer – and your licence says how many you can have. ' +
                '<b>Phones</b> run the two apps, Family Admin and Family Dashboard – connect as many as you like; phones don’t count as displays.</p><p>Every link and QR code here contains your access code, so only use them for your own family’s devices.</p>') +
            screensCard() +
            card('Connect a display', '<p class="mute small">A new display (tablet, Raspberry Pi, computer) – or Family Admin or Family Dashboard opened on a computer – shows a code like <b>K7Q2-M9XD</b> and a QR code. ' + (DESK ? 'Scan the QR code with your phone, or type the code here:' : 'Scan the QR code with this phone, or type the code here:') + '</p>' +
                '<label for="prCode" class="mute small">The code on the screen – 8 letters and numbers, like K7Q2-M9XD</label><input id="prCode" class="mono" placeholder="K7Q2-M9XD" maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false"><div class="ladd-row"><button class="btn fp-add" id="prGo">Connect</button></div><div id="prOut"></div>' +
                '<p class="mute small" style="margin-top:18px"><b>A new display:</b> on it open <b>' + esc(base.replace(/^https?:\/\//, '')) + 'dashboard</b>. <b>Windows PC (like the Corsair XENEON EDGE):</b> download it from <b>' + esc(base.replace(/^https?:\/\//, '')) + 'windows</b>, run it, and type the code it shows here. ' +
                'It asks whether to start with Windows and whether to keep the display on, and updates itself.</p>' +
                '<details class="adv"><summary>Or open the dashboard link directly (tablets)</summary><div class="qr-box">' + qrSvg(appLink('screen')) + '</div><p class="mute small">Scan this with the tablet itself – it opens the dashboard already connected.</p></details>') +
            card('📺 Want your wall planner full screen on the TV?', '<p>Show the whole year on the TV – big, clear and hands-off. It keeps itself up to date.</p>' +
                '<ol class="small"><li><b>Amazon Fire TV (easiest):</b> install the free <b>Downloader</b> app from the Fire TV app store. In <b>Settings → My Fire TV → Developer options</b>, turn on <b>Install unknown apps</b> for Downloader (no Developer options? Go to <b>Settings → My Fire TV → About</b> and click the device name 7 times). Open Downloader, type <b>' + esc(base.replace(/^https?:\/\//, '')) + 'firetv</b>, press Go, then Install. HouseRunner gets its own tile on the TV.</li>' +
                '<li><b>Any other smart TV or computer:</b> open <b>' + esc(base.replace(/^https?:\/\//, '')) + 'tv</b> in its web browser.</li>' +
                '<li>The first time, it shows a code and a QR code – connect it like any display, in <b>Connect a display</b> above.</li></ol>' +
                '<p class="mute small">Small, Medium and Large at the top right (or ▲ ▼ on the Fire TV remote) set the text size. The TV counts as one of the displays on your licence.</p>') +
            card('Add a phone', '<div class="seg" id="devApp">' + Object.keys(APPS).map(function (k) { return '<button type="button" data-app="' + k + '"' + (devPick === k ? ' class="on"' : '') + '>' + APPS[k][0] + '</button>'; }).join('') + '</div>' +
                '<p class="small" style="margin-top:14px">' + esc(APPS[devPick][1]) + '</p>' +
                '<ol class="small"><li><b>Scan this code</b> with the phone’s camera and open the link – it opens the app already connected to your family.<div class="qr-box">' + qrSvg(appLink(devPick)) + '</div></li>' +
                '<li><b>Install it and add it to the home screen:</b><br><b>iPhone</b> – in Safari tap Share (the square with an arrow) → <b>Add to Home Screen</b> → Add.<br><b>Android</b> – in Chrome tap ⋮ → <b>Install app</b> (or Add to Home screen).</li>' +
                '<li>From now on, open it from the new icon.</li></ol>' +
                '<div class="ladd-row">' + (navigator.share ? '<button class="btn ghost fp-add" id="devShare">Send the link instead</button>' : '<button class="btn ghost fp-add" id="devCopy">Copy the link instead</button>') + '</div>') +
            card(DESK ? 'This computer' : 'This phone', '<p class="small">Connected to ' + familyDash() + ' <span class="mute">(Sheet ' + esc(c.url.replace(/^https:\/\/script\.google\.com\/macros\/s\//, '').slice(0, 10)) + '…)</span>. Wrong family? Disconnect, then connect to the right one.</p>' +
                '<p class="mute small">If a computer or phone ever forgets your family, the first tab of your Google Sheet, <b>My ID</b>, has a link that connects it again – and so does the email “Your HouseRunner links” in your Google account. It was sent when you set up – send it again here.</p>' +
                '<div class="ladd-row"><button class="btn fp-add" id="sMail">📧 Email me my links</button><button class="btn ghost fp-add" id="sOut">Disconnect this ' + (DESK ? 'computer' : 'phone') + '</button></div>');
        $('devApp').onclick = function (e) { var b = e.target.closest('[data-app]'); if (b) { devPick = b.getAttribute('data-app'); secDevices(); } };
        if ($('devShare')) $('devShare').onclick = function () { navigator.share({ title: APPS[devPick][0].slice(2), text: 'Open this on your phone, then add it to your Home Screen:', url: appLink(devPick) }).catch(function () {}); };
        if ($('devCopy')) $('devCopy').onclick = function () { try { navigator.clipboard.writeText(appLink(devPick)).then(function () { FD.toast('Copied'); }); } catch (e) { FD.toast('Couldn’t copy', true); } };
        wireScreens();
        $('prGo').onclick = function () {
            var pc = String($('prCode').value || '').replace(/[^A-Za-z0-9]/g, ''); if (pc.length !== 8) { $('prOut').innerHTML = '<p class="neg small">' + (pc ? 'That doesn’t look right – the' : 'Type the') + ' code from the screen first: <b>8 letters and numbers</b>, like <b>K7Q2-M9XD</b>.</p>'; $('prCode').focus(); return; }
            if (!confirm('Connect it to YOUR family’s dashboard? Only do this for a display or computer in your own home – it will show your calendar, points, notes and photos. (Setting up someone else? They need their own setup.)')) return;
            var b = this; b.disabled = true;
            FDPairSend.send($('prCode').value, FD.config()).then(function (code) {
                $('prOut').innerHTML = '<p class="pos small"><b>✔ Sent.</b> Waiting for ' + esc(code) + ' to pick it up…</p>'; b.disabled = false; $('prCode').value = '';
                // Check it was collected – a code typed wrongly, or from a page that's been closed, would otherwise look like it worked.
                var tries = 0;
                (function check() {
                    setTimeout(function () {
                        if (!FDPairSend.collected) return;
                        FDPairSend.collected(code).then(function (got) {
                            if (got) { $('prOut').innerHTML = '<p class="pos small"><b>✔ Connected.</b> ' + esc(code) + ' has picked it up.</p>'; return; }
                            if (++tries < 4) return check();
                            $('prOut').innerHTML = '<p class="neg small"><b>Not picked up yet.</b> Check the code on the display or computer is <b>' + esc(code) + '</b>, and that its page is still open – then type it again.</p>';
                        }, function () { $('prOut').innerHTML = '<p class="pos small"><b>✔ Sent.</b> ' + esc(code) + ' should connect within a few seconds.</p>'; });
                    }, 5000);
                })();
            },
                function (e) { b.disabled = false; FD.toast(e.message, true); });
        };
        $('sOut').onclick = disconnectHere;
        $('sMail').onclick = function () { act({ action: 'emailLinks' }).then(function (d) { FD.toast('Emailed to ' + (d.to || 'your Google account') + ' – keep that email'); }, function () {}); };
    }

    /* ---- family & children (the same as the setup app's family step) */
    var COLOURS = ['#3fa9f5', '#f5a623', '#7ed321', '#f472b6', '#a855f7', '#22d3ee', '#ef4444', '#facc15', '#14b8a6', '#fb923c', '#94a3b8', '#e879f9'];
    function secFamily() {
        var F = DATA.family, LM = F.limits || { people: 12, children: 6, specials: 3, name: 10, group: 14, special: 16 };
        if (!F) { $('body').innerHTML = '<div class="empty">Update the Google script to change the family here.</div>'; return; }
        var person = function (p) {
            return '<div class="fam-p' + (p.role === 'adult' ? ' adult' : '') + '" data-was="' + esc(p.was != null ? p.was : p.name) + '">' +
                '<div class="fp-top"><input data-n placeholder="Name" maxlength="' + LM.name + '" value="' + esc(p.name) + '"><input type="color" data-c value="' + esc(p.colour || '#3fa9f5') + '"><button class="x" data-del aria-label="Remove">✕</button></div>' +
                '<div class="fp-bot"><div class="seg role"><button type="button" data-r="adult"' + (p.role === 'adult' ? ' class="on"' : '') + '>Adult</button><button type="button" data-r="child"' + (p.role !== 'adult' ? ' class="on"' : '') + '>Child</button></div>' +
                '<button type="button" class="ptb' + (p.points === false ? '' : ' on') + '" data-pt>⭐ Rewards</button></div>' +
                '<input class="match" data-m placeholder="Matching words, e.g. football, Cubs" value="' + esc(p.match || '') + '"></div>';
        };
        var special = function (x) {
            return '<div class="fam-s" data-was="' + esc(x.was != null ? x.was : x.name) + '"><div class="fp-top"><input data-n placeholder="e.g. School holiday" maxlength="' + LM.special + '" value="' + esc(x.name) + '">' +
                '<input type="color" data-c value="' + esc(x.colour || '#14b8a6') + '"><button class="x" data-del aria-label="Remove">✕</button></div>' +
                '<label class="tog sm"><input type="checkbox" data-b' + (x.bar ? ' checked' : '') + '><span>Show as a strip along the bottom of each day</span></label>' +
                '<input class="match" data-m placeholder="Matching words, e.g. half term, inset" value="' + esc(x.match || '') + '"></div>';
        };
        var group = function (k, label, g) {
            return '<div class="fam-g" data-g="' + k + '" data-was="' + esc(g.name) + '"><label>' + label + '</label><div class="fp-top"><input data-n maxlength="' + LM.group + '" value="' + esc(g.name) + '"><input type="color" data-c value="' + esc(g.colour) + '"></div>' +
                '<input class="match" data-m placeholder="Matching words" value="' + esc(g.match || '') + '"></div>';
        };
        var pp = pointsPage();
        $('body').innerHTML = '<div id="famForm">' +
            card('Everyone in the family', '<p class="mute small">Up to ' + LM.people + ' people. Tap ⭐ Rewards for anyone who takes part in the reward system (up to ' + LM.children + '); taking someone off keeps their points.</p>' +
                '<div id="ppl">' + F.people.map(person).join('') + '</div><button class="btn wide" id="addP">+ Add a person</button>') +
            card('Groups on the calendar', '<p class="mute small">Each person shows in their group’s colour on the calendar key, with their name in brackets, e.g. “Drums (Oliver)”.</p>' +
                group('children', 'Children’s group', F.children) + group('adults', 'Adults’ group', F.adults) +
                '<label>Name of the rewards screen <span class="cnt">max 14</span></label><input id="ptsTitle" maxlength="14" value="' + esc(pp ? pp.title : (F.pointsTitle || '')) + '" placeholder="Same as the children’s group">') +
            card('Categories everyone shares', '<div class="fixed-c"><span>🔒 <b>Family</b> <span class="mute small">things you all do together</span></span><input type="color" id="famC" value="' + esc(F.family.colour) + '"></div>' +
                '<div class="fixed-c"><span>🔒 <b>Holiday</b> <span class="mute small">trips away (flights go here too)</span></span><input type="color" id="holC" value="' + esc(F.holiday.colour) + '"></div>' +
                '<h3 class="sh">Special categories (up to ' + LM.specials + ')</h3><div id="sps">' + F.specials.map(special).join('') + '</div>' +
                '<div class="chips" id="spAdd"><button class="chip" data-sug="School holiday">+ School holidays</button><button class="chip" data-sug="Birthday">+ Birthdays</button><button class="chip" data-sug="">+ Other</button></div>') +
            '<label class="tog"><input type="checkbox" id="showMatch"><span>Show matching words (advanced)</span></label>' +
            '<p class="mute small">Events go in a category by the name at the start of their title – “Oliver – Drums”, “Family – Zoo”. Matching words catch events without one, e.g. “football” → Amelia.</p>' +
            '<p class="mute small" id="famNote"></p><button class="btn good wide" id="famSave">Save the family</button></div>' +
            '<p class="mute small">Which Google calendars are shown, and each calendar page’s settings, are in <b>Screens</b> – pick the calendar page.</p>';
        var form = $('famForm');
        $('showMatch').onchange = function () { form.classList.toggle('show-match', this.checked); };
        $('addP').onclick = function () {
            var n = form.querySelectorAll('.fam-p').length;
            if (n >= LM.people) { FD.toast('Up to ' + LM.people + ' people', true); return; }
            $('ppl').insertAdjacentHTML('beforeend', person({ name: '', role: 'child', colour: COLOURS[n % COLOURS.length], was: '' }));
            $('ppl').lastChild.querySelector('[data-n]').focus(); note();
        };
        $('spAdd').onclick = function (e) {
            var b = e.target.closest('[data-sug]'); if (!b) return;
            if (form.querySelectorAll('.fam-s').length >= LM.specials) { FD.toast('Up to ' + LM.specials + ' special categories', true); return; }
            var sug = b.getAttribute('data-sug');
            $('sps').insertAdjacentHTML('beforeend', special(sug === 'School holiday' ? { name: sug, colour: '#facc15', match: 'half term, inset, school holiday', bar: true, was: '' }
                : sug === 'Birthday' ? { name: sug, colour: '#ffffff', match: 'birthday', bar: false, was: '' } : { name: '', colour: '#14b8a6', match: '', bar: false, was: '' }));
        };
        form.onclick = function (e) {
            var r = e.target.closest('.role [data-r]');
            if (r) { Array.prototype.forEach.call(r.parentNode.children, function (x) { x.classList.toggle('on', x === r); }); r.closest('.fam-p').classList.toggle('adult', r.getAttribute('data-r') === 'adult'); note(); return; }
            var pt = e.target.closest('[data-pt]'); if (pt) { pt.classList.toggle('on'); note(); return; }
            var d = e.target.closest('[data-del]'); if (d) { d.closest('.fam-p, .fam-s').remove(); note(); }
        };
        form.oninput = note;
        function collect() {
            var people = Array.prototype.map.call(form.querySelectorAll('.fam-p'), function (r) {
                var role = r.querySelector('.role .on').getAttribute('data-r');
                return { name: r.querySelector('[data-n]').value.trim(), role: role, colour: r.querySelector('[data-c]').value, match: r.querySelector('[data-m]').value.trim(),
                    was: r.getAttribute('data-was') || '', points: role === 'child' && r.querySelector('[data-pt]').classList.contains('on') };
            }).filter(function (p) { return p.name; });
            var grp = function (k) { var r = form.querySelector('[data-g="' + k + '"]'); return { name: r.querySelector('[data-n]').value.trim(), colour: r.querySelector('[data-c]').value, was: r.getAttribute('data-was'), match: r.querySelector('[data-m]').value.trim() }; };
            var specials = Array.prototype.map.call(form.querySelectorAll('.fam-s'), function (r) {
                return { name: r.querySelector('[data-n]').value.trim(), colour: r.querySelector('[data-c]').value, bar: r.querySelector('[data-b]').checked, match: r.querySelector('[data-m]').value.trim(), was: r.getAttribute('data-was') || '' };
            }).filter(function (x) { return x.name; });
            return { people: people, children: grp('children'), adults: grp('adults'), specials: specials,
                family: { colour: $('famC').value, match: F.family.match }, holiday: { colour: $('holC').value, match: F.holiday.match }, pointsTitle: $('ptsTitle').value.trim() };
        }
        function problem(f) {
            if (!f.people.length) return 'Add at least one person';
            if (!f.children.name || !f.adults.name) return 'Give both groups a name';
            var seen = {}, dup = '';
            [f.children.name, f.adults.name, 'Family', 'Holiday'].concat(f.people.map(function (p) { return p.name; }), f.specials.map(function (x) { return x.name; })).forEach(function (n) {
                var k = n.toLowerCase().replace(/[^a-z0-9]+/g, ''); if (k && seen[k]) dup = dup || n; seen[k] = 1; });
            if (dup) return '“' + dup + '” is used twice – every name needs to be different';
            if (f.people.filter(function (p) { return p.role === 'child'; }).length > LM.children) return 'Up to ' + LM.children + ' children';
            return '';
        }
        function note() {
            var f = collect(), on = f.people.filter(function (p) { return p.points; }), off = f.people.filter(function (p) { return p.role === 'child' && !p.points; });
            var names = function (a) { return a.map(function (p) { return p.name; }).join(', '); };
            $('famNote').textContent = !on.length ? 'Nobody takes part in rewards.' :
                'In rewards: ' + names(on) + ' – each has a card to put on a screen (in Screens & widgets).' + (off.length ? ' Not in rewards: ' + names(off) + '.' : '');
        }
        note();
        $('famSave').onclick = function () {
            var f = collect(), err = problem(f);
            if (err) { FD.toast(err, true); return; }
            act(Object.assign({ action: 'saveFamily' }, f), 'Family saved – the screen updates within a minute').then(load, function () {});
        };
    }

    /* ================================================================ start */

    function start() { frame(); render(); load().then(function () { fetchGlance(); }); }
    FD.registerSW();
    // The website on a computer that's already been used for setup (or has Family Admin) connects by itself.
    if (DESK && !FD.configured() && window.FDPairSend) { var sv = FDPairSend.saved(); if (sv) FD.setConfig(sv.url, sv.code); }
    if (FD.configured()) start();
    else if (DESK && !/[?&]connect\b/.test(location.search) && document.getElementById('landing')) {
        document.getElementById('landing').hidden = false; $('app').hidden = true;      // the welcome page, in the same address
    } else FD.setupScreen($('app'), 'HouseRunner', start);
})();
