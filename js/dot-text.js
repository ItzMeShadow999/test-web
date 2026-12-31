/* Dot-matrix "Shadow" wordmark for the footer.
   Needs a <div id="dot-text"></div> on the page. Its layout rules (.dot-text) live in style.css.
   - Dots twinkle (glow up and dim) on their own, random ones flare, a soft light sweeps across.
   - The cursor lights dots up in the accent color, swells them, and pushes them away a little.
   To change the word, edit TEXT. To change the accent, edit ACCENT. */
(function () {
  var host = document.getElementById("dot-text");
  if (!host) return;

  var TEXT = "Shadow";
  var ACCENT = [239, 75, 58];      // matches the site's red logo mark
  var FONT = '700 100px "Space Grotesk", system-ui, sans-serif';
  var TRACK = 0.05;                // extra letter spacing, in em
  var RADIUS = 120;                // cursor reach in px
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var canvas = document.createElement("canvas");
  host.appendChild(canvas);
  var ctx = canvas.getContext("2d");

  var dots = [], W = 0, H = 0, dpr = 1;
  var mouse = { x: -9999, y: -9999 };
  var visible = true, raf = 0, start = performance.now();

  function build() {
    var w = host.clientWidth;
    if (!w) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    // Lay the word out letter by letter so it can have a little extra tracking.
    var m = document.createElement("canvas").getContext("2d");
    var chars = TEXT.split("");
    function measure(px) {
      m.font = FONT.replace("100px", px + "px");
      var ws = chars.map(function (ch) { return m.measureText(ch).width; });
      var total = ws.reduce(function (a, b) { return a + b; }, 0) + TRACK * px * (chars.length - 1);
      return { ws: ws, total: total };
    }
    var fs = Math.min((100 * w * 0.985) / measure(100).total, 360);
    var meas = measure(fs);
    var mm = m.measureText(TEXT);
    var asc = mm.actualBoundingBoxAscent, desc = mm.actualBoundingBoxDescent;

    // About 16 dot rows from the top of the tallest letter to the baseline.
    var cell = Math.max(5, asc / 16);
    var pad = cell;
    var h = Math.ceil(asc + desc + pad * 2);

    var off = document.createElement("canvas");
    off.width = w; off.height = h;
    var o = off.getContext("2d");
    o.font = m.font;
    o.textAlign = "left";
    o.textBaseline = "alphabetic";
    o.fillStyle = "#fff";
    var x = (w - meas.total) / 2;
    chars.forEach(function (ch, i) {
      o.fillText(ch, x, pad + asc);
      x += meas.ws[i] + TRACK * fs;
    });
    var data = o.getImageData(0, 0, w, h).data;

    var cols = Math.floor(w / cell), rows = Math.floor(h / cell);
    var ox = (w - cols * cell) / 2;
    dots = [];
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        // Average a 3x3 patch of the cell for a coverage value.
        var sum = 0;
        for (var j = 0; j < 3; j++) {
          for (var i = 0; i < 3; i++) {
            var px = Math.floor(ox + c * cell + ((i + 0.5) * cell) / 3);
            var py = Math.floor(r * cell + ((j + 0.5) * cell) / 3);
            sum += data[(py * w + px) * 4 + 3];
          }
        }
        var cov = sum / (9 * 255);
        if (cov < 0.4) continue;
        dots.push({
          x: ox + c * cell + cell / 2,
          y: r * cell + cell / 2,
          cov: cov,                                   // edge dots are smaller and dimmer
          r: cell * (0.17 + 0.13 * cov) * (0.9 + Math.random() * 0.2),
          phase: Math.random() * Math.PI * 2,
          speed: 0.5 + Math.random() * 1.6,
          flare: 0, dx: 0, dy: 0
        });
      }
    }

    W = w; H = h;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(0);
  }

  function draw(t) {
    ctx.clearRect(0, 0, W, H);

    // A wide band of light drifting left to right, then a pause.
    var sweepX = ((t * 0.00007) % 1.6 - 0.3) * W;

    // Randomly set a few dots to flare each frame.
    if (!reduceMotion) {
      if (Math.random() < 0.15) {
        var pick = dots[(Math.random() * dots.length) | 0];
        if (pick) pick.flare = 1;
      }
    }

    for (var k = 0; k < dots.length; k++) {
      var d = dots[k];
      var twinkle = reduceMotion ? 0.5 : 0.5 + 0.5 * Math.sin(t * 0.001 * d.speed + d.phase);
      var b = (0.16 + 0.22 * twinkle) * (0.55 + 0.45 * d.cov);

      var sw = (d.x - sweepX) / (W * 0.09);
      b += 0.32 * Math.exp(-sw * sw);

      b += d.flare * 0.75;
      d.flare *= 0.965;

      // Cursor influence.
      var vx = d.x - mouse.x, vy = d.y - mouse.y;
      var dist = Math.sqrt(vx * vx + vy * vy);
      var inf = dist < RADIUS ? Math.pow(1 - dist / RADIUS, 2) : 0;
      var tx = 0, ty = 0;
      if (inf > 0 && dist > 0.1) { tx = (vx / dist) * inf * 16; ty = (vy / dist) * inf * 16; }
      d.dx += (tx - d.dx) * 0.14;
      d.dy += (ty - d.dy) * 0.14;

      b = Math.min(1, b + inf * 0.7);
      var mix = Math.min(1, inf * 1.3);
      var v = 255 * b;
      var cr = v + (ACCENT[0] - v) * mix;
      var cg = v + (ACCENT[1] - v) * mix;
      var cb = v + (ACCENT[2] - v) * mix;

      ctx.fillStyle = "rgb(" + (cr | 0) + "," + (cg | 0) + "," + (cb | 0) + ")";
      ctx.beginPath();
      ctx.arc(d.x + d.dx, d.y + d.dy, d.r * (1 + inf * 0.9 + d.flare * 0.35), 0, 6.2832);
      ctx.fill();
    }
  }

  function loop(now) {
    if (!visible) { raf = 0; return; }
    draw(now - start);
    raf = requestAnimationFrame(loop);
  }
  function play() { if (!raf && !reduceMotion) raf = requestAnimationFrame(loop); }

  function setMouse(e) {
    var rect = canvas.getBoundingClientRect();
    mouse.x = e.clientX - rect.left;
    mouse.y = e.clientY - rect.top;
    if (reduceMotion) draw(0);
  }
  function clearMouse() { mouse.x = mouse.y = -9999; if (reduceMotion) draw(0); }

  window.addEventListener("pointermove", setMouse, { passive: true });
  window.addEventListener("pointerdown", setMouse, { passive: true });
  document.addEventListener("pointerleave", clearMouse);
  window.addEventListener("blur", clearMouse);
  canvas.addEventListener("pointerup", function (e) { if (e.pointerType === "touch") clearMouse(); });

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting;
      if (visible) play();
    }).observe(host);
  }

  var resizeTimer;
  function onResize() { clearTimeout(resizeTimer); resizeTimer = setTimeout(function () { build(); play(); }, 120); }
  if ("ResizeObserver" in window) new ResizeObserver(onResize).observe(host);
  else window.addEventListener("resize", onResize);

  // Wait for the site font so the letter shapes match, then start.
  var ready = document.fonts && document.fonts.load
    ? document.fonts.load(FONT).catch(function () {})
    : Promise.resolve();
  ready.then(function () { build(); play(); });
})();
