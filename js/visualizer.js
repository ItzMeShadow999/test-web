/* -------------------------------------------------------
   Waveform visualizer, driven by a precomputed JSON (see analyze.py)
   and synced to the real SoundCloud embed's playback position.

   No audio is analyzed in the browser and no audio file is fetched
   here — this only draws bars from numbers already baked into
   waveform.json, timed against the widget's own PLAY_PROGRESS event.

   Waveform file format: a small precomputed binary, not JSON — see
   audio/convert_waveform.py, which builds one of these from the old
   JSON shape (kept only as the intermediate the analyzer script still
   emits). Layout: byte 0 = fps, byte 1 = band count, then one byte per
   amplitude sample (0-255, linearly mapped from the original 0-1
   float), frame-major — i.e. all of frame 0's bands, then frame 1's,
   and so on. Frame count is implicit: (file length - 2) / bands. This
   is ~18x smaller than the equivalent JSON (no float-text overhead,
   no per-value punctuation) and gzips further on top of that.

   Markup:
     <canvas class="sc-visualizer" data-waveform="waveform.bin"></canvas>

   Pair it with a .sc-player (see soundcloud-player.js) that shares
   the same track, and call SCVisualizer.attach(canvas, widget) once
   that player's widget is ready — see USAGE.md.

   Playlists: one SCVisualizer instance is reused across an entire
   playlist. Call setWaveform(url) whenever the player switches to a
   different track — it loads that track's file and resets the drawn
   position back to 0 so bars don't flash the previous track's shape
   for a frame. attach(widget) is still called once per new SC.Widget
   (soundcloud-player.js rebuilds the widget on every track switch).
------------------------------------------------------- */
(function () {
  function SCVisualizer(canvas, waveformUrl) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.fps = 30;
    this.bands = 0;
    this.bytes = null; // Uint8Array of quantized amplitude samples, frame-major
    this.widget = null;
    this.raf = null;
    this.dpr = window.devicePixelRatio || 1;

    this._resize = this._resize.bind(this);
    this._loop = this._loop.bind(this);

    this._resize();
    window.addEventListener("resize", this._resize);

    if (waveformUrl) this.setWaveform(waveformUrl);
  }

  // Point the visualizer at a new track's precomputed waveform file.
  // Safe to call before or after attach(); clears the currently drawn
  // frame so bars don't render the old track's data mid-switch.
  SCVisualizer.prototype.setWaveform = function (waveformUrl) {
    this.bytes = null;
    this._positionMs = 0;
    fetch(waveformUrl)
      .then(function (r) { return r.arrayBuffer(); })
      .then((function (buf) {
        var raw = new Uint8Array(buf);
        this.fps = raw[0] || 30;
        this.bands = raw[1] || 0;
        this.bytes = raw.subarray(2);
      }).bind(this))
      .catch((function (err) {
        console.error("SCVisualizer: failed to load " + waveformUrl, err);
      }).bind(this));
  };

  SCVisualizer.prototype._resize = function () {
    var rect = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(1, rect.width * this.dpr);
    this.canvas.height = Math.max(1, rect.height * this.dpr);
  };

  // Call once your SC.Widget instance fires READY. Position is driven by an
  // active poll of the widget's real position (widget.getPosition()) rather
  // than by PLAY_PROGRESS alone: that event is only a nice-to-have fast path
  // here, since in practice it can fire late, get throttled, or not fire at
  // all (seen e.g. under some browsers/hosting setups) — any of which would
  // otherwise leave the bars pinned on frame 0 forever. Polling means the
  // bars keep advancing regardless of whether that event ever shows up.
  SCVisualizer.prototype.attach = function (widget) {
    this.widget = widget;
    this._playing = false;
    this._positionMs = 0;

    if (this._posTimer) clearInterval(this._posTimer);
    this._posTimer = setInterval((function () {
      if (!this.widget) return;
      this.widget.getPosition((function (ms) {
        this._positionMs = ms;
      }).bind(this));
    }).bind(this), 100);

    widget.bind(SC.Widget.Events.PLAY, (function () { this._playing = true; this._start(); }).bind(this));
    widget.bind(SC.Widget.Events.PAUSE, (function () { this._playing = false; }).bind(this));
    widget.bind(SC.Widget.Events.FINISH, (function () {
      this._playing = false;
      this._positionMs = 0;
    }).bind(this));
    // Fast-path: apply it immediately when it does fire, so there's no
    // visible 100ms lag on top of the poll above.
    widget.bind(SC.Widget.Events.PLAY_PROGRESS, (function (e) {
      this._positionMs = e.currentPosition;
    }).bind(this));

    this._start();
  };

  // Stop the position poll — call this if you ever tear down a visualizer
  // instance for good (not needed on a normal track switch, since attach()
  // clears the previous timer itself before starting a new one).
  SCVisualizer.prototype.detach = function () {
    if (this._posTimer) {
      clearInterval(this._posTimer);
      this._posTimer = null;
    }
    this.widget = null;
  };

  SCVisualizer.prototype._start = function (force) {
    if (this.raf && !force) return;
    if (this.raf) { cancelAnimationFrame(this.raf); this.raf = null; }
    this._loop();
  };

  // Call after the tab/page becomes visible again (see the visibilitychange
  // listener in soundcloud-player.js). Some browsers silently drop a
  // backgrounded requestAnimationFrame handle instead of just throttling it,
  // which would otherwise leave _start()'s "already running" guard fooled by
  // a this.raf that no longer points at anything live. Forces a clean,
  // single restart either way.
  SCVisualizer.prototype.resume = function () {
    this._start(true);
  };

  SCVisualizer.prototype._loop = function () {
    // A single bad frame must not kill the loop permanently: _start() treats
    // a non-null this.raf as "already running" and won't restart it, so if
    // this.raf never got reassigned below, the visualizer would be dead for
    // the rest of the page's life.
    try {
      this._draw();
    } catch (err) {
      console.error("SCVisualizer: draw failed, will retry next frame", err);
    }
    try {
      this._drawStrip();
    } catch (err) {
      console.error("SCVisualizer: strip draw failed, will retry next frame", err);
    }
    this.raf = requestAnimationFrame(this._loop);
  };

  // Optional second canvas: the mobile-only full-width strip that hangs off the
  // bottom of the header (see .sc-strip in sc-player.css). It is display:none on
  // desktop, so _drawStrip() bails out on its first line there.
  SCVisualizer.prototype.setStrip = function (canvas) {
    this.strip = canvas;
    this.sctx = canvas.getContext("2d");
  };

  SCVisualizer.prototype._drawStrip = function () {
    var c = this.strip;
    if (!c) return;
    var rect = c.getBoundingClientRect();
    if (!rect.width) return; // hidden (desktop): nothing to do

    var dpr = this.dpr;
    var w = Math.round(rect.width * dpr);
    var h = Math.round(rect.height * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }

    var ctx = this.sctx;
    ctx.clearRect(0, 0, w, h);

    var style = getComputedStyle(document.documentElement);
    var accent = (style.getPropertyValue("--accent") || "#ef4b3a").trim();
    var alpha = this._playing ? 1 : 0.35;
    var line = Math.max(1, Math.round(dpr));

    // thin baseline along the header edge
    ctx.fillStyle = accent;
    ctx.globalAlpha = alpha * 0.9;
    ctx.fillRect(0, 0, w, line);

    var bands = this.bands;
    if (!this.bytes || !bands) { ctx.globalAlpha = 1; return; }
    var frameCount = Math.floor(this.bytes.length / bands);
    if (!frameCount) { ctx.globalAlpha = 1; return; }
    var frameIndex = Math.min(frameCount - 1, Math.floor((this._positionMs / 1000) * this.fps));
    var offset = frameIndex * bands;

    // Bars hang DOWN from the baseline, mirrored left/right: bass in the middle,
    // highs toward both edges.
    var step = 4 * dpr;
    var n = Math.max(2, Math.floor(w / step));
    var barW = step * 0.55;
    var r = barW / 2;
    ctx.globalAlpha = alpha;
    for (var i = 0; i < n; i++) {
      var t = i / (n - 1);
      var m = 1 - Math.abs(2 * t - 1);          // 0 at edges, 1 at centre
      var pos = (1 - m) * (bands - 1);          // centre -> band 0, edges -> last band
      var lo = Math.floor(pos);
      var hi = Math.min(bands - 1, lo + 1);
      var f = pos - lo;
      var v = (this.bytes[offset + lo] * (1 - f) + this.bytes[offset + hi] * f) / 255;
      var barH = Math.max(2 * dpr, v * (h - line));
      var x = i * step + (step - barW) / 2;
      if (ctx.roundRect) {
        ctx.beginPath();
        ctx.roundRect(x, line, barW, barH, [0, 0, r, r]);
        ctx.fill();
      } else {
        ctx.fillRect(x, line, barW, barH);
      }
    }
    ctx.globalAlpha = 1;
  };

  SCVisualizer.prototype._draw = function () {
    var ctx = this.ctx;
    var w = this.canvas.width;
    var h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    var bands = this.bands;
    if (!this.bytes || !bands) return;

    var frameCount = Math.floor(this.bytes.length / bands);
    if (!frameCount) return;
    var frameIndex = Math.min(
      frameCount - 1,
      Math.floor((this._positionMs / 1000) * this.fps)
    );
    var offset = frameIndex * bands;

    var style = getComputedStyle(document.documentElement);
    var accent = (style.getPropertyValue("--accent") || "#ef4b3a").trim();
    var barGap = Math.max(1, w * 0.006);
    var barWidth = (w - barGap * (bands - 1)) / bands;

    var radius = Math.max(0, Math.min(barWidth / 2, 2 * this.dpr));
    for (var i = 0; i < bands; i++) {
      var v = this.bytes[offset + i] / 255;
      var barH = Math.max(h * 0.02, v * h);
      var x = i * (barWidth + barGap);
      var y = h - barH;
      ctx.fillStyle = accent;
      ctx.globalAlpha = this._playing ? 1 : 0.35;
      if (ctx.roundRect) {
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barH, radius);
        ctx.fill();
      } else {
        ctx.fillRect(x, y, barWidth, barH);
      }
    }
    ctx.globalAlpha = 1;
  };

  window.SCVisualizer = SCVisualizer;
})();
