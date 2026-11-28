/* Emoji where the computer has none (a Raspberry Pi straight out of the box shows them as empty boxes):
   test whether a colour emoji draws, and if not, use Google's Noto Color Emoji – the browser downloads only
   the pieces for the emoji actually on screen. Computers that already have emoji (Windows, Mac, phones) are left alone. */
(function () {
    try {
        var c = document.createElement('canvas'); c.width = c.height = 24;
        var x = c.getContext('2d'); x.textBaseline = 'top'; x.font = '20px sans-serif'; x.fillStyle = '#000'; x.fillText('😀', 0, 0);
        var d = x.getImageData(0, 0, 24, 24).data;
        for (var i = 0; i < d.length; i += 4) if (d[i + 3] && (Math.abs(d[i] - d[i + 1]) > 20 || Math.abs(d[i + 1] - d[i + 2]) > 20)) return;   // colour: emoji work
    } catch (e) { return; }
    // Google's emoji font, also under the name the dashboard's text asks for first ("Segoe UI" – absent on a Pi), so emoji
    // inside any text use it, while letters still fall through to the Pi's own font
    fetch('https://fonts.googleapis.com/css2?family=Noto+Color+Emoji&display=swap').then(function (r) { return r.text(); }).then(function (css) {
        var s = document.createElement('style');
        s.textContent = css + '\n' + css.replace(/font-family:\s*'Noto Color Emoji'/g, "font-family: 'Segoe UI'");
        document.head.appendChild(s); document.documentElement.classList.add('emoji-font');
    }).catch(function () {
        // couldn't read it: load it plainly, and add it to the end of the main text's fonts
        var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Noto+Color+Emoji&display=swap'; document.head.appendChild(l);
        var s = document.createElement('style'); s.textContent = 'body { font-family: "Segoe UI", system-ui, -apple-system, Roboto, sans-serif, "Noto Color Emoji"; }'; document.head.appendChild(s);
        document.documentElement.classList.add('emoji-font');
    });
})();
