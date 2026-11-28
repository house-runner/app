/* Drag to scroll, for screens whose touchscreen reaches the browser as a mouse (a Raspberry Pi's, often): pressing and
 * dragging a list moves it, as a finger does on a phone. A real touch scrolls by itself and is left alone; a short press
 * is still a tap. Only areas that actually scroll are moved. */
(function () {
    var T = 8, st = null, dragged = false;
    function scroller(el) {
        for (; el && el !== document.body; el = el.parentElement) {
            var cs = getComputedStyle(el);
            var y = /auto|scroll/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 2;
            var x = /auto|scroll/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 2;
            if (y || x) return { el: el, x: x && !y, both: x && y };
        }
        return null;
    }
    document.addEventListener('pointerdown', function (e) {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        if (e.target.closest('input, textarea, select, [contenteditable], .osk, .cs-wrap')) return;      // the calendar strip drags itself
        var s = scroller(e.target); if (!s) return;
        st = { s: s, x: e.clientX, y: e.clientY, l: s.el.scrollLeft, t: s.el.scrollTop, on: false }; dragged = false;
    }, true);
    document.addEventListener('pointermove', function (e) {
        if (!st) return;
        var dx = e.clientX - st.x, dy = e.clientY - st.y;
        if (!st.on && Math.max(Math.abs(dx), Math.abs(dy)) < T) return;
        st.on = true; dragged = true;
        if (st.s.x || st.s.both) st.s.el.scrollLeft = st.l - dx;
        if (!st.s.x) st.s.el.scrollTop = st.t - dy;
        e.preventDefault();
    }, true);
    document.addEventListener('pointerup', function () { st = null; }, true);
    document.addEventListener('pointercancel', function () { st = null; dragged = false; }, true);
    // A drag isn't a tap: don't press the button the drag started on
    document.addEventListener('click', function (e) { if (dragged) { dragged = false; e.preventDefault(); e.stopPropagation(); } }, true);
})();
