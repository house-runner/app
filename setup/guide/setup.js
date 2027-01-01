/* Family Dashboard – first-time setup wizard.
 * Walks a new family through: copying the Google Sheet + code, running setup, publishing the web app,
 * entering their details and API keys (saved straight into their Sheet), starting the screen and the phone apps,
 * and finally checks every widget is working.
 */
(function () {
    'use strict';
    var KEY = 'fdsetup.v1';
    var CFG = window.FD_SETUP || {};
    var BYHAND = /byhand/.test(location.hash);      // asked for the by-hand route (Make my copy + the step window)
    var APPROVED = /approved/.test(location.hash);  // just back from Google's approval of the Sheet that "Set it up for me" made
    var APPCODE = APPROVED ? decodeURIComponent((location.hash.match(/[#&]code=([^&]+)/) || [])[1] || '') : '';   // its access code, sent back by the Sheet itself
    var S = load();
    var $ = function (id) { return document.getElementById(id); };
    function load() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } }
    /** What Google asks to allow, and why each is needed (Google lets people untick some; setup asks again). */
    function whyPerms() {
        return '<div class="card perms"><h3>A note on the permissions</h3><p class="mute">Google lists what HouseRunner may do. It all runs as you, inside your own Google account – nobody else, including us, gets access. ' +
            'Google may show a tick box for each one: click <b>Select all</b>.</p>' +
            '<p><b>All of them are needed</b> – please leave every box ticked (setup asks again for any that aren’t):</p><ul class="mute">' +
            '<li><b>This spreadsheet</b> (“the spreadsheets this application has been installed in”) – your family’s information is kept in your own Sheet. It can’t see your other spreadsheets.</li>' +
            '<li><b>Google Calendar</b> – the calendar, adding events, birthdays and the holiday countdown.</li>' +
            '<li><b>Send email as you</b> – emails <b>you</b> a backup of your private links.</li>' +
            '<li><b>Google Tasks</b> – the <b>To-Do List (Google)</b>.</li>' +
            '<li><b>Connect to an external service</b> – fetching the HouseRunner program, live information (weather, trains, traffic…) and the licence check.</li>' +
            '<li><b>Display content in prompts and sidebars</b> – the 🏠 HouseRunner menu in your Sheet. <b>Run when you’re not present</b> – the timers that keep it up to date.</li>' +
            '<div class="note warn"><b>Don’t want to give your main Google account these permissions?</b> Make a <a href="https://accounts.google.com/signup" target="_blank" rel="noopener">new Google account just for HouseRunner</a> and do this setup signed in to that one. ' +
            'The catch: it shows that account’s calendar and tasks – so share your family calendar with it, and add it on your phone to add events or tasks from Google’s own apps.</div>' +
            '</div>';
    }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    /** The overview video plays here, over the page, with a clear way back – never in a tab of its own. */
    function playOverview() {
        var o = document.createElement('div');
        o.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.85);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:20px';
        o.innerHTML = '<p style="color:#fff;margin:0;max-width:900px">An overview of the whole setup. <span style="opacity:.75">It was made with an earlier version, so a few screens look a little different – the step window always shows the current steps.</span></p>' +
            '<video src="../../shared/brand/setup.mp4" controls autoplay playsinline style="max-width:min(900px,100%);max-height:70vh;border-radius:10px;background:#000"></video>' +
            '<button class="btn" type="button">✕ Close video – back to setup</button>';
        function shut() { var v = o.querySelector('video'); try { v.pause(); v.removeAttribute('src'); v.load(); } catch (x) { /* fine */ } o.remove(); document.removeEventListener('keydown', esc1); }
        function esc1(e) { if (e.key === 'Escape') shut(); }
        o.querySelector('button').onclick = shut; o.onclick = function (e) { if (e.target === o) shut(); };
        document.addEventListener('keydown', esc1);
        document.body.appendChild(o); o.querySelector('button').focus();
    }
    function toast(t, bad) { var el = $('toast'); el.textContent = t; el.className = 'toast on' + (bad ? ' bad' : ''); clearTimeout(toast.h); toast.h = setTimeout(function () { el.className = 'toast'; }, 3500); }
    var appsBase = location.href.replace(/setup\/.*$/, '');
    // Opened from Setup → Reconfigure (…&only): just that one page, not a step in the wizard.
    var SOLO = /[#&]only(&|=|$)/.test(location.hash);
    if (SOLO) document.body.classList.add('solo');

    /* ------------------------------------------------------------ talking to the user's Google script */

    function call(url, opts) {
        var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, 60000);
        opts = opts || {}; opts.signal = ctl.signal; opts.redirect = 'follow';
        return fetch(url, opts).then(function (r) {
            if (!r.ok) throw new Error('Google said ' + r.status);
            return r.text();
        }).then(function (txt) {
            var d;
            try { d = JSON.parse(txt); } catch (e) { throw new Error(/<html/i.test(txt) ? 'That address opened a Google page instead of the app – check "Who has access" is set to Anyone' : 'Unexpected reply'); }
            if (d && d.ok === false) throw new Error(d.error || 'Request failed');
            return d;
        }).catch(function (e) {
            if (e.name === 'AbortError') throw new Error('No reply from Google after a minute – try again');
            if (/Failed to fetch|NetworkError|Load failed/i.test(e.message)) throw new Error('Couldn’t reach that address. Check it ends in /exec and that the deployment is "Anyone".');
            throw e;
        }).finally(function () { clearTimeout(t); });
    }
    function get(action, params) {
        var q = 'action=' + action + (S.code ? '&code=' + encodeURIComponent(S.code) : '') + '&t=' + Date.now();
        Object.keys(params || {}).forEach(function (k) { q += '&' + k + '=' + encodeURIComponent(params[k]); });
        return call(S.url + (S.url.indexOf('?') >= 0 ? '&' : '?') + q);
    }
    // The family and the calendar set-up, read from the Sheet (not kept in the browser: the Sheet is the record).
    var ADM = null, FAM = null, admBusy = false;
    function instV(k) { return ((ADM && ADM.install || []).filter(function (f) { return f.k === k; })[0] || {}).value || ''; }
    /** The licence check, read once in advance (it asks the licence server, so it's the slowest). */
    var LICP = null;
    function licenceNow() { if (!LICP) { LICP = post({ action: 'licence' }); LICP.catch(function () { LICP = null; }); } return LICP; }
    /* ---- Your Sheet's details, kept on this computer too: a step that needs them opens straight away with the copy from last
     * time, while the Sheet is asked in the background; if it has anything newer the step is redrawn (unless you're part-way
     * through changing it). */
    var ADM_KEY = 'fdsetup.adm';
    function keptAdm() { try { var k = JSON.parse(localStorage.getItem(ADM_KEY) || 'null'); return k && k.url === S.url && k.d ? k.d : null; } catch (e) { return null; } }
    function keepAdm(d) { try { localStorage.setItem(ADM_KEY, JSON.stringify({ url: S.url, at: Date.now(), d: d })); } catch (e) { /* too big – it's just a copy */ } }
    var admChecked = false;
    function loadAdm() {
        if (!ADM) { admChecked = false; var k = keptAdm(); if (k) { ADM = k; setTimeout(render, 0); } }      // nothing in hand: show the copy from last time, and ask the Sheet
        if (admBusy || admChecked) return; admBusy = true;
        setTimeout(function () {
            var before = JSON.stringify(ADM || null);
            post({ action: 'admin' }).then(function (d) {
                admBusy = false; admChecked = true;
                if (inflight) return;      // a change of yours is still on its way: what's on screen is newer than what the Sheet just said
                ADM = d;
                var id = STEPS[S.step] && STEPS[S.step].id, busyHere = (id === 'family' && FAM) || (id === 'calendar' && window.hrCalTouched);
                if ($('admLoad') || id === 'welcome' || (before !== JSON.stringify(d) && !busyHere)) render();
            }, function (e) { admBusy = false; var b = $('admLoad'); if (b) b.innerHTML = okLine(false, e.message); });
        }, 0);
    }
    /* ---- Saving goes on in the background: you can carry on (even to the next step) while Google takes its time.
     * The page says what's still on its way, and warns before it's closed until everything has been saved. */
    var inflight = 0, READS = { admin: 1, layout: 1, ping: 1, claim: 1, licence: 1, versions: 1, screens: 1, page: 1 };
    function saving(n) {
        inflight += n;
        var el = $('saveNote');
        if (!el) { el = document.createElement('div'); el.id = 'saveNote'; el.className = 'save-note'; document.body.appendChild(el); }
        el.innerHTML = inflight > 0 ? '⏳ Saving to your Google Sheet… <span>you can carry on – just keep this page open</span>' : '';
        el.classList.toggle('on', inflight > 0);
    }
    window.addEventListener('beforeunload', function (e) { if (inflight > 0) { e.preventDefault(); e.returnValue = ''; } });
    function post(body) {
        body.code = S.code;
        var write = !READS[body.action];
        if (write) saving(1);
        var pr = call(S.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) }).then(function (d) {
            if (d && d.pages && d.widgets) keepAdm(d);      // all of the Sheet's details came back: keep them for next time
            return d;
        });
        if (write) pr.then(function () { saving(-1); }, function () { saving(-1); });
        return pr;
    }

    /* ------------------------------------------------------------ helpers for pages */

    function copyBox(id, label, text, rows) {
        return '<div class="copy"><div class="copy-top"><b>' + esc(label) + '</b><button class="btn sm" data-copy="' + id + '">Copy</button></div>' +
            '<textarea id="' + id + '" readonly rows="' + (rows || 3) + '">' + esc(text || '') + '</textarea></div>';
    }
    function filesBox(name, label) {
        return '<div class="copy"><div class="copy-top"><b>' + esc(label) + '</b><button class="btn sm" data-copyfile="../files/' + name + '">Copy the code</button>' +
            '<a class="btn sm ghost" href="../files/' + name + '" download="' + esc(label.split(' ')[0]) + '">Download</a></div></div>';
    }
    function okLine(ok, text) { return '<div class="status ' + (ok ? 'ok' : 'bad') + '">' + (ok ? '✔ ' : '⚠ ') + esc(text) + '</div>'; }
    function connected() { return !!(S.url && S.code && S.connected); }
    function needConnect() { return connected() ? '' : '<div class="note bad">Connect to your Google Sheet first (step 2, “Make your Sheet & switch it on”).</div>'; }
    function helpLink(topic) { return '<p class="mute help-l">Stuck? <a href="../../help/#' + topic + '" target="_blank" rel="noopener">Help with this step</a></p>'; }
    function phoneish() { return (window.matchMedia && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820) || /iPhone|Android.+Mobile/.test(navigator.userAgent); }
    /** Family as the server sends it → the form, remembering each name so renames can be followed. */
    function fromServer(f) {
        f = JSON.parse(JSON.stringify(f || {}));
        f.limits = f.limits || { people: 12, children: 6, specials: 3, name: 10, group: 14, special: 16 };
        f.people = (f.people || []).map(function (p) { p.was = p.name; return p; });
        if (!f.people.length) f.people = [{ name: '', role: 'adult', colour: '#a855f7' }, { name: '', role: 'adult', colour: '#f472b6' }, { name: '', role: 'child', colour: '#3fa9f5' }, { name: '', role: 'child', colour: '#f5a623' }];
        ['children', 'adults'].forEach(function (k) { f[k] = f[k] || {}; f[k].was = f[k].name; });
        (f.specials || []).forEach(function (x) { x.was = x.name; });
        f.specials = f.specials || [];
        return f;
    }
    function specialHtml(x, LM) {
        return '<div class="srow" data-was="' + esc(x.was || '') + '"><input data-n placeholder="e.g. School holiday" maxlength="' + LM.special + '" value="' + esc(x.name) + '">' +
            '<label class="tick sm"><input type="checkbox" data-b' + (x.bar ? ' checked' : '') + '> Show as a strip</label>' +
            '<input type="color" data-c value="' + esc(x.colour || '#14b8a6') + '"><button type="button" class="x" data-del title="Remove">✕</button>' +
            '<input class="match" data-m placeholder="Matching words, e.g. half term, inset" value="' + esc(x.match || '') + '"></div>';
    }
    function linkFor(app) { return appsBase + (app === 'admin' ? '' : app + '/') + '#api=' + encodeURIComponent(S.url) + '&code=' + encodeURIComponent(S.code); }
    function screenUrl() { return appsBase + 'dashboard/#api=' + encodeURIComponent(S.url) + '&code=' + encodeURIComponent(S.code); }
    function qr(text) {
        if (!window.qrcode) return '';
        var q = window.qrcode(0, 'L'); q.addData(text); q.make();
        return '<div class="qr">' + q.createSvgTag({ cellSize: 6, margin: 4, scalable: true }) + '</div>';
    }

    /* ------------------------------------------------------------ the steps */

    var KEYS = [
        { k: 'TomTomKey', name: 'TomTom', need: 'Traffic times and all the maps (traffic and flights)', widgets: ['traffic'], free: 'Free: 2,500 requests a day – plenty.',
          steps: ['Go to <a href="https://developer.tomtom.com/" target="_blank" rel="noopener">developer.tomtom.com</a> and click <b>Register</b> (free).',
                  'Confirm your email, then sign in and open your <b>Dashboard</b>.',
                  'Under <b>Keys</b> you’ll see "My first API key" – click it and copy the key.'] },
        { k: 'RailDataKey', name: 'National Rail', uk: true, need: 'The live train departure board (UK only)', widgets: ['trains'], free: 'Free.',
          steps: ['Easiest: go to <a href="https://realtime.nationalrail.co.uk/OpenLDBWSRegistration" target="_blank" rel="noopener">realtime.nationalrail.co.uk/OpenLDBWSRegistration</a> and fill in the form (free).',
                  'National Rail emails you a <b>token</b> that looks like <code>xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx</code> – paste that here. (It’s the same token the Raspberry Pi departure boards use.)',
                  'Or, if you already have one: a <b>Live Departure Board</b> consumer key from <a href="https://raildata.org.uk/" target="_blank" rel="noopener">raildata.org.uk</a> works too.'] },
        { k: 'TransportApiId', k2: 'TransportApiKey', name: 'TransportAPI', uk: true, need: 'UK only – live bus times', widgets: ['bus'], free: 'Free: 30 updates a day (the screen spreads them over school-run times).',
          steps: ['Go to <a href="https://developer.transportapi.com/signup" target="_blank" rel="noopener">developer.transportapi.com/signup</a> and sign up for the free plan.',
                  'Sign in and open <b>Applications</b> (or Dashboard).',
                  'Copy the <b>Application ID</b> and the <b>Key</b>.'] },
        { k: 'NasaKey', name: 'NASA', need: 'The NASA Daily Picture', widgets: ['apod'], free: 'Free. Works without one for a while (DEMO_KEY), but that runs out.',
          steps: ['Go to <a href="https://api.nasa.gov/" target="_blank" rel="noopener">api.nasa.gov</a> and fill in the short form under <b>Generate API Key</b>.',
                  'The key appears straight away (and is emailed to you). Copy it.'] },
        { k: 'SpotifyClientId', k2: 'SpotifyClientSecret', name: 'Spotify', need: 'What’s playing, with play/pause/skip (needs Spotify Premium)', widgets: ['spotify'], free: 'Free for you; needs a Premium account.',
          steps: ['Go to <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">developer.spotify.com/dashboard</a>, log in and click <b>Create app</b>.',
                  'Any name and description. For <b>Redirect URI</b> paste your web app address (copy it below). Tick <b>Web API</b>, agree, Save.',
                  'Open the app’s <b>Settings</b>: copy the <b>Client ID</b>, then <b>View client secret</b> and copy that too.',
                  'After saving here, open Other → Spotify → <b>Connect Spotify</b> (one-off).'] },
    ];

    var P = window.FD_PRIVACY || { version: '0', summary: [], full: '' };
    var FULL = [
        { id: 'welcome', title: 'Welcome', render: function () {
            // Run on a dashboard that's already set up: first, change what's there, or clear it and start again?
            if (connected() && !S.mode) return '<h1>This dashboard is already set up</h1>' +
                '<p class="lead">What would you like to do?</p>' +
                '<div class="card big"><h3>✏️ Change the existing set-up</h3><p>Go through each step with everything you’ve already filled in, and change what you like. Nothing is cleared.</p>' +
                    '<button class="btn" id="suAmend">Change the existing set-up</button></div>' +
                '<div class="card big"><h3>🧹 Clear all the settings and start again</h3><p>First, a full copy of your Google Sheet is saved in your Google Drive as a backup. Then the family, rewards, lists, notes and widget settings are cleared, ' +
                    'and you go through setup from the beginning. Your licence key and access code are kept, so the screen and phones stay connected.</p>' +
                    '<button class="btn" id="suWipe" style="background:#ef4444">Back up, clear everything and start again</button><p id="suWipeSt"></p></div>';
            return (S.mode === 'fresh' && S.backup ? '<div class="note ok">🧹 Cleared, ready to set up again. Your backup is <a href="' + esc(S.backup.url) + '" target="_blank" rel="noopener">' + esc(S.backup.name) + '</a> in your Google Drive.</div>' : '') +
                (connected() ? ((ADM || loadAdm()), '<div class="card"><p>This page is connected to ' + (ADM && String(ADM.familyName || '').trim() ? 'the <b>' + esc(String(ADM.familyName).trim()) + ' family</b> dashboard' : 'your family’s HouseRunner dashboard') + '. ' +
                    'Setting up a <b>different</b> family instead?</p><button class="btn ghost sm" id="suForget">Disconnect and start a new family</button></div>') : '') +
                (S.licKey ? '<div class="note ok">🔑 Your licence key <b class="mono">' + esc(S.licKey) + '</b> came with the link from your email. Setup fills it in for you – nothing to type.</div>' : '') +
                (phoneish() ? '<div class="note bad"><b>📱 This looks like a phone or tablet.</b> Setup needs a <b>computer</b> (Windows PC or Mac) – part of it is done on Google’s website, which doesn’t work properly on a phone. ' +
                    'Open your licence email on your computer and click the link there, or send this page to yourself: <button class="btn sm" id="suSend">Copy this page’s link</button></div>' : '') +
                '<h1>Let’s set up HouseRunner</h1>' +
                (connected() ? '' : '<p class="mute">Already have HouseRunner, and want this computer to manage it? <a href="../?connect">Connect this computer to your family</a> instead.</p>') +
                '<p class="lead">This page walks you through it one step at a time. It takes about 30 minutes. Press <b>Next</b> at the bottom of each page. ' +
                'You can stop at any point – this page remembers where you got to. Each step explains what it does when you get to it.</p>' +
                '<div class="note warn"><h3>What you need before you start</h3><ul class="need">' +
                    '<li><b>A Google (Gmail) account</b> – ideally the one your family calendar is in. No Google account yet? <a href="https://accounts.google.com/signup" target="_blank" rel="noopener">Create one free</a>, then come back here.</li>' +
                    '<li><b>This page open on a computer.</b></li>' +
                    '<li><b>Your phone</b> – you’ll put the <b>Family Admin</b> app on it. It’s important: if this website ever forgets your family, the app is how you connect it again (we’ll also email you a backup link).</li></ul>' +
                    '<p class="mute small">No licence key yet? That’s fine – you get a 14-day free trial and can add it later. No display yet? You can try the dashboard in another tab on this computer.</p></div>' +
                '<div class="note"><h3>🔐 Before you start: Google will ask for permissions</h3>' +
                    '<p>HouseRunner runs as a small program in a Google Sheet in <b>your</b> Google account, so Google asks you to allow it to use parts of that account – Sheets, Calendar, Tasks, and sending you an email. ' +
                    'Google shows a red “Google hasn’t verified this app” page on the way: that’s normal for your own private copy. When it lists the permissions, click <b>Select all</b> – HouseRunner needs every one. ' +
                    '<a href="../../help/#permissions" target="_blank" rel="noopener">Why each permission is needed ›</a></p>' +
                    '<p><b>Rather keep it away from your main Google account?</b> You can <a href="https://accounts.google.com/signup" target="_blank" rel="noopener">make a new Google account</a> just for HouseRunner, and do this whole setup signed in to that one. ' +
                    'The catch: the calendar and Google Tasks it shows are that account’s, not your main one’s – so share your family calendar with the new account (Google Calendar → Settings → Share with specific people), ' +
                    'and to add events or tasks from your phone’s own Google apps, add the new account on your phone too. HouseRunner’s own phone apps work either way.</p></div>' +
                '<div class="card big"><h3>How it works</h3>' +
                '<p>HouseRunner is standard software that runs on your display and your phones. Everything that belongs to your family – names, the calendar, ' +
                'the children’s points, notes and settings – is kept <b>in your own Google account</b>, in a Google Sheet that only you own.</p>' +
                '<p>The software reaches your Sheet with a <b>private access code</b> that setup creates for you. The code stays on your own display and phones and isn’t sent ' +
                'anywhere else, so your family’s information stays private – nobody else can see it.</p></div>' +
                '<div class="card big"><h3>What you’ll end up with</h3><ul>' +
                '<li>A touch dashboard: weather, traffic, trains, bins, calendar, points for the children, photos and more.</li>' +
                '<li>A Google Sheet that holds everything – yours, in your own Google account.</li>' +
                '<li>Two phone apps: <b>Family Dashboard</b> (everyone – the dashboard on a phone) and <b>Family Admin</b> (adults / admins – the settings).</li></ul></div>' +
                '<p class="mute">Stuck at any point? Every step has a <b>Help</b> link, or see the <a href="../../help/" target="_blank" rel="noopener">help centre</a>.</p>';
        }, wire: function () {
            if ($('suAmend')) $('suAmend').onclick = function () { S.mode = 'amend'; save(); render(); };
            if ($('suWipe')) $('suWipe').onclick = function () {
                if (!confirm('Clear all the settings and start again? A backup copy of your Google Sheet is saved in your Google Drive first.')) return;
                var b = this; b.disabled = true; $('suWipeSt').textContent = '⏳ Making the backup, then clearing… (up to a minute)';
                post({ action: 'resetForSetup' }).then(function (d) {
                    S.mode = 'fresh'; S.fam = null; ADM = null; FAM = null; S.backup = { url: d.backupUrl, name: d.backupName }; save();
                    $('suWipeSt').innerHTML = '<div class="status ok">✔ Cleared. The backup is <a href="' + esc(d.backupUrl) + '" target="_blank" rel="noopener">' + esc(d.backupName) + '</a> in your Google Drive.</div>';
                    setTimeout(render, 2500);
                }, function (e) { b.disabled = false; $('suWipeSt').innerHTML = okLine(false, e.message); });
            };
            if ($('suSend')) $('suSend').onclick = function () {
                var u = location.href.split('#')[0] + (S.licKey ? '#key=' + encodeURIComponent(S.licKey) : '');
                navigator.clipboard.writeText(u).then(function () { toast('Copied – paste it into an email or message to yourself'); }, function () { prompt('Copy this link:', u); });
            };
            if ($('suForget')) $('suForget').onclick = function () {
                if (!confirm('Disconnect this page from that dashboard and start setting up a new family? (The other dashboard isn’t changed.)')) return;
                try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); localStorage.removeItem('hr.famDraft'); } catch (e) { /* fine */ }
                if (window.HRInstall) HRInstall.reset();      // and any half-made automatic Sheet: a new family starts clean
                location.replace(location.pathname);
            };
        }, ready: function () { return !connected() || !!S.mode; }, blocked: 'Choose what to do first – change the existing set-up, or start again' },

        { id: 'privacy', title: 'Your privacy', render: function () {
            return '<h1>1. Your privacy</h1><p class="lead">Before you start: what the dashboard keeps about your family, and where. In short – everything stays in your own Google account.</p>' +
                '<div class="card big privacy"><h3>Privacy notice</h3><ul>' + P.summary.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>' +
                '<details><summary>Read the full privacy notice</summary><div class="pv-full">' + P.full + '</div></details></div>' +
                '<div class="card big"><label class="tick"><input type="checkbox" id="pvOk"' + (S.privacy === P.version ? ' checked' : '') + '> I have read and accept the privacy notice (version ' + esc(P.version) + ', ' + esc(P.updated || '') + ')</label></div>';
        }, wire: function () {
            if ($('pvOk')) $('pvOk').onchange = function () {
                S.privacy = $('pvOk').checked ? P.version : ''; save(); render();
                if (S.privacy) toast('Thanks – press Next at the bottom');
                if (S.privacy && connected()) post({ action: 'acceptPrivacy', version: P.version, who: 'setup app' }).catch(function () {});
            };
        }, ready: function () { return S.privacy === P.version; }, blocked: 'Tick the box to accept the privacy notice first' },

        { id: 'sheet', title: 'Make your Sheet & switch it on', render: function () {
            var tpl = CFG.templateId;
            if (connected()) return '<h1>Make your Google Sheet and switch it on</h1><div class="card big">' + okLine(true, 'Done – your Sheet is made and this page is connected to it.') + '<p>Press <b>Next</b>.</p></div>';
            return '<h1>Make your Google Sheet and switch it on</h1><p class="lead">This makes your family’s own Google Sheet from a blank template, in your Google account, and switches on the small program inside it so your screen and phones can reach it. ' +
                'Only you can see it. <span class="mute">(About 3 minutes – you do it all in the new tab.)</span></p>' +
                (tpl ? '<div class="card big">' + (S.copiedAt && !window.hrCopiedNow ? (S.copyGone
                    ? '<div class="note bad">🗑 <b>The copy you made on ' + esc(new Date(S.copiedAt).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) + ' doesn’t answer any more</b> – it looks as if it was deleted. Just carry on below to make a new one.</div>'
                    : '<div class="note bad" style="display:flex;gap:14px;align-items:flex-start"><span aria-hidden="true" style="flex:none;width:30px;height:30px;border-radius:50%;background:#ef4444;color:#fff;font:700 19px/30px Georgia,serif;text-align:center;margin-top:1px">i</span><div><b>You started a setup on this computer before</b> (a copy made on ' + esc(new Date(S.copiedAt).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) + '). Carrying on below makes a <b>new</b> Sheet and starts again. ' +
                        'Your earlier copy isn’t changed or deleted – it stays in your Google Drive. ' +
                        '<span class="mute">Meant to carry on with that one instead? Open it from <a href="https://drive.google.com/drive/search?q=HouseRunner" target="_blank" rel="noopener">Google Drive</a> and follow the step window from step 3 – or, if it’s already working, use <a href="../../?connect">Connect this computer to your family</a>.</span></div></div>') : '') +
                    '<ol class="howto">' + (window.HRFloat ? '<li>Click <button class="btn" id="floatStart">📌 Open the step window</button> – a small window that ' + (HRFloat.floats ? 'stays on top while you work in Google Sheets' : 'sits beside Google Sheets') + ' and walks you through every click, one at a time, with a short video of each. <b>Do this first</b> – it makes the Google part easy.</li>' : '') +
                    '<li>Click <a class="btn" id="copyGo" target="_blank" rel="noopener" href="https://docs.google.com/spreadsheets/d/' + encodeURIComponent(tpl) + '/copy">Make my copy</a> ' +
                        '<span class="mute">(it opens in a new tab)</span>. If Google asks you to sign in, use the Google account you want the dashboard in – the one with the family calendar.</li>' +
                      '<li>Google shows <b>“Copy document?”</b> – click the blue <b>Make a copy</b> button. <span class="mute">(If it mentions “Apps Script files”, that’s right – they come too.)</span>' +
                        '<img src="../../shared/brand/copy-document.png" alt="Google’s Copy document page, with the blue Make a copy button" class="step-pic"></li>' +
                      '<li><b>Then follow the step window</b>, one click at a time (about 3 minutes): you switch your Sheet on in Google’s Apps Script and allow it. ' +
                        'At the end a page says <b>✅ Published!</b> – click <b>▶ Back to HouseRunner setup</b>, and setup carries on here by itself.</li></ol>' +
                    allSteps() +
                    '<div class="status">⏳ Waiting for your Sheet – this page notices by itself and carries on. No need to press Next.</div>' +
                    whyPerms() +
                    helpLink('setup') + '</div>' +
                    '<details class="card"><summary>Stuck? Do it by hand</summary><p class="mute">No “Make my copy” page: make the Sheet by hand below. No menu, or publishing didn’t work: <button class="btn sm ghost" data-byhand>Publish it by hand instead</button></p>' + manual() + '</details>'
                  : '<div class="note">Whoever gave you this setup page hasn’t added a ready-made Sheet yet, so here’s the by-hand way (about 5 minutes). Then press <b>Next</b>.</div><div class="card big">' + manual() + '</div>');
            function manual() {
                return '<ol class="howto"><li>Open <a href="https://sheets.new" target="_blank" rel="noopener">sheets.new</a> and name the Sheet <b>HouseRunner</b>.</li>' +
                    '<li><b>Extensions → Apps Script</b>. Replace everything in <b>Code.gs</b> with the <b>loader</b> – a small file that fetches the latest program each time, so it keeps itself up to date:' + filesBox('Loader.gs', 'Loader.gs (goes in Code.gs)') + '</li>' +
                    '<li><b>+</b> → <b>HTML</b>, name it <b>Admin</b>, and replace its contents with:' + filesBox('Admin.html', 'Admin.html') + '</li>' +
                    '<li>⚙ <b>Project Settings</b> → tick <b>Show "appsscript.json"</b>; open it and replace it with:' + filesBox('appsscript-loader.json', 'appsscript.json') + '</li>' +
                    '<li>Save (<b>Ctrl+S</b>).</li></ol>';
            }
        } },

        { id: 'publish', title: 'Publish by hand (if needed)', render: function () {
            var perms = whyPerms();
            if (connected()) return '<h1>Publish it and connect</h1><div class="card big">' + okLine(true, 'Done – this page is connected to your HouseRunner Google Sheet.') + '<p>Press <b>Next</b>.</p>' +
                '<div id="connStatus"></div></div>' + packAndPair() + urlCard() + otherWay();
            return '<h1>Publish it and connect</h1><p class="lead">Already clicked <b>▶ Back to HouseRunner setup</b>? Setup carries on by itself. Otherwise: your Sheet comes with a small program inside it. “Publishing” switches it on, so your screen and phones can talk to your Sheet – ' +
                'using the private access code, and nothing else. You do it once, from a menu in your Sheet.</p>' +
                '<div class="card big"><h3>In the tab with your new Sheet</h3>' + allSteps(true) +
                helpLink('setup') + '<div id="connStatus"></div></div>' +
                urlCard() +
                '<details class="card"><summary>No menu, or it didn’t work? Publish it by hand instead</summary><ol class="howto">' +
                '<li>In the menu along the top of the Sheet, click <b>Extensions</b> → <b>Apps Script</b>. A new tab opens with some code in it. <span class="mute">You don’t need to change anything.</span></li>' +
                '<li>Top right, click the blue <b>Deploy</b> button → <b>New deployment</b>.</li>' +
                '<li>Next to <b>“Select type”</b>, click the ⚙ cog → <b>Web app</b>.</li>' +
                '<li>Under <b>Who has access</b>, choose <b>Anyone</b> <span class="mute">(not “Anyone with Google account”)</span>. Leave <b>Execute as</b> on <b>Me</b>. Click <b>Deploy</b> (and allow access, as above).</li>' +
                '<li>Google shows <b>“New deployment”</b> with a <b>Web app URL</b>. Click <b>Copy</b> under the URL.</li>' +
                '<li>Paste it in the box <b>“Your Web app URL”</b> on this page (Ctrl+V, or ⌘V on a Mac) and click <b>Connect</b>. ' +
                    '<span class="mute">Then go back to Apps Script and click <b>Done</b>.</span></li></ol>' +
                '<p class="mute">Don’t deploy again if it says “Deployment successfully updated” – that means it worked; just copy that URL.</p>' +
                '<details class="card"><summary>Deploy just spins, or Google keeps asking for permission?</summary><ol class="howto">' +
                '<li>This is nearly always because the browser is signed in to <b>more than one Google account</b>. Open a private window (Chrome: Ctrl+Shift+N, or ⌘+Shift+N on a Mac), ' +
                'sign in with <b>only</b> the account your Sheet is in, open the Sheet from <a href="https://drive.google.com" target="_blank" rel="noopener">drive.google.com</a> and do this step again there.</li>' +
                '<li>Use <b>Chrome</b> or <b>Edge</b>, and allow pop-ups if the browser asks – Google’s permission window is a pop-up.</li>' +
                '<li>In Apps Script, press <b>Save</b> (the 💾 icon) once before <b>Deploy</b>.</li>' +
                '<li>Still spinning? Make a fresh copy (step 1) and try again in the private window – a new copy usually deploys straight away.</li></ol></details>' +
                '</details>' + otherWay();
            /** The Web app URL box: always in view (not inside a folded section), and it keeps what you typed. */
            function urlCard() {
                return '<div class="card big" id="urlCard"><h3>Your Web app URL</h3><p class="mute">Only if you publish it by hand (below) – or if the <b>▶ Back to HouseRunner setup</b> button didn’t work. It ends in <b>/exec</b>.</p>' +
                    '<div class="row"><input id="url" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(S.urlDraft != null ? S.urlDraft : (S.url || '')) + '" spellcheck="false"><button class="btn" id="connect">Connect</button></div>' +
                    '<div class="row" style="margin-top:8px"><input id="code" placeholder="Access code (only if it asks – or use the link on your Sheet’s My ID tab)" value="' + esc(S.code || '') + '"></div><div id="connStatus2"></div></div>';
            }
            function packAndPair() {
                return (S.pairCode && window.FDPairSend ? '<div class="card big" id="pairCard" style="border-color:var(--acc)"><h3>📺 Connect your new screen</h3>' +
                    '<p>The display showing <b>' + esc(S.pairCode) + '</b> is waiting. Connect it to this family now?</p><button class="btn" id="pairSend">Connect the display</button><div id="pairStatus" class="mute"></div></div>' : '') +
                (S.pack ? '<div class="card big" id="packCard" style="border-color:var(--acc)"><h3>📦 Bring your family’s information across</h3>' +
                    '<p>This copies everything from your old Google account’s dashboard – people, points, tasks, lists, notes, settings and your licence – into this new one. ' +
                    'Your screen and phones then switch over by themselves.</p><button class="btn" id="packGo">Bring everything across</button><div id="packStatus" class="mute"></div></div>' : '');
            }
            function otherWay() {
                return '<details class="card"' + (S.needCode ? ' open' : '') + '><summary>Lost the URL, or it asks for an access code?</summary>' +
                    '<p class="mute">The URL: in Apps Script, <b>Deploy → Manage deployments</b>, and copy the <b>Web app URL</b> (it ends in /exec), then paste it in <b>Your Web app URL</b> on this page. ' +
                    'Or, in your Sheet, reload it and click <b>🏠 HouseRunner</b> and its first menu item.</p>' +
                    '<p class="mute">If it asks for an access code: open your Sheet’s <b>My ID</b> tab and click the private link there instead – it connects this page by itself.</p></details>';
            }
        }, wire: function () {
            var st2 = function (h) { var el = $('connStatus2') || $('connStatus'); if (el) el.innerHTML = h; };
            $('url').oninput = function () { S.urlDraft = this.value; save(); };
            $('code').oninput = function () { S.codeDraft = this.value; };
            $('connect').onclick = function () {
                var u = $('url').value.trim();
                if (/docs\.google\.com\/spreadsheets/.test(u)) { st2(okLine(false, 'That’s your Sheet’s address. The one needed here is the Web app URL from Apps Script → Deploy → Manage deployments – it starts https://script.google.com/macros/s/ and ends /exec')); return; }
                if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u) && !/^http:\/\/localhost/.test(u)) { st2(okLine(false, 'That doesn’t look like a web app address – it should start https://script.google.com/macros/s/ and end /exec')); return; }
                // Try the new address; only keep it once it answers – a failed one never replaces a working connection
                var was = { url: S.url, code: S.code, connected: S.connected }, typed = $('code').value.trim();
                S.url = u; if (typed) S.code = typed; S.connected = false;
                var b = this; b.disabled = true;
                connect(true).then(function (ok) {
                    b.disabled = false;
                    if (ok) { delete S.urlDraft; save(); st2(okLine(true, 'Connected to your HouseRunner Google Sheet – press Next.')); return; }
                    var why = $('connStatus') && $('connStatus').textContent.replace(/^\W*/, '');
                    S.url = was.url; S.code = was.code; S.connected = was.connected; S.urlDraft = u; save();
                    st2(okLine(false, 'Couldn’t connect to that address' + (was.connected ? ' – this page stays connected to your Sheet as before' : '') + '. ' + (why || 'Check it’s the Web app URL, and that “Who has access” is Anyone.') + ' Fix it in the box and press Connect again.'));
                });
            };
            if ($('pairSend')) $('pairSend').onclick = function () {
                var b = this; b.disabled = true;
                FDPairSend.send(S.pairCode, { url: S.url, code: S.code }).then(function () { $('pairStatus').innerHTML = okLine(true, 'Sent – the screen connects within a few seconds.'); S.pairCode = ''; save(); },
                    function (e) { b.disabled = false; $('pairStatus').innerHTML = okLine(false, e.message + ' (The code lasts 10 minutes after it’s sent; if the screen shows a new code, use Family Admin → More → Connect a display.)'); });
            };
            if ($('packGo')) $('packGo').onclick = function () {
                var b = this; b.disabled = true; $('packStatus').textContent = 'Copying everything… (up to a minute)';
                post({ action: 'importPack', pack: S.pack, from: S.packFrom }).then(function (d) {
                    if (d.code) { S.code = d.code; }          // the family's own access code comes across too
                    S.pack = ''; save();
                    $('packStatus').innerHTML = okLine(true, 'Everything is here.' + (d.note ? ' Note: ' + d.note : ' Your screen and phones will switch over within a few minutes.'));
                    toast('Moved ✅'); setTimeout(render, 2500);
                }, function (e) { b.disabled = false; $('packStatus').innerHTML = okLine(false, /Unknown action/.test(e.message) ? 'This new dashboard’s script is out of date – update it first (Updates step).' : e.message); });
            };
        }, ready: function () { return connected(); }, blocked: 'Not connected yet: paste the Web app URL in “Your Web app URL” and click Connect' },

        { id: 'licence', title: 'Your licence key', render: function () {
            if (!connected()) return '<h1>3. Your licence key</h1>' + needConnect();
            return '<h1>3. Your licence key</h1><p class="lead">Your key is in the email you got when you bought the dashboard. It starts <b>FD-</b>. <b>No key yet?</b> Just press <b>Next</b> – the dashboard works as a free trial for 14 days, and you can add the key later.</p>' +
                '<div class="card big" id="licCard"><div id="licStatus" class="status">Checking…</div>' +
                '<div id="licForm"><label>Licence key</label><div class="row"><input id="licKey" placeholder="FD-XXXXX-XXXXX-XXXXX-XXXXX" value="' + esc(S.licKey || '') + '" spellcheck="false" autocapitalize="characters" style="font-family:ui-monospace,Menlo,Consolas,monospace">' +
                '<button class="btn good" id="licGo">Check and save</button></div>' +
                '<p class="mute">By adding your key you agree to the <a href="../../licence.html" target="_blank" rel="noopener">licence agreement</a> – one short page.</p>' +
                '<p class="mute">Copy it from the email and paste it in (Ctrl+V), or type it – capitals or not, with or without the dashes.</p></div></div>' +
                '<details class="card"><summary>It says the key is “already in use”</summary><p>Each key works on one dashboard. If it was typed into an app that was connected to <b>someone else’s</b> dashboard, ' +
                'it went to theirs. Ask the person who sold you the licence to <b>release</b> it, then press <b>Check and save</b> again.</p></details>' +
                '<details class="card"><summary>No key yet?</summary><p>You can carry on without one: the dashboard works as a free trial for 14 days. Add the key later in System → Licence (on a computer or in the Family Admin app).</p></details>' + helpLink('licence');
        }, wire: function () {
            if (!connected()) return;
            var show = function (L) {
                var good = !L || !L.required || (L.ok && L.state !== 'trial');
                S.licOk = good; S.licTrial = !!(L && L.state === 'trial'); save(); renderSteps();
                if (!$('licStatus')) return;      // moved on (or this tab handed over) while it was checking
                $('licStatus').innerHTML = !L || !L.required ? okLine(true, 'Licence keys aren’t needed yet – press Next.')
                    : L.ok && L.state !== 'trial' ? okLine(true, L.message + (L.key ? ' (key …' + L.key + ')' : '') + ' – all done, press Next.')
                    : L.state === 'trial' ? '<div class="status">⏳ ' + esc(L.message) + '</div>' : okLine(false, L.message);
                $('licForm').style.display = good ? 'none' : '';
            };
            licenceNow().then(function (d) {
                show(d.licence);
                // Key from the order email's link: check and save it by itself.
                // A key from the email link just clicked is checked by itself; one remembered from an earlier visit waits for "Check and save"
                if (S.licKey && window.hrKeyFromLink && $('licGo') && d.licence && d.licence.required && (!d.licence.ok || d.licence.state === 'trial')) $('licGo').onclick();
                else if (S.licKey && $('licStatus') && !$('licStatus').innerHTML) $('licStatus').innerHTML = '<div class="note">🔑 A licence key from earlier is filled in. Click <b>Check and save</b> to use it here – or just press <b>Next</b> to carry on with the 14-day free trial.</div>';
            }, function (e) { if ($('licStatus')) $('licStatus').innerHTML = okLine(false, /Unknown action/.test(e.message) ? 'Your Google script needs updating first – see the Updates step.' : e.message); });
            $('licGo').onclick = function () {
                var k = $('licKey').value.trim(); if (!k) { toast('Paste your key in first', true); return; }
                $('licStatus').innerHTML = '<div class="status">Checking your key with the licence server…</div>'; $('licGo').disabled = true;
                post({ action: 'setLicence', key: k }).then(function (d) { LICP = Promise.resolve(d); $('licGo').disabled = false; S.licensed = true; S.licKey = ''; save(); show(d.licence); toast('Licence saved ✅'); },
                    function (e) { $('licGo').disabled = false; S.licKey = ''; save(); $('licStatus').innerHTML = okLine(false, e.message) + (/in use|another/i.test(e.message) ? '<p class="mute small">Moving it from another dashboard? Free it up there first (on that dashboard: houserunner.app → System → Licence → Free up my licence key), or <a href="../../help/#licence" target="_blank" rel="noopener">see Help</a>. Or press <b>Next</b> to use the free trial for now.</p>' : ''); });
            };
        } },

        { id: 'family', title: 'Your family', render: function () {
            if (!connected()) return '<h1>4. Your family</h1>' + needConnect();
            if (!ADM) { loadAdm(); return '<h1>4. Your family</h1><div class="card" id="admLoad"><div class="status">Reading your Sheet…</div></div>'; }
            // A family typed in but not yet saved survives a reload (kept on this computer until Save)
            if (!FAM) { try { var dr = JSON.parse(localStorage.getItem('hr.famDraft') || 'null'); if (dr && dr.api === S.url && dr.fam && dr.fam.people) FAM = dr.fam; } catch (x) { /* fine */ } }
            if (!FAM) FAM = { name: ADM.familyName || '', people: ((ADM.family || {}).people || []).map(function (p) { return { name: p.name, was: p.name, colour: p.colour, rewards: !!p.points }; }) };
            return '<h1>4. Your family</h1>' +
                '<p class="lead">Who’s in the family. Each person has a colour of their own, and you tick <b>⭐ Rewards</b> for anyone who takes part in the reward system (usually the children). ' +
                    'You can change all of this later at houserunner.app → Family. <span class="mute">(About 5 minutes.)</span></p>' +
                '<div class="card big"><h3>Your family’s name</h3><p class="mute">Shown on the Home page – e.g. “Smith” for “The Smith family”.</p>' +
                    '<input id="fwName" maxlength="30" placeholder="e.g. Smith" value="' + esc(FAM.name) + '"></div>' +
                '<div class="card big"><h3>Where you live and location settings</h3><p class="mute">Your country sets the public holidays, map searches and units, and which widgets work there – a few (bin days from your council, trains, buses) are UK-only.</p>' +
                    '<div class="grid2"><div><label>Country</label>' + FD_countrySelect('fwCountry', S.country || instV('Country') || FD_guessCountry()) + '</div>' +
                    '<div><label>Time zone</label>' + FD_tzSelect('fwTz', S.tz || (instV('TimeZone') !== 'Europe/London' && instV('TimeZone')) || (Intl.DateTimeFormat().resolvedOptions() || {}).timeZone || 'Europe/London') + '</div></div>' +
                    '<div class="grid2"><div><label>Weeks start on</label>' + FD_weekSelect('fwWeek', S.week || (instV('Country') ? instV('WeekStart') : FD_localeFor(FD_guessCountry()).WeekStart)) + '</div>' +
                    '<div><label>How dates are written</label>' + FD_orderSelect('fwOrder', S.order || (instV('Country') ? instV('DateOrder') : FD_localeFor(FD_guessCountry()).DateOrder)) + '</div></div>' +
                    '<p class="mute">Filled in from your country – change them if you like.</p>' +
                    '<label for="home">Home address or postcode <span class="req" style="color:var(--warn,#f5a623);font-weight:700">– needed</span></label><p class="mute">Used for the weather, traffic, the nearest bus stop, bin days and the flights map. Just the postcode, or your town, is enough. It stays in your own Google Sheet.</p>' +
                    '<input id="home" value="' + esc(S.home || ((ADM.install || []).filter(function (f) { return f.k === 'HomeAddress'; })[0] || {}).value || '') + '" placeholder="e.g. London, SW1A 0AA"></div>' +
                '<div class="card big"><h3>Everyone in the family</h3><div id="fwRows">' + FAM.people.map(famRow).join('') + '</div>' +
                    (FAM.people.length < 10 ? '<button class="btn sm" id="fwAdd">+ Add a person</button>' : '<p class="mute">That’s the most (10).</p>') +
                    '<p class="mute">Up to 10 people. Ticking ⭐ Rewards gives them points for Reward Tasks and Daily To-Dos, and their own Child’s Rewards widget to put on a screen. ' +
                    'Grouping people for the calendar – “the children”, “Adam &amp; Eve” – is the next step.</p>' +
                    '<div class="row" style="margin-top:14px"><button class="btn good" id="fwSave">Save the family</button></div>' +
                    '<p class="mute small">Saving can take up to half a minute.</p><div id="famStatus"></div></div>';
            function famRow(p, i) {
                return '<div class="fw-row"><input type="color" data-fc="' + i + '" value="' + esc(p.colour || '#3fa9f5') + '" title="Their colour">' +
                    '<input data-fn="' + i + '" maxlength="10" value="' + esc(p.name) + '" placeholder="Name" autocomplete="off">' +
                    '<button type="button" class="ptb' + (p.rewards ? ' on' : '') + '" data-fr="' + i + '">⭐ Rewards</button>' +
                    '<button type="button" class="x" data-fx="' + i + '" title="Remove">✕</button></div>';
            }
        }, wire: function () {
            if (!connected() || !ADM || !FAM) return;
            var PAL = ['#3fa9f5', '#f5a623', '#7ed321', '#a855f7', '#f472b6', '#22d3ee', '#facc15', '#fb7185', '#34d399', '#c084fc'];
            var draft = function () { try { localStorage.setItem('hr.famDraft', JSON.stringify({ api: S.url, fam: FAM })); } catch (x) { /* fine */ } };
            $('fwName').oninput = function () { FAM.name = this.value; draft(); };
            $('fwRows').addEventListener('input', function () { setTimeout(draft, 0); });
            $('fwRows').addEventListener('click', function () { setTimeout(draft, 0); });
            // Typed-in settings are kept as you go, so adding or removing a person (which redraws the page) never loses them
            var keep = function () { S.home = $('home').value; S.country = $('fwCountry').value; S.tz = $('fwTz').value; S.week = $('fwWeek').value; S.order = $('fwOrder').value; save(); };
            $('home').oninput = keep; ['fwTz', 'fwWeek', 'fwOrder'].forEach(function (id) { $(id).addEventListener('change', keep); });
            $('fwCountry').onchange = function () { var c = FD_COUNTRIES.filter(function (x) { return x[0] === $('fwCountry').value; })[0]; if (c) $('fwTz').value = c[3]; var lc = FD_localeFor($('fwCountry').value); $('fwWeek').value = lc.WeekStart; $('fwOrder').value = lc.DateOrder;  keep(); };
            $('fwRows').oninput = function (e) { var t = e.target, k;
                if ((k = t.getAttribute('data-fn')) !== null) FAM.people[+k].name = t.value; else if ((k = t.getAttribute('data-fc')) !== null) FAM.people[+k].colour = t.value; };
            $('fwRows').onclick = function (e) { var t;
                if ((t = e.target.closest('[data-fr]'))) { var p = FAM.people[+t.getAttribute('data-fr')]; p.rewards = !p.rewards; t.classList.toggle('on', p.rewards); }
                else if ((t = e.target.closest('[data-fx]'))) { var q = FAM.people[+t.getAttribute('data-fx')];
                    if (q.was && !confirm('Take ' + (q.name || 'this person') + ' out of the family?' + (q.rewards ? ' Their points are kept.' : ''))) return;
                    keep(); FAM.people.splice(+t.getAttribute('data-fx'), 1); render(); } };
            if ($('fwAdd')) $('fwAdd').onclick = function () {
                var used = FAM.people.map(function (p) { return p.colour; }), c = PAL.filter(function (x) { return used.indexOf(x) < 0; })[0] || PAL[FAM.people.length % PAL.length];
                keep(); FAM.people.push({ name: '', colour: c, rewards: false }); try { localStorage.setItem('hr.famDraft', JSON.stringify({ api: S.url, fam: FAM })); } catch (x) { /* fine */ } render();
                var ins = document.querySelectorAll('[data-fn]'); if (ins.length) ins[ins.length - 1].focus();
            };
            $('fwSave').onclick = function () {
                var home = $('home').value.trim(), list = FAM.people.filter(function (p) { return p.name.trim(); });
                if (!list.length) { $('famStatus').innerHTML = okLine(false, 'Add at least one person'); var f1 = document.querySelector('[data-fn]'); if (f1) f1.focus(); return; }
                var seen = {}, dup = ''; list.forEach(function (p) { var k = p.name.trim().toLowerCase(); if (seen[k] && !dup) dup = p.name.trim(); seen[k] = 1; });
                if (dup) { $('famStatus').innerHTML = okLine(false, 'Two people are called “' + esc(dup) + '” – give one a different name (a surname initial is fine)'); return; }
                if (!home) { $('famStatus').innerHTML = okLine(false, 'Add your home address or postcode – just the postcode or your town is enough'); $('home').focus(); return; }
                var b = this; S.home = home; save();
                b.disabled = true; b.textContent = '⏳ Saving…';
                $('famStatus').innerHTML = '<div class="status">⏳ Saving the family to your Sheet in the background – <b>you can press Next</b> and carry on. It takes up to half a minute.</div>';
                var ctry = $('fwCountry').value, cinfo = FD_COUNTRIES.filter(function (x) { return x[0] === ctry; })[0];
                S.country = ctry; S.tz = $('fwTz').value; S.week = $('fwWeek').value; S.order = $('fwOrder').value; S.familySaving = true; save(); renderSteps();
                var here = function () { return STEPS[S.step] && STEPS[S.step].id === 'family'; };
                var vals = { HomeAddress: home, Country: ctry, TimeZone: S.tz, WeekStart: S.week, DateOrder: S.order, Currency: cinfo ? cinfo[2].trim() : '£' };
                var fname = $('fwName') ? $('fwName').value.trim() : (FAM && FAM.name) || '';
                // Newer Sheets take the settings and the people in one request (and read the Sheet back once)
                var oneGo = String(S.scriptVersion || '').split('.').map(Number).reduce(function (n, x) { return n * 1000 + (x || 0); }, 0) >= 2026011140;
                (oneGo ? post({ action: 'saveFamilyPeople', people: list, familyName: fname, install: vals })
                    : post({ action: 'saveInstall', values: vals }).then(function () { return post({ action: 'saveFamilyPeople', people: list, familyName: fname }); })).then(function (d) {
                    ADM = d; FAM = null; S.familyDone = true; S.familySaving = false; try { localStorage.removeItem('hr.famDraft'); } catch (x) { /* fine */ } var tt0 = $('toast'); if (tt0) { clearTimeout(toast.h); tt0.className = 'toast'; } save();
                    if (!here()) { toast('✅ Your family is saved'); render(); return; }      // moved on meanwhile: the calendar step (if open) was waiting for it
                    render();
                    $('famStatus').innerHTML = okLine(true, (STEPS === NEW ? 'Saved – press Next.' : 'Saved. Press Next to set up the calendar.'));
                    var pc = ctry === 'GB' && /\b([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\b/i.exec(home);     // bin days: can this council be read automatically?
                    if (pc) get('binCouncil', { postcode: pc[1] }).then(function (x) {
                        if (x.automatic && $('famStatus')) $('famStatus').insertAdjacentHTML('beforeend', okLine(true, 'Good news for bin days: ' + x.message + ' – add the Bins widget at houserunner.app → Screens whenever you like.'));
                    }, function () { /* older Google script – the Check step will say */ });
                }).catch(function (e) {
                    S.familySaving = false; save();
                    if (!here()) { toast('Your family didn’t save: ' + e.message + ' – go back to “Your family” and press Save again', true); render(); return; }
                    b.disabled = false; b.textContent = 'Save the family'; $('famStatus').innerHTML = okLine(false, e.message);
                });
            };
        } },
        { id: 'calendar', title: 'Your calendar', render: function () {
            if (!connected()) return '<h1>5. Your calendar</h1>' + needConnect();
            loadAdm();
            if (S.familySaving) {
                clearInterval(render.famT); var t0 = render.famT0 || (render.famT0 = Date.now());
                render.famT = setInterval(function () { var e = $('famSecs'); if (!e || !S.familySaving) { clearInterval(render.famT); return; } e.textContent = Math.round((Date.now() - t0) / 1000) + 's'; }, 1000);
                return '<h1>5. Your calendar</h1><div class="card" id="famWait"><div class="status">⏳ Your family is still saving to your Sheet – the calendar uses it, so this opens by itself as soon as it’s saved. <span class="mute">(<span id="famSecs">0s</span>)</span></div>' +
                    '<p class="mute small">Google Sheets usually takes 5–20 seconds. Please don’t refresh the page – that can lose the save.</p></div>';
            }
            render.famT0 = 0;
            if (!ADM) return '<h1>5. Your calendar</h1><div class="card" id="admLoad"><div class="status">Reading your Sheet…</div></div>';
            return '<h1>5. Your calendar</h1>' +
                '<p class="lead">How the dashboard colours your Google Calendar. Every event goes in a <b>category</b> – a group of people (Family is everyone), a person, or a general one like Holiday – ' +
                    'and each category has one of Google Calendar’s colours, so events you add in Google Calendar land in the right place. This is the same as houserunner.app → Screens → your calendar page. ' +
                    '<span class="mute">(About 5 minutes.)</span></p>' +
                '<div id="calBox" class="cs-box"></div>';
        }, wire: function () {
            if (!connected() || !ADM || !window.FDCalSetup || !$('calBox')) return;
            var cal = (ADM.pages || []).filter(function (p) { return p.type === 'calendar'; })[0];
            window.FD = window.FD || { post: function (b) { return post(b); } };
            var hooks = { data: function () { return ADM; }, toast: function (m, bad) { toast(m, bad); },
                act: function (b, msg) {
                    return post(b).then(function (d) { if (d && d.calSetup) ADM = d; S.calDone = true; save(); if (msg) toast(msg); draw(); return d; },
                        function (e) { toast(e.message, true); });
                } };
            var draw = function () { window.FDCalSetup.render($('calBox'), cal ? cal.id : '', hooks); renderSteps(); };
            window.hrCalTouched = false; $('calBox').addEventListener('input', function () { window.hrCalTouched = true; }); $('calBox').addEventListener('change', function () { window.hrCalTouched = true; });
            draw();
        } },
        { id: 'devices', title: 'Connect a display', render: function () {
            if (!connected()) return '<h1>6. Connect a display</h1>' + needConnect();
            var dev = ({ pc: 1, pi: 1, tab: 1, here: 1 })[S.dev] ? S.dev : 'pc';
            var tab = function (k, t) { return '<button data-dev="' + k + '" class="' + (dev === k ? 'on' : '') + '">' + t + '</button>'; };
            var codeBox = function (what) {
                return '<li>The ' + what + ' shows <b>“Connect this display”</b> and a code like <b>K7Q2-M9XD</b>. Type that code here and click <b>Connect</b>:' +
                    '<div class="row" style="margin-top:8px"><input id="tabCode" placeholder="e.g. K7Q2-M9XD" autocapitalize="characters" spellcheck="false" style="max-width:16rem"><button class="btn" id="tabGo">Connect</button></div><div id="tabStatus" class="mute"></div>' +
                    'It shows your dashboard within a few seconds and remembers it.</li>';
            };
            var pasteLink = '<details class="card"><summary>Or use the private dashboard link instead of a code</summary><p class="mute">If the screen says “Connect this display”, you can paste this link there instead.</p>' + copyBox('scr', 'Your screen link', screenUrl(), 3) + '</details>';
            var body = dev === 'pc' ? '<div class="card big"><h3>On a Corsair XENEON EDGE (running Windows)</h3><p class="mute">The Corsair XENEON EDGE plugs into your Windows PC as a second screen. A small start file opens the dashboard full screen on it.</p>' + '<ol class="howto"><li>Click <button class="btn" id="bat">Download my start file</button>. It’s a small zip file: unzip it and put the folder somewhere permanent, such as <b>Documents</b>. Doing this on a different computer? Copy the zip file to the PC the Corsair XENEON EDGE is plugged into (a USB stick, or email it to yourself).</li>' +
                    '<li>In the folder, double-click <b>Start HouseRunner</b>. It asks once whether to start automatically with the PC, then opens the dashboard full screen on the Corsair XENEON EDGE, already connected.</li>' +
                    '<li>If Windows says "Windows protected your PC": <b>More info → Run anyway</b>. Close the dashboard with <b>Alt+F4</b>.</li></ol>' +
                    '<details><summary>Or connect by pasting</summary><p class="mute">If the screen says "Connect this display", copy this link and paste it there:</p>' + copyBox('scr2', 'Your dashboard link', screenUrl(), 3) + '</details></div>'
                : dev === 'pi' ? '<div class="card big"><h3>On a Raspberry Pi</h3><p class="mute">The Corsair XENEON EDGE plugged into a Raspberry Pi, which runs the dashboard on its own – no PC needed.</p><ol class="howto">' +
                    '<li>A ready-made Pi: plug in the screen, the internet and the power, and skip to the next step. Making your own: follow the steps at <a href="' + esc(appsBase) + 'pi/" target="_blank" rel="noopener"><b>houserunner.app/pi</b></a> – put Raspberry Pi OS on the card, then type one line in the Pi’s <b>Terminal</b> (it restarts the Pi by itself at the end):<code class="cmd">curl -sL houserunner.app/pi.sh | bash</code>It then starts the dashboard full screen by itself every time the Pi switches on.</li>' +
                    codeBox('screen') + '</ol></div>' + pasteLink
                : dev === 'tab' ? '<div class="card big"><h3>A tablet</h3><p class="mute">An Android or Amazon Fire tablet – on the wall or the kitchen worktop.</p><ol class="howto">' +
                    '<li>On the tablet, install <b>Fully Kiosk Browser</b> (Google Play, or the Amazon Appstore on a Fire tablet).</li>' +
                    '<li>Open it. Where it asks for a <b>Start URL</b> (or in its Settings → Web Content Settings → Start URL), type this short address:' +
                    '<div class="bigaddr">' + esc(appsBase.replace(/^https:\/\//, '') + 'dashboard') + '</div>' +
                    '<span class="mute">Or scan this with the tablet’s camera – it’s the same short address:</span>' + qr(appsBase + 'dashboard/') + '</li>' +
                    codeBox('tablet') +
                    '<li>In Fully Kiosk’s settings, turn on <b>Keep Screen On</b> and, if you like, <b>Kiosk Mode</b>.</li></ol></div>' + pasteLink
                : '<div class="card big"><h3>In a browser on this computer</h3><p>No screen to connect yet, or just want to try it? Open the dashboard in a new tab here – it’s what the screen will show, already connected.</p>' +
                    '<a class="btn" href="' + esc(screenUrl()) + '" target="_blank" rel="noopener">Open the dashboard in a new tab</a>' +
                    '<p class="mute">Press <b>F11</b> for full screen, and F11 again to come back. Make the window wide and short to see it like the Corsair XENEON EDGE. When you get your screen, come back to this step, or use the Family Admin app → More → Connect a display.</p></div>';
            return '<h1>6. Connect a display</h1><p class="lead">The display is what shows the dashboard – the Corsair XENEON EDGE, a tablet, or a browser. Choose yours below. ' +
                    'These links are <b>private</b>: they point at your Sheet and contain your access code, so only use them on your own devices. <span class="mute">(About 5 minutes.)</span></p>' +
                '<div class="tabs" id="devTabs">' + tab('pc', 'Corsair XENEON EDGE (running Windows)') + tab('pi', 'Raspberry Pi') + tab('tab', 'Tablet') + tab('here', 'PC browser') + '</div>' + body + helpLink('connect');
        }, wire: function () {
            if (!connected()) return;
            if ($('tabGo')) $('tabGo').onclick = function () {
                var b = this; b.disabled = true; $('tabStatus').textContent = 'Sending…';
                FDPairSend.send($('tabCode').value, { url: S.url, code: S.code }).then(function () { $('tabStatus').innerHTML = okLine(true, 'Sent – the screen connects within a few seconds.'); b.disabled = false; },
                    function (e) { b.disabled = false; $('tabStatus').innerHTML = okLine(false, e.message); });
            };
            $('devTabs').onclick = function (e) { var b = e.target.closest('[data-dev]'); if (b) { S.dev = b.getAttribute('data-dev'); save(); render(); } };
            if ($('bat')) $('bat').onclick = function () { downloadZip('HouseRunner for Windows.zip', [['HouseRunner/Start HouseRunner.bat', batFile(screenUrl())], ['HouseRunner/READ ME.txt', readMe()]]); };
        } },
        { id: 'phones', title: 'Connect your phones', render: function () {
            if (!connected()) return '<h1>7. Connect your phones</h1>' + needConnect();
            var app = S.papp === 'dashboard' || S.papp === 'calendar' ? 'dashboard' : 'admin', os = S.pos === 'android' ? 'android' : 'iphone';
            var tab = function (attr, k, cur, t) { return '<button ' + attr + '="' + k + '" class="' + (cur === k ? 'on' : '') + '">' + t + '</button>'; };
            var A = app === 'admin'
                ? { ico: '⚙', name: 'Family Admin', who: 'for adults / admins', what: 'The app for whoever runs the dashboard: add notes, lists and reminders, change the widgets’ everyday settings, and look after the screen and the licence. ' +
                    'If you use the reward system, it’s also where points are given and taken away and tasks ticked off. Put it on the phone of each person who looks after the dashboard.' }
                : { ico: '▦', name: 'Family Dashboard', who: 'for everyone', what: 'The dashboard itself on a phone: the calendar (it opens on it – add events there), the children’s cards and every widget, one under another. Put it on everyone’s phone – the children’s too, if they have one. It can’t change settings, and phones don’t count as displays on your licence.' };
            return '<h1>7. Connect your phones</h1><p class="lead">There are two phone apps – choose one below and set it up on the phones that need it, then do the same for the other. <span class="mute">(About 5 minutes.)</span></p>' +
                '<div class="note warn"><p><b>Do put Family Admin on your own phone.</b> If houserunner.app website on your computer ever forgets your family, it shows a code – and Family Admin is how you connect it again. ' +
                    'If a device ever forgets your family: the first tab of your Google Sheet, <b>My ID</b>, has a link that connects it again (it’s also been emailed to your Google account – “Your HouseRunner links”).</p></div>' +
                '<div class="tabs" id="appTabs">' + tab('data-papp', 'admin', app, '⚙ Family Admin (adults / admins)') + tab('data-papp', 'dashboard', app, '▦ Family Dashboard (everyone)') + '</div>' +
                '<div class="card big"><h3>' + A.ico + ' ' + A.name + ' <span class="mute">– ' + A.who + '</span></h3><p>' + A.what + '</p>' +
                    '<ol class="howto"><li><b>Scan this code</b> with the phone’s camera and tap the link that appears. It opens ' + A.name + ', already connected to your family – the code holds your family’s private link.' +
                    qr(linkFor(app)) +
                    '<details><summary>No camera, or scanning doesn’t work?</summary>' + copyBox('lnk', A.name + ' link', linkFor(app), 3) + '<p class="mute">Send yourself this link (e.g. in a message) and open it on the phone.</p></details></li>' +
                    '<li><b>Install it and add it to the home screen.</b> It doesn’t come from the App Store or Google Play – you add it from the page that opened:' +
                    '<div class="tabs" id="osTabs">' + tab('data-pos', 'iphone', os, 'iPhone') + tab('data-pos', 'android', os, 'Android') + '</div>' +
                    (os === 'iphone' ? '<ol class="howto"><li>It needs to be open in <b>Safari</b> – if it opened somewhere else, tap “Open in Safari” (or the compass).</li>' +
                        '<li>Tap the <b>Share</b> button – the square with an arrow – at the bottom of the screen.</li><li>Scroll down, tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>' +
                        '<li>From now on, open it from the new <b>' + A.name + '</b> icon on your home screen.</li></ol>'
                      : '<ol class="howto"><li>It needs to be open in <b>Chrome</b>.</li><li>Tap <b>Install</b> if it offers it – or tap the <b>⋮</b> menu (top right) and choose <b>Install app</b> or <b>Add to Home screen</b>.</li>' +
                        '<li>Tap <b>Install</b> to confirm.</li><li>From now on, open it from the new <b>' + A.name + '</b> icon on your home screen.</li></ol>') + '</li>' +
                    '<li>Already had the app on this phone? Open it – if it asks you to connect, scan the code again or paste the link.</li></ol></div>' + helpLink('connect');
        }, wire: function () {
            if (!connected()) return;
            $('appTabs').onclick = function (e) { var b = e.target.closest('[data-papp]'); if (b) { S.papp = b.getAttribute('data-papp'); save(); render(); } };
            $('osTabs').onclick = function (e) { var b = e.target.closest('[data-pos]'); if (b) { S.pos = b.getAttribute('data-pos'); save(); render(); } };
        } },

        { id: 'keys', title: 'Free API keys', render: function () {
            if (!connected()) return '<h1>8. Free keys for live data</h1>' + needConnect();
            S.keys = S.keys || {}; S.skip = S.skip || {};
            // Outside the UK, the UK-only services (trains, buses) are skipped – their widgets wouldn't work
            if (S.country && S.country !== 'GB') KEYS.forEach(function (x) { if (x.uk && !S.keys[x.k] && !S.skip[x.k]) { S.skip[x.k] = 1; showWidgets(x.widgets, false).catch(function () {}); } });
            return '<h1>8. Free keys for live data</h1><p class="lead">Some widgets show live information from other services – train times, bus times, traffic. They fetch it through an <b>API</b>: ' +
                'a way for one computer system to ask another for information. Each service wants to know who’s asking, so you make a free account with it and it gives you a <b>key</b> ' +
                '(a bit like a licence) to paste in here. They’re all free. Skip any you don’t want – that widget is just hidden.</p>' +
                '<p class="mute">Weather, bins, news, flights, quotes and photos need no key at all.</p>' +
                keysHtml();
            function keysHtml() {
                var n = KEYS.length, at = Math.max(0, Math.min(n, +S.kstep || 0));
                var bar = '<div class="kprog">' + KEYS.map(function (x, i) {
                    var st = S.keys[x.k] ? 'done' : S.skip[x.k] ? 'skipped' : '';
                    return '<button type="button" class="kp-i ' + st + (i === at ? ' on' : '') + '" data-kgo="' + i + '"><span>' + (st === 'done' ? '✔' : st === 'skipped' ? '–' : i + 1) + '</span>' + esc(x.name) + '</button>';
                }).join('<i class="kp-sep"></i>') + '</div>';
                if (at >= n) {
                    var got = KEYS.filter(function (x) { return S.keys[x.k]; }), sk = KEYS.filter(function (x) { return S.skip[x.k]; });
                    return bar + '<div class="card big"><h3>✔ That’s all the services</h3>' +
                        '<p>' + (got.length ? 'Added: <b>' + got.map(function (x) { return esc(x.name); }).join(', ') + '</b>. ' : '') + (sk.length ? 'Skipped (their widgets are hidden): ' + sk.map(function (x) { return esc(x.name); }).join(', ') + '. ' : '') +
                        'You can add or change any of them later at houserunner.app → System → External data (API) keys.</p>' +
                        '<div class="row"><button class="btn ghost" data-kgo="' + (n - 1) + '">← Back to ' + esc(KEYS[n - 1].name) + '</button></div><p class="mute">Press <b>Next</b> at the bottom to carry on.</p></div>';
                }
                var x = KEYS[at], done = S.keys[x.k], skipped = S.skip[x.k];
                return bar + '<div class="card big key' + (done ? ' done' : skipped ? ' skipped' : '') + '">' +
                    '<div class="khead"><span class="kcount">' + (at + 1) + ' of ' + n + '</span><h3>' + esc(x.name) + '</h3><span class="kstate">' + (done ? '✔ saved' : skipped ? 'skipped' : '') + '</span></div>' +
                    '<p><b>For:</b> ' + esc(x.need) + '</p>' +
                    '<ol class="howto">' + x.steps.map(function (st) { return '<li>' + st + '</li>'; }).join('') + '</ol>' +
                    (x.k === 'SpotifyClientId' ? copyBox('redir' + at, 'Your Redirect URI', S.url, 2) : '') +
                    '<p class="mute">' + esc(x.free) + '</p>' +
                    '<div class="row"><input data-key="' + x.k + '" placeholder="' + (x.k2 ? (x.k === 'TransportApiId' ? 'Application ID' : 'Client ID') : 'Paste the key') + '" value="' + esc(S.keys[x.k] || '') + '" spellcheck="false">' +
                    (x.k2 ? '<input data-key="' + x.k2 + '" placeholder="' + (x.k2 === 'TransportApiKey' ? 'Key' : 'Client secret') + '" value="' + esc(S.keys[x.k2] || '') + '" spellcheck="false">' : '') + '</div>' +
                    '<div class="kmsg" id="kmsg"></div>' +
                    '<div class="row knav">' + (at ? '<button class="btn ghost" data-kgo="' + (at - 1) + '">← ' + esc(KEYS[at - 1].name) + '</button>' : '<span></span>') +
                    '<span class="kgrow"></span><button class="btn ghost" id="kSkip">Skip – hide this widget</button><button class="btn good" id="kSave">Save and continue →</button></div></div>';
            }
        }, wire: function () {
            if (!connected()) return;
            var n = KEYS.length, at = Math.max(0, Math.min(n, +S.kstep || 0)), x = KEYS[at];
            var go = function (i) { S.kstep = i; save(); render(); };
            $('page').querySelectorAll('[data-kgo]').forEach(function (b) { b.onclick = function () { go(+b.getAttribute('data-kgo')); }; });
            if (!x) return;
            $('kSave').onclick = function () {
                var vals = {}, b = this;
                $('page').querySelectorAll('[data-key]').forEach(function (i) { vals[i.getAttribute('data-key')] = i.value.trim(); });
                if (!vals[x.k] || (x.k2 && !vals[x.k2])) { $('kmsg').innerHTML = okLine(false, 'Paste the key' + (x.k2 ? 's' : '') + ' first – or press Skip if you don’t want ' + x.name); return; }
                b.disabled = true; b.textContent = 'Saving…';
                post({ action: 'saveInstall', values: vals }).then(function () {
                    Object.keys(vals).forEach(function (k) { S.keys[k] = vals[k]; });
                    delete S.skip[x.k]; save();
                    return showWidgets(x.widgets, true);
                }).then(function () { toast(x.name + ' saved'); go(at + 1); })
                  .catch(function (e) { b.disabled = false; b.textContent = 'Save and continue →'; $('kmsg').innerHTML = okLine(false, e.message); });
            };
            $('kSkip').onclick = function () {
                S.skip[x.k] = 1; save();
                showWidgets(x.widgets, false).then(function () { toast(x.name + ' skipped – its widget is hidden'); }, function (e) { toast(e.message, true); });
                go(at + 1);
            };
        } },
        { id: 'check', title: 'Check everything', render: function () {
            if (!connected()) return '<h1>9. Check everything</h1>' + needConnect();
            return '<h1>9. Check everything</h1><p class="lead">Two last checks: that every widget can fetch its live data, and that your software is up to date.</p>' +
                '<div class="card big"><h3>1. The widgets</h3><p class="mute">This asks your Sheet to fetch every widget’s live data and reports anything that needs attention.</p>' +
                '<button class="btn" id="runCheck">Run the check</button><div id="checkOut"></div></div>' +
                '<h2 style="margin-top:28px">2. Software updates</h2>' + updatesHtml();
            function updatesHtml() {
            var mine = S.scriptVersion || '', newest = LATEST && LATEST.script;
            var behind = mine && newest && newer(newest, mine);
            return '<div class="card big"><h3>Screen and phone apps</h3><p>These update themselves. The screen checks every 10 minutes and updates when nobody is using it; the phone apps pick it up the next time they’re opened.</p></div>' +
                '<div class="card big"><h3>Your Google script</h3>' + (!connected() ? needConnect() :
                    (behind ? '<div class="note bad">An update is available: version <b>' + esc(newest) + '</b> (you have ' + esc(mine) + ').</div>' +
                        (LATEST.notes ? '<ul>' + LATEST.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>' : '') +
                        '<p><button class="btn big" id="updNow">Update the Google script now</button></p><div id="updMsg"></div>' +
                        '<details open><summary>Or switch to the loader – the last time you’ll ever do this</summary><p>The loader is a small file that fetches the newest program from these apps every time the script runs. Paste it in once and the script keeps itself up to date – no switches, no Google Cloud.</p><ol class="howto"><li>Open your Sheet → <b>Extensions → Apps Script</b>.</li>' +
                        '<li>Open <b>Code.gs</b>, select everything (Ctrl+A) and paste the loader:' + filesBox('Loader.gs', 'Loader.gs (goes in Code.gs)') + '</li>' +
                        '<li>Open <b>Admin.html</b> and replace it too (a spare copy, used if the internet is down):' + filesBox('Admin.html', 'Admin.html') + '</li>' +
                        '<li>Project Settings (cog) → tick “Show appsscript.json”, then replace <b>appsscript.json</b>:' + filesBox('appsscript-loader.json', 'appsscript.json') + '</li>' +
                        '<li>Save, then <b>Deploy → Manage deployments → ✎ → Version: New version → Deploy</b>. Your links stay the same.</li>' +
                        '<li>Come back here and press <b>Check again</b>.</li></ol></details>'
                    : mine ? okLine(true, 'Your Google script is up to date (version ' + mine + ').') : '<div class="status">Checking…</div>') +
                    '<p><button class="btn ghost" id="recheck">Check again</button></p>') + '</div>' +
                (connected() && !S.loader ? '<div class="card big"><h3>Automatic updates for the Google script <span class="mute">(older way)</span></h3><p class="mute">Easier: paste in the loader (above) – then nothing needs switching on.</p>' +
                    '<p>With this on, your Google script updates itself – within minutes of a new version, and it checks every hour – so you never have to copy code again.</p>' +
                    '<div class="note"><b>Before you switch it on:</b> your script will download its new code from <b>' + esc(location.href.replace(/setup\/.*$/, '')) + '</b>. ' +
                    'That code runs with the access you gave the script (your Sheet, calendar and Tasks). Only switch it on if you trust whoever publishes these apps.</div>' +
                    '<ol class="howto"><li>Once per Google account: open <a href="https://script.google.com/home/usersettings" target="_blank" rel="noopener">script.google.com/home/usersettings</a> ' +
                    '(signed in as the Sheet’s owner) and switch <b>Google Apps Script API</b> on.</li>' +
                    '<li>Then: <button class="btn sm' + (S.autoUpdate ? ' ghost' : '') + '" id="autoBtn">' + (S.autoUpdate ? 'Turn automatic updates off' : 'Turn automatic updates on') + '</button></li></ol>' +
                    '<div id="autoMsg">' + (S.autoUpdate ? okLine(true, 'Automatic updates are on.') : '') + '</div></div>' : '');
            }
        }, wire: function () {
            if (!connected()) return;
            $('runCheck').onclick = runCheck;
            if (S.autoCheck) { S.autoCheck = false; runCheck(); }
            if ($('recheck')) $('recheck').onclick = function () { S.scriptVersion = ''; save(); refreshVersions().then(render); };
            if ($('updNow')) $('updNow').onclick = function () {
                var b = $('updNow'); b.disabled = true; b.textContent = 'Updating… (up to a minute)';
                post({ action: 'selfUpdate', why: 'app' }).then(function (r) {
                    $('updMsg').innerHTML = okLine(!!(r.updated || r.upToDate), r.updated ? 'Updated to ' + r.to + '.' : r.upToDate ? 'Already up to date.' : (r.message || ''));
                    S.scriptVersion = ''; save(); setTimeout(function () { refreshVersions().then(render); }, 1500);
                }).catch(function (e) {
                    b.disabled = false; b.textContent = 'Try again';
                    $('updMsg').innerHTML = okLine(false, e.message) + (/Apps Script API/.test(e.message) ? (/console\.cloud\.google\.com/.test(e.message) ? '<p>Open the Google Cloud link in the message above, click <b>Enable</b>, wait 5 minutes, then press Try again – or update by hand below.</p>' : '<p>Switch on <b>Google Apps Script API</b> at <a href="https://script.google.com/home/usersettings" target="_blank" rel="noopener">script.google.com/home/usersettings</a>, then press Try again – or update by hand below.</p>') : '');
                });
            };
            if ($('autoBtn')) $('autoBtn').onclick = function () {
                post({ action: 'autoUpdate', on: !S.autoUpdate }).then(function (r) {
                    S.autoUpdate = !!r.autoUpdate; save(); render();
                    if (r.warning) $('autoMsg').innerHTML = okLine(false, r.warning) + '<p>Switch on <b>Google Apps Script API</b> (step 1), then it will work.</p>';
                }).catch(function (e) { $('autoMsg').innerHTML = okLine(false, e.message); });
            };
        } },
        { id: 'finish', title: 'Finish', render: function () {
            var mine = S.scriptVersion || '', newest = LATEST && LATEST.script, behind = mine && newest && newer(newest, mine);
            var nKeys = KEYS.filter(function (x) { return S.keys && S.keys[x.k]; }).length, nSkip = KEYS.filter(function (x) { return S.skip && S.skip[x.k]; }).length;
            // [step, ok, what it says]. ok: true = fine, 'note' = fine but worth knowing, false = needs doing.
            var rows = [
                ['privacy', isDone('privacy'), isDone('privacy') ? 'Privacy notice accepted' : 'The privacy notice hasn’t been accepted'],
                ['publish', connected(), connected() ? 'Your Google Sheet is made, published and connected' : 'Your Google Sheet isn’t connected yet'],
                ['licence', S.licOk || S.licensed ? true : 'note', S.licOk || S.licensed ? 'Licence key added' : 'No licence key yet – the dashboard runs as a 14-day free trial. Add your key before it ends.'],
                ['family', isDone('family'), isDone('family') ? 'Family saved' : 'The family hasn’t been saved'],
                ['calendar', isDone('calendar') ? true : 'note', isDone('calendar') ? 'Calendar colour coding saved' : 'Calendar colour coding not saved in this setup – fine if it was already set up'],
                ['devices', isDone('devices'), isDone('devices') ? 'Display step done' : 'Your display isn’t connected yet'],
                ['phones', isDone('phones'), isDone('phones') ? 'Phone apps step done – keep Family Admin on your phone: it reconnects this website if it ever forgets your family' : 'The phone apps aren’t set up yet – Family Admin on your phone is how you reconnect this website if it forgets your family'],
                ['keys', isDone('keys') ? true : false, isDone('keys') ? nKeys + ' live-data service' + (nKeys === 1 ? '' : 's') + ' added' + (nSkip ? ', ' + nSkip + ' skipped' : '') : 'Some live-data services haven’t been added or skipped'],
                ['check', S.checkedOk ? (behind ? 'note' : true) : false, (S.checkedOk ? 'All the widgets work' : 'The widget check hasn’t passed yet') + (behind ? ' · an update to the Google script is available' : '')]
            ];
            var ids = STEPS.map(function (x) { return x.id; }), probs = rows.filter(function (r) { return r[1] === false; });
            return '<h1>' + (probs.length ? 'Nearly there' : '🎉 You’re all set') + '</h1>' +
                '<p class="lead">' + (probs.length ? 'Everything with a ⚠ still needs doing – press <b>Go to this step</b> to go back to it. Anything with an ℹ is fine, but worth knowing.' : 'Every step is done. Your dashboard is ready to use.') + '</p>' +
                '<div class="card big fin">' + rows.map(function (r) {
                    var i = ids.indexOf(r[0]), cls = r[1] === true ? 'ok' : r[1] === 'note' ? 'info' : 'bad';
                    return '<div class="fin-r ' + cls + '"><span class="fin-i">' + (cls === 'ok' ? '✔' : cls === 'info' ? 'ℹ' : '⚠') + '</span><span class="fin-t"><b>' + esc(STEPS[i].title) + '</b><small>' + esc(r[2]) + '</small></span>' +
                        (cls === 'ok' ? '' : '<button class="btn sm ghost" data-fin="' + i + '">Go to this step</button>') + '</div>';
                }).join('') + '</div>' +
                (probs.length ? '' : '<div class="card big"><h3>What next</h3><ul><li>Change anything later in the <a href="../">houserunner.app</a> on this computer, or the Family Admin app on your phone.</li>' +
                    '<li>Set up the reward system – Reward Tasks and Daily To-Dos – at houserunner.app → Rewards, and reminders at houserunner.app → Reminders.</li><li>Arrange the widgets on each screen at houserunner.app → Screens.</li></ul>' +
                    '<a class="btn" href="../">Open houserunner.app</a></div>');
        }, wire: function () {
            $('page').querySelectorAll('[data-fin]').forEach(function (b) { b.onclick = function () { go(+b.getAttribute('data-fin')); }; });
        } },
    ];

    /* ------------------------------------------------------------ the short way: four steps, started from the Sheet
       Setup starts in Google Sheets (Make my copy → 🏠 HouseRunner → ▶ SETUP), and the Sheet opens this page already connected.
       Then just three more steps. The full list above is still used when one step is opened by itself (…&only, from houserunner.app). */
    var OLD = {}; FULL.forEach(function (x) { OLD[x.id] = x; });
    var bare = function (h) { return String(h).replace(/^\s*<h1>[\s\S]*?<\/h1>/, ''); };     // a step's page without its title
    /** "Set it up for me": HouseRunner makes and publishes the Sheet itself (auto.js); each step's instructions and pictures sit under it */
    function autoView() {
        var gq = '';
        if (window.qrcode) { var q = window.qrcode(0, 'L'); q.addData(new URL('helper.html', location.href).href); q.make(); gq = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
        return '<h2 style="margin-top:12px">⚡ HouseRunner makes it for you</h2>' +
            (gq ? '<div class="hr-guide"><div class="qrb">' + gq + '</div><div><b style="font-size:17px">📱 Scan this with your phone first</b>' +
                '<div class="mute" style="margin-top:4px"><b>Strongly recommended.</b> A step-by-step guide to this whole page – a short clip of every click, numbered like the steps below (1, 2, 3… and A, B, C…). Keep it beside you as you go.</div></div></div>' : '') +
            '<div id="hrInstall"></div>' +
            '<p class="mute small" style="margin-top:18px">Rather do it by hand (copy the Sheet and publish it yourself)? <a href="#" id="byHandGo">Do it by hand instead</a>.</p>';
    }
    function sleepTimes() {
        var m = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/.exec(String(instV('NightHours') || '').trim()), p = function (t) { return t.length === 4 ? '0' + t : t; };
        return m ? [p(m[1]), p(m[2])] : ['23:30', '06:30'];
    }
    function sleepCard() {
        var t = sleepTimes();
        return '<div class="card" id="sleepCard" style="margin-top:18px"><h3>🌙 When the screen sleeps</h3>' +
            '<p>The screen stays on all day, and sleeps only between these times – a touch wakes it for 2 minutes.</p>' +
            '<div class="row" style="align-items:center;gap:10px;flex-wrap:wrap"><span>from</span><input type="time" id="slFrom" value="' + t[0] + '" style="width:auto">' +
            '<span>to</span><input type="time" id="slTo" value="' + t[1] + '" style="width:auto"><button class="btn good" id="slSave" type="button">Save sleep times</button></div>' +
            '<div id="slStatus" class="mute small"></div><p class="mute small">More choices (a clock or plain black, dimming after a few minutes in the day) at houserunner.app → System → Display Sleep.</p></div>';
    }
    function sleepWire() {
        if (!$('slSave')) return;
        $('slSave').onclick = function () {
            var f = $('slFrom').value, t = $('slTo').value;
            if (!f || !t || f === t) { $('slStatus').innerHTML = okLine(false, 'Choose two different times.'); return; }
            var hrs = f + '-' + t; $('slStatus').textContent = 'Saving…';
            post({ action: 'saveInstall', values: { NightHours: hrs, DimHours: hrs } }).then(function (d) {
                if (d && d.install) ADM = d;
                $('slStatus').innerHTML = okLine(true, 'Saved – the screen sleeps from ' + f + ' to ' + t + ' and stays on the rest of the day.');
            }, function (e) { $('slStatus').innerHTML = okLine(false, e.message); });
        };
    }
    var NEW = [
        { id: 'intro', title: 'Welcome', render: function () {
            return (S.licKey ? '<div class="note ok">🔑 Your licence key <b class="mono">' + esc(S.licKey) + '</b> came with the link from your email. Setup fills it in for you – nothing to type.</div>' : '') +
                (phoneish() ? '<div class="note bad"><b>📱 This looks like a phone or tablet.</b> Setup needs a <b>computer</b> (Windows PC or Mac) – part of it is done in Google, which doesn’t work properly on a phone. ' +
                    'Open your licence email on your computer and click the link there.</div>' : '') +
                '<h1>Let’s set up HouseRunner</h1>' +
                '<p class="lead">First you get your own HouseRunner Google Sheet – HouseRunner can make it for you. Then it brings you back here, already connected, for a few short steps. ' +
                    '<span class="mute">About 20 minutes in all.</span></p>' +
                '<p class="mute small" style="margin-top:-6px">Already have HouseRunner, and want this computer to manage it? <a href="../../?connect">Connect this computer to your family</a> instead.</p>' +
                '<div class="card big intro-c"><h3>How HouseRunner works</h3>' +
                    '<p>HouseRunner is copied into <b>a Google Sheet in your own Google account</b>, and runs from there.</p>' +
                    '<ul class="need pm"><li><span class="pm-s pm-plus">+</span><b>The advantage:</b> once it’s set up, <b>all your family’s information stays in your own Google account</b> – your calendar, rewards, notes and lists aren’t kept on anyone else’s computers.</li>' +
                    '<li><span class="pm-s pm-minus">−</span><b>The catch:</b> it needs a few setup steps in Google first. <b>This wizard guides you through them</b>, one at a time.</li></ul></div>' +
                '<div class="note warn intro-c"><h3>What you need</h3><ul class="need">' +
                    '<li><b>A Google (Gmail) account</b> – ideally the one your family calendar is in. No Google account yet? <a href="https://accounts.google.com/signup" target="_blank" rel="noopener">Create one free</a>.</li>' +
                    '<li><b>A computer</b> for this part, and <b>your phone</b> for the Family Admin app at the end.</li></ul>' +
                    '<p class="mute small">No licence key yet? That’s fine – you get a 14-day free trial and can add it later.</p></div>' +
                '';
        } },
        { id: 'start', title: 'Make your Google Sheet', render: function () {
            if (connected()) return OLD.sheet.render();
            if (window.hrConnecting) return '<h1>⏳ Connecting to your new Sheet…</h1><p class="lead">Your Sheet says it’s published – this page is connecting to it now. Google can take up to a minute after publishing; it keeps trying by itself.</p>' +
                '<div class="status">⏳ Connecting…</div>';
            // Straight after Make my copy – or coming back to this page later (a reload, the browser closed) while that copy is still being
            // switched on: one clear thing to do, and the step window carries on where it was. A brand-new copy only on purpose.
            var resuming = !window.hrCopiedNow && !window.hrShowAll && S.copiedAt && !S.copyGone && Date.now() - S.copiedAt < 24 * 3600000;
            var auto = !!window.HRInstall && !BYHAND && !S.byhand;
            if (!auto && (window.hrCopiedNow || resuming)) return (resuming ? '<div class="note">↩ <b>Welcome back.</b> You clicked Make my copy at ' + esc(new Date(S.copiedAt).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })) + '. ' +
                    '<b>Got a new Sheet tab?</b> Carry on with the step window below – it remembers which step you’d reached.<br><b>No new tab opened, or can’t find it?</b> ' +
                    '<a class="btn" id="copyGo" target="_blank" rel="noopener" style="margin-top:8px" href="https://docs.google.com/spreadsheets/d/' + encodeURIComponent(CFG.templateId || '') + '/copy">Make my copy</a></div>' : '') +
                '<h1>⏳ Over to your new Sheet</h1>' +
                '<p class="lead">' + (resuming ? '' : 'Your copy opened in a new tab. ') + '<b>The step window shows you every click, one at a time</b> – with a short video of each.</p>' +
                '<div class="card big" id="floatCard" style="margin:0 0 16px"><h3>📌 The step window</h3><p>' + (window.HRFloat && HRFloat.floats ? 'It <b>stays on top</b> while you work in the Google tabs. Each step says which tab to be in and what to click. Press <b>Done – next step</b> after each one.' : 'Keep it beside the Google tabs while you work. Each step says which tab to be in and what to click. Press <b>Done – next step</b> after each one.') + '</p>' +
                    '<button class="btn" id="floatGo">' + (window.HRFloat && HRFloat.isOpen() ? 'Show the step window' : 'Open the step window') + '</button> <span class="mute small" id="floatMsg"></span></div>' +
                '<div class="card big" style="margin-top:18px"><h3>Then you come back here by yourself</h3><p>At the end, a page says <b>✅ Published!</b> Click <b>▶ Back to HouseRunner setup</b> on it – setup carries on in <b>this tab</b>, already connected.</p>' +
                    '<div class="status">⏳ Waiting for your Sheet…</div></div>' + allSteps() +
                (resuming ? '' : '<div class="card big"><h3>No new tab opened?</h3><p>' + (resuming ? 'If a copy was made, it’s in <a href="https://drive.google.com/drive/recent" target="_blank" rel="noopener">your Google Drive</a> as <b>Copy of HouseRunner BLANK</b>. If no copy was made (no new tab opened), make it now:' : 'Your browser may have blocked it. Click again:') + '</p>' +
                    '<a class="btn" id="copyGo" target="_blank" rel="noopener" href="https://docs.google.com/spreadsheets/d/' + encodeURIComponent(CFG.templateId || '') + '/copy">Make my copy</a></div>') +
                '<p class="mute small">' + '<a href="#" id="showAll">Show all the instructions</a> · <a href="#" id="watchAll">▶ Watch the 2-minute overview video</a></p>';
            return '<h1>Make your Google Sheet</h1>' +
                '<p class="lead">Your own HouseRunner Sheet, in your Google account. Once it’s made and switched on, this page carries on by itself.</p>' +
                (auto ? autoView() : '<p class="note">⚡ <b>Easier:</b> <a href="#" id="autoGo">let HouseRunner make your Sheet for you</a> – about 2 minutes, no copying or Apps Script.</p><h2 style="margin-top:22px">Doing it by hand</h2>' +
                bare(OLD.sheet.render()).replace(/^\s*<p class="lead">[\s\S]*?<\/p>/, ''));
        }, wire: function () {
            if ($('watchAll')) $('watchAll').onclick = function (e) { e.preventDefault(); playOverview(); };
            if ($('byHandGo')) $('byHandGo').onclick = function (e) { e.preventDefault(); S.byhand = true; save(); render(); };
            if ($('autoGo')) $('autoGo').onclick = function (e) { e.preventDefault(); S.byhand = false; BYHAND = false; save(); render(); };
            if ($('hrInstall') && window.HRInstall) HRInstall.mount($('hrInstall'), {
                approved: APPROVED, perms: whyPerms(),
                // Sheet made, approved and answering: connect to it exactly as the by-hand route's hand-back does
                approvedCode: APPCODE,
                onReady: function (url, code) { location.replace(location.pathname + '#api=' + encodeURIComponent(url) + (code ? '&code=' + encodeURIComponent(code) : '') + '&from=sheet'); location.reload(); },
            });
            if ($('showAll')) $('showAll').onclick = function (e) { e.preventDefault(); window.hrCopiedNow = false; window.hrShowAll = true; render(); };
            if ($('floatStart')) $('floatStart').onclick = function () {
                var b = this;
                HRFloat.open(true).then(function (ok) { b.textContent = ok ? '📌 Step window open ✓' : 'Your browser blocked it – allow pop-ups for this site'; });
            };
            if ($('floatGo')) $('floatGo').onclick = function () {
                if (!window.HRFloat) return;
                HRFloat.open().then(function (ok) { if (!ok && $('floatMsg')) $('floatMsg').textContent = 'Your browser blocked it – allow pop-ups for this site, or use the steps written out below.'; });
            };
            if (window.HRFloat) HRFloat.onchange = function () { if ($('floatGo')) $('floatGo').textContent = HRFloat.isOpen() ? 'Show the step window' : 'Open the step window'; };
            if (OLD.sheet.wire && !window.hrCopiedNow) OLD.sheet.wire();
            if (!connected() && S.copiedAt && S.url && !S.copyGone && !window.hrGonePinged) {
                window.hrGonePinged = true;   // once per visit
                fetch(S.url + '?action=ping&t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
                    if (!(d && d.ok)) throw new Error('no');
                }).catch(function () { S.copyGone = true; save(); render(); });
            }
        }, ready: function () { return connected(); },
           blocked: 'Not connected yet – follow the step window to the end (the “Published!” page’s ▶ Back to HouseRunner setup). This page carries on by itself.' },
        OLD.publish,
        { id: 'welcome', title: 'Privacy notice', render: function () {
            if (connected() && !S.mode) return OLD.welcome.render();      // run again on a family that's set up: change it, or clear and start again?
            return (S.mode === 'fresh' && S.backup ? '<div class="note ok">🧹 Cleared, ready to set up again. Your backup is <a href="' + esc(S.backup.url) + '" target="_blank" rel="noopener">' + esc(S.backup.name) + '</a> in your Google Drive.</div>' : '') +
                (window.hrArrived && connected() ? '<div class="note ok arrived big-ok"><h2>✅ Your Google Sheet is made and connected</h2><p>That part’s done – close the 3 Google tabs (your Sheet, Apps Script and “Published”) and keep just this one. Now the rest of the setup, here: the privacy notice, your licence key, your family, your calendar, and connecting your screen and phones.</p></div>' : '') +
                (connected() && !window.hrArrived ? '<div class="note ok">✅ <b>Your Google Sheet is connected.</b></div>' : '') + '<h1>Privacy notice</h1><p class="lead">' + 'What HouseRunner keeps about your family, and where. In short – everything stays in your own Google account.</p>' +
                bare(OLD.privacy.render()).replace(/^\s*<p class="lead">[\s\S]*?<\/p>/, '');
        }, wire: function () { OLD.welcome.wire(); OLD.privacy.wire(); },
           ready: function () { return (!connected() || !!S.mode) && S.privacy === P.version; },
           blocked: 'Tick the box to accept the privacy notice first' },
        OLD.licence,
        { id: 'family', title: 'Your family', render: OLD.family.render, wire: OLD.family.wire,
           ready: function () { return !connected() || !!S.familyDone || !!S.familySaving || S.mode === 'amend'; }, blocked: 'Save the family first – the green “Save the family” button' },
        OLD.calendar,
        // 🌙 The screen stays on in the day and sleeps only between two times (a touch wakes it) – Display Sleep's night hours,
        // with its day dimming limited to the same times. Configurator → System → Display Sleep has the rest.
        { id: 'connect', title: 'Connect your screen and phones', render: function () {
            if (!connected()) return '<h1>Connect your screen and phones</h1>' + needConnect();
            return '<h1>Connect your screen and phones</h1>' + devLive() +
                (S.pairCode && window.FDPairSend ? '<div class="card big" id="pairCard" style="border-color:var(--acc)"><h3>📺 Connect your new screen</h3>' +
                    '<p>The display showing <b>' + esc(S.pairCode) + '</b> is waiting. Connect it to this family now?</p><button class="btn" id="pairSend">Connect the display</button><div id="pairStatus" class="mute"></div></div>' : '') +
                '<h2>📺 Your screen</h2>' + bare(OLD.devices.render()) + sleepCard() +
                '<div class="card big"><h3>📺 Want your wall planner full screen on the TV?</h3>' + '<p>Show the whole year on the TV – big, clear and hands-off. It keeps itself up to date.</p>' +
                '<ol class="small"><li><b>Amazon Fire TV (easiest):</b> install the free <b>Downloader</b> app from the Fire TV app store. In <b>Settings → My Fire TV → Developer options</b>, turn on <b>Install unknown apps</b> for Downloader (no Developer options? Go to <b>Settings → My Fire TV → About</b> and click the device name 7 times). Open Downloader, type <b>' + 'houserunner.app/' + 'firetv</b>, press Go, then Install. HouseRunner gets its own tile on the TV.</li>' +
                '<li><b>Any other smart TV or computer:</b> open <b>' + 'houserunner.app/' + 'tv</b> in its web browser.</li>' +
                '<li>The first time, it shows a code and a QR code – connect it like your screen above.</li></ol>' +
                '<p class="mute small">Small, Medium and Large at the top right (or ▲ ▼ on the Fire TV remote) set the text size. The TV counts as one of the displays on your licence.</p>' + '</div>' +
                '<h2 style="margin-top:34px">📱 Your phones</h2>' + bare(OLD.phones.render());
        }, wire: function () {
            OLD.devices.wire(); OLD.phones.wire();
            watchDevices(); sleepWire();
            if ($('pairSend')) $('pairSend').onclick = function () {
                FDPairSend.send(S.pairCode, { url: S.url, code: S.code }).then(function () { $('pairStatus').innerHTML = okLine(true, 'Sent – the screen connects within a few seconds.'); S.pairCode = ''; save(); },
                    function (e) { $('pairStatus').innerHTML = okLine(false, e.message); });
            };
        } },
        { id: 'done', title: 'Done', render: function () {
            var rows = [
                [connected(), 'Your Google Sheet is made, published and connected', 'Your Google Sheet isn’t connected yet', 'start'],
                [S.privacy === P.version, 'Privacy notice accepted', 'The privacy notice hasn’t been accepted', 'welcome'],
                [S.licOk || S.licensed ? true : 'note', 'Licence key added', 'No licence key yet – the dashboard runs as a 14-day free trial. Add your key before it ends (houserunner.app → System → Licence).', 'licence'],
                [!!S.familyDone || S.mode === 'amend', 'Family saved', 'The family hasn’t been saved', 'family'],
                [S.calDone ? true : 'note', 'Calendar set up', 'Calendar colours left as they came – fine to change later (houserunner.app → Screens → your calendar page)', 'calendar'],
                [S.screenOk ? true : 'note', 'Screen connected – ' + (S.screenOk || ''), 'Screen not connected yet – do it whenever you’re ready (houserunner.app → System → Devices and Phones)', 'connect'],
                [S.phoneOk ? true : 'note', 'Family Admin is on a phone – keep it: it reconnects this website if it ever forgets your family', 'Family Admin not on a phone yet – put it on when you’re ready (houserunner.app → System → Devices and Phones)', 'connect']
            ];
            var ids = STEPS.map(function (x) { return x.id; }), probs = rows.filter(function (r) { return r[0] === false; });
            return '<h1>' + (probs.length ? 'Nearly there' : '🎉 Setup saved') + '</h1>' +
                (connected() ? '<div class="card big" style="text-align:center"><a class="btn big" id="openDash" href="' + esc(screenUrl()) + '" target="_blank" rel="noopener">▶ Open my dashboard</a>' +
                    '<p class="mute small" style="margin:10px 0 0">Opens it in a new tab on this computer.' + (S.screenOk ? '' : ' To put it on your screen, see <b>Connect your screen</b> below.') + '</p></div>' : '') +
                '<div class="card big fin">' + rows.map(function (r) {
                    var cls = r[0] === true ? 'ok' : r[0] === 'note' ? (r[3] === 'licence' ? 'part' : 'info') : 'bad';
                    return '<div class="fin-r ' + cls + '"><span class="fin-i">' + (cls === 'ok' ? '✔' : cls === 'info' ? 'ℹ' : cls === 'part' ? '½' : '⚠') + '</span><span class="fin-t"><small>' + esc(cls === 'ok' ? r[1] : r[2]) + '</small></span>' +
                        (cls === 'ok' ? '' : '<button class="btn sm ghost" data-fin="' + ids.indexOf(r[3]) + '">Go to this step</button>') + '</div>';
                }).join('') + '</div>' +
                (S.mode === 'new' ? '' : '<div class="card big"><h3>Checking every widget</h3><p class="mute">HouseRunner asks your Sheet to fetch each widget’s live data, and says if anything needs attention.</p><div id="checkOut"></div>' +
                    '<button class="btn ghost sm" id="runCheck" style="margin-top:10px">Check again</button></div>') +
                '<div class="card big"><h3>What next</h3><p>After setup, these are the next things to do, at <a href="../../">houserunner.app</a> on this computer (or in Family Admin on your phone) – in any order, whenever you like. They’re all on its menu bar:</p>' +
                    '<img src="../../shared/brand/menu-next.png" alt="houserunner.app’s menu bar, with 1 Screens, 2 Notes, Lists and Reminders, and 3 Rewards circled" style="display:block;width:100%;max-width:none;height:auto;border-radius:10px;margin:2px 0 12px">' +
                    '<ol class="howto">' +
                    '<li><b>Set up the widgets on your screens</b> – houserunner.app → <b>Screens</b>. Your <b>Home</b> screen starts with widgets that need no setting up – weather, today &amp; tomorrow, notes, a list, birthdays, a kitchen timer, news and a quote – and there’s a <b>Calendar</b> screen' + (ADM && (ADM.boys || []).length ? ' and a <b>Children</b> screen for the reward system' : '') + '. Move them, remove them, add more screens and other widgets. ' +
                        '<span class="mute">Some widgets need something first – your council for bin days, a shared folder for photos, or a free key from the service for traffic, trains and buses. Each asks for what it needs, with the steps, when you add it.</span></li>' +
                    '<li><b>Add your lists, notes and reminders</b> – houserunner.app → <b>Lists</b>, <b>Notes</b> and <b>Reminders</b> (sports kit, library books – the things to remember each day).</li>' +
                    '<li><b>Set up the reward system</b> <span class="mute">(only if you’re using it)</span> – houserunner.app → <b>Rewards</b>: the Reward Tasks and Daily To-Dos that earn points, and what the points buy.</li></ol>' +
                    '</div>';
        }, wire: function () {
            $('page').querySelectorAll('[data-fin]').forEach(function (b) { b.onclick = function () { go(+b.getAttribute('data-fin')); }; });
            if ($('runCheck')) { if (connected()) { $('runCheck').onclick = runCheck; runCheck(); } else $('checkOut').innerHTML = needConnect(); }
        } }
    ];
    var STEPS = SOLO ? FULL : NEW;

    /* ------------------------------------------------------------ connecting, versions, privacy */

    var LATEST = null;
    function newer(a, b) {
        var x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number);
        for (var i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
        return false;
    }
    function refreshVersions() {
        return fetch('../../version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
            .then(function (v) { LATEST = v; return connected() ? get('ping').then(function (p) { S.scriptVersion = p.version || ''; S.autoUpdate = !!p.autoUpdate; S.loader = p.loader || ''; save(); }).catch(function () {}) : null; });
    }
    /** Connect with S.url (+ S.code if known): fetch the code once if needed, check it works, record privacy acceptance. */
    /** What's really connected – a screen that has shown the dashboard, Family Admin opened on a phone – not just "the page was visited". */
    function devLive() {
        var row = function (ok, yes, no) { return '<div class="fin-r ' + (ok ? 'ok' : 'info') + '"><span class="fin-i">' + (ok ? '✔' : '⏳') + '</span><span class="fin-t" style="display:block">' + (ok ? yes : no) + '</span></div>'; };
        return '<div class="card big fin" id="devLive">' +
            row(S.screenOk, '<b>Screen connected</b> – ' + esc(S.screenOk || ''), '<b>Screen: not connected yet.</b> Follow “Your screen” below – this ticks by itself when it shows your dashboard.') +
            row(S.phoneOk, '<b>Family Admin is on a phone</b>', '<b>Phone: not connected yet.</b> Follow “Your phones” below – this ticks by itself when Family Admin opens on a phone.') +
            '<p class="mute small" style="margin:8px 0 0">Not now? Press <b>Next</b> – you can connect them later from houserunner.app → <b>System → Devices and Phones</b>.</p></div>';
    }
    function watchDevices() {
        clearTimeout(watchDevices.t);
        var here = function () { return STEPS[S.step] && (STEPS[S.step].id === 'connect' || STEPS[S.step].id === 'devices' || STEPS[S.step].id === 'phones'); };
        if (!connected() || !here()) return;
        post({ action: 'screens' }).then(function (d) {
            var sc = (d.screens || [])[0], was = (S.screenOk || '') + '|' + !!S.phoneOk;
            S.screenOk = sc ? (sc.name || 'Screen') : ''; S.phoneOk = !!(d.phoneSeenAt);
            save();
            if (was !== (S.screenOk || '') + '|' + !!S.phoneOk) { var el = $('devLive'); if (el) el.outerHTML = devLive(); renderSteps(); }
        }).catch(function () { /* try again in a moment */ }).then(function () { if (here()) watchDevices.t = setTimeout(watchDevices, 6000); });
    }
    /** Every step of the step window, written out – for anyone who'd rather read them (or can't open the window). open: unfolded. */
    function allSteps(open) {
        if (!window.HRFloat) return '';
        return '<details class="card"' + (open ? ' open' : '') + '><summary>Show all ' + HRFloat.count + ' steps written out</summary><ol class="howto">' +
            HRFloat.list().map(function (x) { return '<li><span class="mute">' + x.where + ':</span> ' + x.what + '. <span class="mute">' + x.help + '</span></li>'; }).join('') + '</ol></details>';
    }
    function connect(quiet) {
        var st = $('connStatus');
        if (st) st.innerHTML = '<div class="status">Connecting…</div>';
        return get('ping').then(function (p) {
            S.scriptVersion = p.version || '';
            return S.code ? null : get('claim').then(function (d) { S.code = d.code; save(); });
        }).then(function () { return get('layout'); }).then(function (L) {
            S.connected = true; S.needCode = false;
            try { localStorage.removeItem('hrinstall.connErr'); localStorage.removeItem('hrinstall.last'); } catch (x) { /* fine */ }
            if (L.privacyAccepted === P.version) S.privacy = P.version;   // already accepted on the screen or a phone
            save();   // saved first, so the other tab reads "connected" when the message reaches it
            try { new BroadcastChannel('hr-setup').postMessage('connected'); } catch (e) { /* the storage event does it */ }
            if (S.privacy === P.version && L.privacyAccepted !== P.version) post({ action: 'acceptPrivacy', version: P.version, who: 'setup app' }).catch(function () {});
            if (st) st.innerHTML = okLine(true, 'Connected to your HouseRunner Google Sheet.' + (L.codeWeak ? ' Tip: your access code is weak – change it at houserunner.app → System → My data.' : ''));
            if (!S.linksEmailed) post({ action: 'emailLinks' }).then(function (d) { S.linksEmailed = d.to || true; save(); toast('A backup of your private links has been emailed to ' + (d.to || 'you')); }, function () { /* older Google script – fine */ });
            renderSteps();
            return true;
        }).catch(function (e) {
            S.connected = false; S.lastConnErr = e.message;
            try { localStorage.setItem('hrinstall.connErr', e.message); if (window.hrInstallNote) hrInstallNote('setup: connecting failed – ' + e.message); } catch (x) { /* fine */ }
            if (/access code/i.test(e.message)) { S.needCode = true; }
            save();
            if (st) st.innerHTML = okLine(false, e.message); else if (!quiet) toast(e.message, true);
            return false;
        });
    }
    function download(name, text) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
        a.download = name; document.body.appendChild(a); a.click(); a.remove();
    }
    /** A zip file made here in the browser (no compression needed – the files are tiny). Browsers block or warn about
     *  a .bat file on its own, but a zip downloads normally. */
    function downloadZip(name, files) {
        var crcT = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
        var crc = function (b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
        var enc = new TextEncoder(), parts = [], cen = [], off = 0;
        var le = function (v, n) { var a = []; for (var i = 0; i < n; i++) a.push((v >>> (8 * i)) & 255); return a; };
        files.forEach(function (f) {
            var nm = enc.encode(f[0]), data = enc.encode(f[1]), c = crc(data);
            var common = [].concat(le(20, 2), le(0x0800, 2), le(0, 2), le(0, 2), le(0x21, 2), le(c, 4), le(data.length, 4), le(data.length, 4), le(nm.length, 2), le(0, 2));
            var head = new Uint8Array([].concat(le(0x04034b50, 4), common)); parts.push(head, nm, data);
            cen.push(new Uint8Array([].concat(le(0x02014b50, 4), le(20, 2), common, le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(off, 4))), nm);
            off += head.length + nm.length + data.length;
        });
        var cl = cen.reduce(function (s, b) { return s + b.length; }, 0);
        var end = new Uint8Array([].concat(le(0x06054b50, 4), le(0, 2), le(0, 2), le(files.length, 2), le(files.length, 2), le(cl, 4), le(off, 4), le(0, 2)));
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob(parts.concat(cen, [end]), { type: 'application/zip' }));
        a.download = name; document.body.appendChild(a); a.click(); a.remove();
    }
    function readMe() {
        return ['HouseRunner for Windows', '', 'Double-click "Start HouseRunner" to open your family dashboard full screen.', 'The first time it asks whether to start with the PC, and whether to keep the screen switched on.',
            'If Windows says "Windows protected your PC": More info -> Run anyway. Close the dashboard with Alt+F4.', '', 'PRIVATE: the start file contains your family\'s access code. Don\'t share it.', 'Help: ' + appsBase + 'help/#windows', ''].join('\r\n');
    }
    function batFile(link) {
        // A small start file: it holds only the private link; the real work is in downloads/windows/launcher.ps1,
        // fetched fresh from GitHub every time it starts, so the start file never needs replacing.
        return ["@echo off", "rem HouseRunner - starts the dashboard full screen in Microsoft Edge. Close it with Alt+F4.", "rem This file only holds your screen link. Each time it starts it fetches the latest launcher from the internet", "rem (so it never needs replacing), keeping a copy for when the internet is down. The dashboard itself also loads", "rem from the internet each time, so it is always the latest version. Nothing else needs to be on this PC.", "rem PRIVATE: this file contains your access code. Don't share it.", 'set "APPS=' + appsBase + '"', "set \"SCREEN=%APPS%dashboard/\"", 'set "LINK=' + String(link || '').replace(/%/g, '%%') + '"', "set \"FDBAT=%~f0\"", "set \"FDPROFILE=%LOCALAPPDATA%\\FamilyDashboardKiosk\"", "if not exist \"%FDPROFILE%\" mkdir \"%FDPROFILE%\"", "powershell -NoProfile -ExecutionPolicy Bypass -Command \"$f = Join-Path $env:FDPROFILE 'launcher.ps1'; [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12; for ($i = 0; $i -lt 30; $i++) { try { $w = New-Object Net.WebClient; $w.Encoding = [Text.Encoding]::UTF8; $t = $w.DownloadString($env:APPS + 'downloads/windows/launcher.ps1?t=' + [DateTime]::Now.Ticks); if ($t -match 'FAMILY-DASHBOARD-LAUNCHER') { Set-Content -Path $f -Value $t -Encoding UTF8 }; break } catch { if (Test-Path $f) { break }; Start-Sleep -Seconds 2 } }; if (Test-Path $f) { & $f } else { Start-Process 'msedge' -ArgumentList @('--kiosk', $(if ($env:LINK) { $env:LINK } else { $env:SCREEN }), '--edge-kiosk-type=fullscreen') }\"", ""].join('\r\n');
    }

    /** Show or hide every widget of the given types (used by "Skip"). */
    function showWidgets(types, show) {
        return post({ action: 'admin' }).then(function (d) {
            var ws = (d.widgets || []).filter(function (w) { return types.indexOf(w.type) >= 0 && w.show !== show; });
            return ws.reduce(function (p, w) { return p.then(function () { return post({ action: 'saveWidget', widget: { id: w.id, show: show } }); }); }, Promise.resolve());
        });
    }

    function runCheck() {
        var out = $('checkOut');
        out.innerHTML = '<div class="status">Checking… this can take up to a minute.</div>';
        var rows = [];
        get('layout').then(function (L) {
            var pages = L.pages.filter(function (p) { return p.show; });
            var names = {}; (L.widgets || []).forEach(function (w) { names[w.id] = w; });
            return pages.reduce(function (p, pg) {
                return p.then(function () {
                    if (pg.type === 'boys') return get('state').then(function (s) { rows.push([pg.title, 'Points page', true, s.boys.length + ' children: ' + s.boys.map(function (b) { return b.name; }).join(', ')]); });
                    if (pg.type === 'calendar') {
                        var t = new Date(), a = t.toISOString().slice(0, 10), z = new Date(t.getTime() + 7 * 864e5).toISOString().slice(0, 10);
                        return get('calendar', { start: a, end: z }).then(function (c) { var n = 0; Object.keys(c.days || {}).forEach(function (k) { n += c.days[k].length; }); rows.push([pg.title, 'Calendar', true, n + ' entries in the next week']); },
                            function (e) { rows.push([pg.title, 'Calendar', false, e.message]); });
                    }
                    return get('page', { page: pg.id }).then(function (d) {
                        L.widgets.filter(function (w) { return w.page === pg.id && w.show; }).forEach(function (w) {
                            var v = d.data[w.id], err = v && v.error, info = summary(w, v);
                            var st = !err ? true : /\b(add an?|paste an?|set up your|choose|pick|type) .*|no .* (yet|set)|key in system|not set up/i.test(err) ? 'setup' : /busy|tries again|try again later|later/i.test(err) ? 'wait' : false;
                            rows.push([pg.title, typeName(w.type), st, err || info]);
                        });
                    });
                });
            }, Promise.resolve());
        }).then(function () {
            var bad = rows.filter(function (r) { return r[2] === false; }).length, todo = rows.filter(function (r) { return r[2] === 'setup'; }).length;
            S.checkedOk = !bad; save(); renderSteps();
            out.innerHTML = (bad ? '<div class="note bad">' + bad + ' thing' + (bad > 1 ? 's' : '') + ' to look at – each has a hint below. Fix it at houserunner.app → Screens (click the widget), then run the check again.</div>'
                : '<div class="note ok">✔ Nothing is broken.' + (todo ? ' ' + todo + ' widget' + (todo > 1 ? 's are' : ' is') + ' waiting to be set up – that’s normal: set each one up when you want it (houserunner.app → Screens → click the widget).' : ' Enjoy your dashboard!') + '</div>') +
                '<table class="check"><thead><tr><th>Page</th><th>Widget</th><th></th><th>Details</th></tr></thead><tbody>' + rows.map(function (r) {
                    var k = r[2] === true ? 'ok' : r[2] === 'setup' ? 'todo' : r[2] === 'wait' ? 'wait' : 'bad';
                    return '<tr class="' + k + '"><td>' + esc(r[0]) + '</td><td>' + esc(r[1]) + '</td><td>' + { ok: '✔', todo: '○', wait: '⏳', bad: '⚠' }[k] + '</td><td>' + (k === 'todo' ? 'Not set up yet – ' : '') + esc(r[3]) + '</td></tr>';
                }).join('') + '</tbody></table>';
        }).catch(function (e) { out.innerHTML = okLine(false, e.message); });
    }
    var TYPE_NAMES = { weather: 'Weather', traffic: 'Traffic', trains: 'Trains', agenda: 'Today & tomorrow', bins: 'Bins', flights: 'Flights overhead',
        news: 'News', timer: 'Kitchen timer', photos: 'Photo slideshow', clock: 'Clock', list: 'List', countdown: 'Holiday countdown', whereabouts: 'Weasley Clock',
        bus: 'Bus stop', todo: 'To-do', memo: 'Notes', quote: 'Quote', apod: 'NASA Daily Picture', spotify: 'Spotify', words: 'Duolingo Words' };
    function typeName(t) { return TYPE_NAMES[t] || t; }
    function summary(w, v) {
        if (v == null) return 'Works on the screen itself';
        if (v.needLogin) return v.hasClient ? 'Keys saved – now Connect Spotify in the Family Admin app' : 'Add Spotify keys (the “Free API keys” step)';
        switch (w.type) {
            case 'weather': return v.now ? v.now.temp + '° and ' + (v.days || []).length + ' days of forecast' : '';
            case 'traffic': return (v.routes || []).map(function (r) { return r.name + (r.error ? ' ⚠ ' + r.error : ' ' + r.mins + ' min'); }).join(' · ');
            case 'trains': return v.from + ' → ' + v.to + ': ' + (v.services || []).length + ' trains';
            case 'bins': return (v.upcoming || []).length ? 'Next collection ' + v.upcoming[0].date : 'No collections found – check the Bins settings';
            case 'flights': return (v.planes || []).length + ' planes within ' + v.radiusMiles + ' miles right now';
            case 'news': return (v.items || []).length + ' headlines';
            case 'photos': return v.warning || (v.photos || []).length + ' photos in "' + v.title + '"';
            case 'bus': return (v.stop || '') + ' – ' + (v.departures || []).length + ' buses';
            case 'todo': case 'list': return (v.items || []).length + ' items';
            case 'apod': return v.title || '';
            case 'spotify': return v.idle ? 'Connected (nothing playing)' : v.track ? 'Playing: ' + v.track : 'Connected';
            case 'countdown': return (v.items || []).length ? 'Next: ' + v.items[0].name : 'Nothing to count down to yet';
            default: return 'OK';
        }
    }

    /* ------------------------------------------------------------ frame */

    function isDone(id) {
        return { start: connected(), connect: !!(S.screenOk && S.phoneOk), done: false,
            welcome: SOLO ? S.step > 0 || S.privacy === P.version : S.privacy === P.version && (!connected() || !!S.mode), privacy: S.privacy === P.version, sheet: connected(), publish: connected(), licence: !!(S.licOk || S.licensed), devices: !!S.screenOk, phones: !!S.phoneOk, family: !!S.familyDone, calendar: !!S.calDone,
            keys: KEYS.every(function (x) { return S.keys && S.keys[x.k] || S.skip && S.skip[x.k]; }), check: !!S.checkedOk, finish: false }[id];
    }
    /** "Publish by hand" is only for when the Sheet's menu can't publish: hidden (and not counted) unless someone opens it. */
    function pubShown() { return !!S.byHand || STEPS[S.step] && STEPS[S.step].id === 'publish'; }
    function num(i) { var p = STEPS.map(function (x) { return x.id; }).indexOf('publish'); return i > p && !pubShown() ? i - 1 : i; }
    function renderSteps() {
        $('steps').innerHTML = STEPS.map(function (st, i) {
            if (st.id === 'publish' && !pubShown()) return '';
            var part = !isDone(st.id) && (st.id === 'licence' && (S.step > i || S.licTrial) && connected() || st.id === 'connect' && (S.screenOk || S.phoneOk));     // gone past it with no key: the free trial – half done
            return '<li class="' + (i === S.step ? 'on' : '') + (isDone(st.id) ? ' done' : '') + (part ? ' part' : '') + '" data-i="' + i + '"' + (part ? ' title="No licence key yet – the 14-day free trial. Add your key later."' : '') + '><span class="n">' + (isDone(st.id) ? '✔' : part ? '½' : st.id === 'finish' || st.id === 'done' ? '🏁' : SOLO || STEPS !== NEW ? (st.id === 'welcome' ? '👋' : num(i)) : num(i) + 1) + '</span>' + esc(st.title) + '</li>';
        }).join('');
    }
    function render() {
        if (window.hrHanded) return;     // handed back to the first setup tab: this one just says so (loading in the background mustn't redraw it)
        if (!render.booted) { render.booted = true; S.familySaving = false; }      // the first drawing after opening the page: a family save can't still be on its way
        if (!SOLO && S.stepsV !== 2) { if (S.step) S.step++; S.stepsV = 2; }      // a Welcome step was added in front (2026.11.341)
        S.step = Math.max(0, Math.min(STEPS.length - 1, S.step || 0)); save();
        var st = STEPS[S.step];
        // a message from the last page ("press Next…") doesn't belong on this one
        if (render.was !== S.step) { var tt = $('toast'); if (tt) { clearTimeout(toast.h); tt.className = 'toast'; } render.was = S.step; }
        var pg = $('page'); pg.onclick = pg.oninput = pg.onchange = null; pg.classList.remove('show-match');
        $('page').innerHTML = st.render().replace(/<h1>\d+\.\s*/, S.step && st.id !== 'finish' && st.id !== 'done' && !SOLO && STEPS !== NEW ? '<h1>' + num(S.step) + '. ' : '<h1>');
        if (st.wire) st.wire();
        $('back').style.visibility = S.step ? 'visible' : 'hidden';
        $('next').style.visibility = S.step < STEPS.length - 1 ? 'visible' : 'hidden';
        $('next').textContent = S.step === 0 ? (STEPS === NEW ? 'Let’s start →' : 'Start →') : 'Next →';
        var ok = !st.ready || st.ready();
        $('next').classList.toggle('off', !ok);
        $('next').title = ok ? '' : st.blocked || '';
        $('where').textContent = st.id === 'finish' || st.id === 'done' || SOLO ? '' : STEPS === NEW ? 'Step ' + (num(S.step) + 1) + ' of ' + (STEPS.length - (pubShown() ? 1 : 2))
            : st.id === 'welcome' ? '' : 'Step ' + num(S.step) + ' of ' + (STEPS.length - (pubShown() ? 2 : 3));
        if (SOLO) { $('back').style.visibility = 'hidden'; $('next').style.visibility = 'visible'; $('next').classList.remove('off'); $('next').textContent = 'Done – back to Setup'; }
        renderSteps();
        if (render.top !== S.step) { render.top = S.step; window.scrollTo(0, 0); }      // a new step starts at the top; changes on the same step keep your place
    }
    /** Steps that need something first (privacy accepted, connected) can't be skipped past. */
    function canLeave(i) { var st = STEPS[i]; return !st.ready || st.ready(); }
    function go(i) {
        for (var k = 0; k < i; k++) if (!canLeave(k)) {
            // Not connected yet: stay on "Make your Sheet" (the by-hand way only when asked for) – this page notices by itself when it's done
            if ((STEPS[k].id === 'publish' || STEPS[k].id === 'start') && !S.byHand && !connected()) { S.step = STEPS[k].id === 'start' ? k : k - 1; render(); toast('Not connected yet – follow the step window to the end (▶ Back to HouseRunner setup). This page carries on by itself once it says Published ✅.', true); return; }
            if (STEPS[k].id === 'start' && S.byHand) k = PUB;      // publishing by hand: stay on that page
            S.step = k; render(); toast(STEPS[k].blocked, true);
            var ub = $('url'); if (ub) { ub.scrollIntoView({ block: 'center' }); ub.focus(); }
            return;
        }
        S.step = i;
        if (STEPS[i] && STEPS[i].id === 'check') S.autoCheck = true;
        if (STEPS[i] && (STEPS[i].id === 'family' || STEPS[i].id === 'calendar')) FAM = null;   // start from what's saved (read once, kept up to date by each save)
        render();
    }
    $('steps').onclick = function (e) { var li = e.target.closest('[data-i]'); if (li) go(+li.getAttribute('data-i')); };
    $('back').onclick = function () { S.step -= S.step - 1 === PUB && (connected() || !S.byHand) ? 2 : 1; render(); };
    // Connected in another tab (the Sheet's "Open HouseRunner" opens a new one): this tab catches up too
    // The setup tabs talk on one channel: "anyone" (a tab the Sheet just opened asks whether the setup tab is still open) → "here"
    var HRB = { postMessage: function () {} }; try { HRB = new BroadcastChannel('hr-setup'); } catch (e) { /* older browser */ }
    var hrbListen = function (e) {
        if (e && e.data === 'anyone') { try { HRB.postMessage('here'); } catch (x) { /* fine */ } }
        else if (e && e.data === 'connect') takeOver();
        else catchUp();
    };
    /** The Sheet's "Open HouseRunner" opened a new tab, which handed over to this one: connect here, and carry on here. */
    var takeOver = function () {
        if (window.hrConnecting) return;
        var mine = S.step; S = load(); S.step = mine;
        ADM = null; LICP = null; window.hrCopiedNow = false; window.hrConnecting = true; render();
        try { window.focus(); } catch (e) { /* the browser decides */ }
        var tries = 0;
        (function one() {
            connect(true).then(function (ok) {
                if (ok) {
                    if (!S.mode) S.mode = 'new';
                    var ids = STEPS.map(function (x) { return x.id; });
                    S.step = SOLO ? S.step : ids.indexOf(S.privacy === P.version ? (S.licOk || S.licensed ? 'family' : 'licence') : 'welcome'); save();
                    arrived();
                    if (!ADM) loadAdm(); licenceNow();
                    flashTitle();
                } else if (++tries <= 24) setTimeout(one, 5000);
                else { window.hrConnecting = false; render(); toast('Your Sheet isn’t answering yet – wait a minute, then click ▶ Back to HouseRunner setup again on the “Published!” page', true); }
            });
        })();
    };
    /** Draw the eye back to this tab: its name blinks "✅ Carry on here" until it's looked at, then settles back to "HouseRunner setup".
     *  One at a time (two at once used to leave the tab stuck on "Carry on here"). */
    var flashTitle = function () {
        var BASE = 'HouseRunner setup', n = 0;
        clearInterval(flashTitle.t);
        flashTitle.t = setInterval(function () { document.title = ++n % 2 ? '✅ Carry on here – HouseRunner setup' : BASE; if (n > 11 || !document.hidden) { clearInterval(flashTitle.t); document.title = BASE; } }, 900);
    };
    var arrived = function () {
        if (window.HRFloat) HRFloat.at('back');      // the step window shows its last step (close the other tabs), then closes
        toast('Connected to your HouseRunner Google Sheet \u2705');
        window.hrArrived = true; window.hrConnecting = false; render();
        var pg = $('page'); if (pg && !pg.querySelector('.arrived')) pg.insertAdjacentHTML('afterbegin', '<div class="note ok arrived">✅ <b>Your Google Sheet is published and connected – that part’s done.</b> Now close the 3 Google tabs (your Sheet, Apps Script and “Published”) – keep just this one. ' +
            'Carry on with this step, then press <b>Next →</b> at the bottom right.</div>');
        $('next').classList.add('pulse'); setTimeout(function () { $('next').classList.remove('pulse'); }, 12000);
    };
    var handedOver = function () {
        window.hrHanded = true;
        $('page').innerHTML = '<div class="card big moved"><h1>↩ Back to your setup tab…</h1><p class="lead">Setup carries on in the <b>HouseRunner setup tab</b> you started in – this tab closes by itself. If you land on your Sheet, close its tab too.</p>' +
            '<button class="btn ghost" id="suHere">Carry on in this tab instead</button></div>';
        $('next').style.visibility = 'hidden'; $('back').style.visibility = 'hidden';
        $('suHere').onclick = function () { window.hrHanded = false; $('next').style.visibility = ''; $('back').style.visibility = ''; HRB.onmessage = hrbListen; render(); arrived(); };
        setTimeout(function () { try { window.close(); } catch (e) { /* not allowed: the message says what to do */ } }, 900);
    };
    var catchUp = function () {
        if (window.hrHanded) return;      // this tab handed over to the one the user started in
        var was = connected(), mine = S.step, draftU = S.urlDraft; S = load(); S.step = mine; if (draftU != null) S.urlDraft = draftU;   // this tab stays on the page it shows
        if (!was && connected()) {
            // The Sheet's "Open HouseRunner" just connected (in a tab that closes itself): this tab – the one the user started in – carries on
            ADM = null; LICP = null; window.hrCopiedNow = false;
            if (!S.mode) S.mode = 'new';
            var ids = STEPS.map(function (x) { return x.id; });
            S.step = SOLO ? S.step : ids.indexOf(S.privacy === P.version ? (S.licOk || S.licensed ? 'family' : 'licence') : 'welcome'); save();
            render(); arrived();
            try { window.focus(); } catch (e) { /* the browser decides */ }
            flashTitle();
        }
    };
    window.addEventListener('storage', function (e) { if (e.key === KEY) catchUp(); });
    window.addEventListener('focus', catchUp);
    document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('[data-byhand]')) { S.byHand = true; S.step = PUB; render(); } });
    // "Make my copy" clicked: remembered, so a second click warns that a Sheet was already made
    document.addEventListener('click', function (e) {
        var c = e.target.closest && e.target.closest('#copyGo'); if (!c) return;
        if (window.HRFloat) HRFloat.at('copied');      // the step window (if it's open) moves on to "Copy document?" – it can't be opened by this click too: the copy needs it
        delete S.familyDone; delete S.calDone; delete S.licOk; delete S.licensed; FAM = null;      // saved into the last Sheet, not this new one (the address and country stay – same home)
        S.copiedAt = Date.now(); S.copyGone = false; window.hrCopiedNow = true; save(); setTimeout(render, 500);   // this visit's copy: no "you started before" note   // no pop-up: a second copy is offered as its own button
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) catchUp(); });
    try { HRB.onmessage = hrbListen; } catch (e) { /* older browser: the others do it */ }
    // …and in case the browser held back those messages (a tab in the background often is): look every few seconds as well
    setInterval(function () { if (!connected()) { var s2 = load(); if (s2.url && s2.code && s2.connected) catchUp(); } }, 3000);
    // Waiting at "Make your Sheet": if it already knows the Sheet's address but couldn't reach it (Google can be slow to
    // answer, especially first thing in the morning), quietly try again every 10 seconds – no need to press anything.
    var retrying = false;
    setInterval(function () {
        if (retrying || connected() || !S.url || !S.code || document.hidden || !STEPS[S.step] || !/^(sheet|start)$/.test(STEPS[S.step].id)) return;
        retrying = true;
        connect(true).then(function (ok) { retrying = false; if (ok) { toast('Connected to your HouseRunner Google Sheet \u2705'); $('next').onclick(); } }, function () { retrying = false; });
    }, 10000);
    // A setup tab left open from an older release: when you come back to it, it reloads itself with the newest one
    // (your progress is kept in this browser), so it never runs out-of-date steps. Only on steps with nothing typed in.
    var MYV = ((document.currentScript && /[?&]v=(\d+)/.exec(document.currentScript.src)) || [])[1] || '';
    var freshen = function () {
        if (!MYV || document.hidden || !STEPS[S.step] || !/^(welcome|privacy|sheet|publish|finish|start|done)$/.test(STEPS[S.step].id)) return;
        fetch('../../version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (v) {
            var now = v && String(v.app || '').replace(/\D/g, '');
            if (now && now.length === MYV.length && now > MYV) location.reload();
        }).catch(function () { /* offline – fine */ });
    };
    window.addEventListener('focus', freshen);
    document.addEventListener('visibilitychange', freshen);
    // The menu in the Sheet publishes and connects in one go, so once connected "Publish & connect" is skipped going forwards and back
    var PUB = STEPS.map(function (x) { return x.id; }).indexOf('publish');
    $('next').onclick = function () { if (SOLO) { location.href = '../../#/tools'; return; } go(S.step + 1 === PUB && (connected() || !S.byHand) ? PUB + 1 : S.step + 1); };
    document.addEventListener('click', function (e) {
        var c = e.target.closest('[data-copy]');
        if (c) { var t = $(c.getAttribute('data-copy')); navigator.clipboard.writeText(t.value).then(function () { toast('Copied'); }, function () { t.select(); toast('Press Ctrl+C to copy'); }); }
        var f = e.target.closest('[data-copyfile]');
        if (f) {
            fetch(f.getAttribute('data-copyfile'), { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(); return r.text(); })
                .then(function (txt) { return navigator.clipboard.writeText(txt); })
                .then(function () { toast('Code copied – now paste it into the editor (Ctrl+V)'); }, function () { toast('Couldn’t copy – use Download instead', true); });
        }
    });
    /* ------------------------------------------------------------ start */
    // Opened from the Sheet's menu (or an update link): …/setup/#api=…&code=…  – connect straight away.
    (function boot() {
        var h = location.hash.replace(/^#/, ''), p = {};
        h.split('&').forEach(function (kv) { var x = kv.split('='); if (x[0]) { try { p[x[0]] = decodeURIComponent(x.slice(1).join('=')); } catch (e) { /* skip */ } } });
        if (location.hash && history.replaceState) history.replaceState(null, '', location.pathname);
        var wantUpdate = 'update' in p, goTo = p.go || '';
        if (!SOLO && goTo) goTo = ({ privacy: 'welcome', devices: 'connect', phones: 'connect', keys: 'done', check: 'done', finish: 'done', sheet: 'start' })[goTo] || goTo;
        if (goTo === 'welcome') { delete S.mode; save(); }      // the whole wizard on this dashboard: ask again what to do
        // Moving from another Google account: remember the moving pack until the new dashboard is connected.
        // A licence key from the order email's link: filled in (and checked) once the Sheet is connected.
        if (p.key) { S.licKey = p.key; save(); window.hrKeyFromLink = true; }
        // Started from a new screen's QR code: connect that screen once this family is set up.
        if (p.pair) { S.pairCode = p.pair; save(); }
        if (p.pack) { S.pack = p.pack.replace(/[^\w-]/g, ''); S.packFrom = p.packFrom || ''; save(); setTimeout(function () { toast('Moving your dashboard: set up this new one as usual – at “Publish & connect” you’ll bring everything across'); }, 600); }
        // From the Sheet's "Published!" page only the address comes: the access code is then collected once ("claim")
        if (p.api && (p.code || p.from === 'sheet')) {
            var pc = p.code || (p.api === S.url ? S.code : '');
            var changed = p.api !== S.url || pc !== S.code;
            S.url = p.api; S.code = pc; if (changed) S.connected = false; if (changed && p.from === 'sheet') { delete S.familyDone; delete S.calDone; FAM = null; }   // a different Sheet: its family isn't saved yet
            save();
        }
        if (p.from === 'sheet' && p.api && !SOLO) {
            $('page').innerHTML = '<div class="card big"><h1>⏳ One moment…</h1><p class="lead">Finding your HouseRunner setup tab.</p></div>';
            var heard = false;
            try {
                HRB.onmessage = function (e) { if (e.data === 'here' && !heard) { heard = true; HRB.postMessage('connect'); handedOver(); } };
                HRB.postMessage('anyone');
            } catch (e) { /* older browser: carry on here */ }
            setTimeout(function () { if (!heard) { HRB.onmessage = hrbListen; boot2(); } }, 700);
            return;
        }
        boot2();
        // Setup already open in another tab (opened twice, or from an old link)? Say so, so there's only ever one to follow.
        if (!SOLO) try {
            var dup = new BroadcastChannel('hr-setup-tabs'), seen = false;
            dup.onmessage = function (e) {
                if (e.data === 'who') dup.postMessage('me');
                else if (e.data === 'me' && !seen && !window.hrHanded) {
                    seen = true;
                    var bn = document.createElement('div');
                    bn.className = 'note'; bn.id = 'dupTab';
                    bn.style.cssText = 'position:sticky;top:0;z-index:50;margin:0 0 12px';
                    bn.innerHTML = '⚠️ <b>HouseRunner setup is already open in another tab.</b> Use that one and close this tab – or <a href="#" id="dupHere">use this tab instead</a>.';
                    var pg = $('page'); pg.parentNode.insertBefore(bn, pg);
                    $('dupHere').onclick = function (ev) { ev.preventDefault(); bn.remove(); dup.postMessage('mine'); };
                } else if (e.data === 'mine') {
                    var b2 = document.getElementById('dupTab'); if (b2) b2.remove();
                    S = load(); render();       // the other tab carries on – pick up where it got to if this one comes back
                }
            };
            dup.postMessage('who');
        } catch (e) { /* older browser */ }
        function boot2() {
        render();
        var after = function () {
            if (p.from === 'sheet') window.hrConnecting = false;      // connected (or given up): the right step is drawn just below
            var ids = STEPS.map(function (x) { return x.id; });
            if (goTo && ids.indexOf(goTo) >= 0 && connected()) { if (goTo === 'family' || goTo === 'calendar') { ADM = null; FAM = null; } S.step = S.privacy === P.version || SOLO ? ids.indexOf(goTo) : ids.indexOf(SOLO ? 'privacy' : 'welcome'); if (goTo === 'check') S.autoCheck = true; }
            else if (wantUpdate) S.step = ids.indexOf(SOLO ? 'check' : 'done');
            else if (p.from === 'sheet' && connected()) {
                if (!S.mode) S.mode = 'new';     // just made from the Sheet: no "change or start again" question
                S.step = S.privacy === P.version ? ids.indexOf(S.licOk || S.licensed ? 'family' : 'licence') : ids.indexOf(SOLO ? 'privacy' : 'welcome');
            }
            render();
            if (p.from === 'sheet' && connected()) arrived();      // no setup tab to go back to: carry on in this one
        };
        // From the Sheet's "Published ✅": a dashboard published a moment ago can take a minute to answer, so keep trying
        var patient = function () {
            var tries = 0, pg = function () { return $('page'); };
            var one = function () {
                return connect(true).then(function (ok) {
                    var w = document.getElementById('suWait');
                    if (ok) { if (w) w.remove(); return true; }
                    var why = S.lastConnErr ? ' <span class="mute small">(' + esc(S.lastConnErr) + ')</span>' : '';
                    if (w && why && w.innerHTML.indexOf('mute small') < 0) w.insertAdjacentHTML('beforeend', why);
                    if (++tries > 24) { if (w) w.innerHTML = '⚠ Your Sheet isn’t answering yet. Click <b>▶ Back to HouseRunner setup</b> again on the “Published!” page – or in your Sheet, click <b>🏠 HouseRunner</b> and its first menu item.'; return false; }
                    if (!w && pg()) pg().insertAdjacentHTML('afterbegin', '<div class="note" id="suWait">⏳ <b>Connecting to your Sheet…</b> Google can take up to a minute after publishing – this page keeps trying by itself.</div>');
                    return new Promise(function (r) { setTimeout(r, 5000); }).then(one);
                });
            };
            return one();
        };
        if (p.from === 'sheet' && p.api && !connected()) { window.hrConnecting = true; render(); }
        var pending = (p.api && (p.code || p.from === 'sheet')) ? (p.from === 'sheet' ? patient() : connect(true)) : Promise.resolve();
        // Read the Sheet (family, calendar) and the licence in the background, so the steps open straight away
        var ahead = function () { if (connected()) { if (!ADM) loadAdm(); licenceNow(); } };
        pending.then(refreshVersions).then(after, after).then(ahead, ahead);
        }
    })();
})();
