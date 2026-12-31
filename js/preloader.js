/*
  Drives the first-visit loading screen (#preloader in index.html / css
  rules in style.css). Shown once per browser session:
    - An inline script in <head> checks sessionStorage before first paint
      and adds .preloader-skip to <html> if this session has already seen
      it, so CSS hides #preloader instantly with no flash on repeat loads.
    - This file runs on a first-in-session load. It preloads every asset
      the site uses (images, waveform data, fonts, SoundCloud track
      metadata + artwork, the SoundCloud widget script) and waits for the
      window load event. The bar is driven by how much of that has really
      finished (byte-level where the server sends Content-Length), eased so
      it glides instead of jumping. It can never finish before
      MIN_VISIBLE_MS, so on a fast connection it reads as a clean fill.
    - At 100% the bar lifts and fades on its own, "click anywhere to enter"
      (#preloader-enter) shows until the visitor clicks/taps (or presses
      Enter/Space). That click is forwarded to the music player's play
      button (real user gesture) and releases the finish sequence: the
      wordmark wipes out right-to-left (EXIT_MS, matches the CSS
      .preloader-word transition), then the overlay lifts and fades out
      and the session is marked so it won't show again.
    - While the loading screen is up, <html> gets "preloader-lock"
      (removed in hideOverlay) so the page can't scroll behind it.
    - A failed or slow asset never blocks entry: each one times out
      (ASSET_TIMEOUT_MS) and counts as done, and MAX_WAIT_MS is a hard cap.
    - MUSIC: the loader builds the real SoundCloud player for the current
      track (iframe + Widget API, waits for its READY event) and "warms" the
      other playlist tracks in hidden iframes (player page + scripts cached,
      then discarded), so the first click on "enter" starts audio instantly.
      SoundCloud doesn't let a page download the audio bytes itself, so READY
      is the furthest the loader can take it. See _scPreload in
      soundcloud-player.js.
    - AUTO-DISCOVERY: once the DOM is parsed (stylesheets are loaded by then)
      the loader also scans every <img>/<source>/poster/inline style, every
      url(...) and @font-face in the stylesheets, and the player's
      data-tracks (tracks + waveform files), and preloads whatever it finds
      on top of the lists below. New assets are picked up with no edits here.
    - Progress never moves backwards when late discoveries add to the total.
    - To force-preload something that can't be discovered, add it to
      IMAGES / DATA / FONTS below.
*/
(function () {
  var SKIP_KEY = "shadow-preloader-seen";
  var alreadySeen = false;
  try { alreadySeen = !!sessionStorage.getItem(SKIP_KEY); } catch (err) {}
  if (alreadySeen) return;

  var preloader = document.getElementById("preloader");
  var fill = document.getElementById("preloader-bar-fill");
  var percentLabel = document.getElementById("preloader-bar-percent");
  var word = document.querySelector(".preloader-word");
  var enterPrompt = document.getElementById("preloader-enter");
  var loadbar = document.querySelector(".preloader-loadbar");
  if (!preloader || !fill) return;

  document.documentElement.classList.add("preloader-lock");

  var MIN_VISIBLE_MS = 4000;
  var MAX_WAIT_MS = 45000;      // hard safety cap: enter anyway after this
  var ASSET_TIMEOUT_MS = 20000; // per asset
  var MUSIC_TIMEOUT_MS = 30000; // per music step (SoundCloud can be slow/blocked)
  var EASE_MS = 240;
  var EXIT_MS = 900;

  var IMAGES = [
    "images/Shadow-Icon.png",
    "images/Shadow-Preloader.png",
    "images/heart.png",
    "images/Disc.png",
    "images/clover.png",
    "favicon.svg"
  ];
  var DATA = [
    "audio/waveform.bin",
    "audio/waveform_24freq_30fps.bin",
    "audio/moondust_waveform.bin"
  ];
  var FONTS = [
    '400 1em "Space Grotesk"',
    '500 1em "Space Grotesk"',
    '600 1em "Space Grotesk"',
    '700 1em "Space Grotesk"',
    '400 1em "JetBrains Mono"',
    '500 1em "JetBrains Mono"',
    '600 1em "JetBrains Mono"'
  ];
  var SC_TRACKS = [
    "https://soundcloud.com/perturbator/perturbator-future-club",
    "https://soundcloud.com/recordmakers/11-kavinsky-nightcall-1",
    "https://soundcloud.com/retrynth/moon-dust"
  ];
  var SC_API = "https://w.soundcloud.com/player/api.js";
  // Must match the iframe URL built in soundcloud-player.js (ensureWidget).
  var SC_EMBED = "https://w.soundcloud.com/player/?url=";
  var SC_EMBED_PARAMS = "&auto_play=false&show_artwork=false&show_comments=false&show_user=false&show_reposts=false&visual=false&callback=true";
  var SC_OEMBED = "https://soundcloud.com/oembed?format=json&url=";
  var SC_CACHE_PREFIX = "scPlayerMeta:";
  var SC_CACHE_TTL = 30 * 24 * 60 * 60 * 1000;

  var startTime = Date.now();
  var items = [];
  var target = 0;
  var shown = 0;
  var finished = false;
  var forced = false;
  var seen = {};          // absolute URL -> true, so nothing is fetched twice
  var musicReady = null;  // promise -> the .sc-player element once its widget is READY (or null)
  var resolveDiscovery;
  var discoveryDone = new Promise(function (r) { resolveDiscovery = r; });

  function abs(u) {
    try { return new URL(u, document.baseURI).href; } catch (err) { return null; }
  }
  function claim(u) {
    var a = u && abs(u);
    if (!a || a.indexOf("data:") === 0 || a.indexOf("blob:") === 0 || seen[a]) return null;
    seen[a] = true;
    return a;
  }
  function sameOrigin(u) {
    try { return new URL(u, document.baseURI).origin === location.origin; } catch (err) { return false; }
  }
  function waitFor(test, ms) {
    return new Promise(function (resolve) {
      var t0 = Date.now();
      (function poll() {
        var v = test();
        if (v) return resolve(v);
        if (Date.now() - t0 > ms) return resolve(null);
        setTimeout(poll, 50);
      })();
    });
  }

  function paint(pct) {
    fill.style.width = pct + "%";
    if (percentLabel) percentLabel.textContent = Math.round(pct) + "%";
  }

  function recalc() {
    if (forced) { target = 100; return; }
    var sum = 0, got = 0;
    for (var i = 0; i < items.length; i++) {
      sum += items[i].w;
      got += items[i].w * items[i].f;
    }
    target = sum ? (got / sum) * 100 : 100;
  }

  function addItem(weight, run) {
    var item = { w: weight, f: 0 };
    items.push(item);
    function end() { item.f = 1; recalc(); }
    var p;
    try { p = run(item); } catch (err) { end(); return; }
    Promise.resolve(p).then(end, end);
  }

  function withTimeout(p, ms) {
    return Promise.race([p, new Promise(function (resolve) { setTimeout(resolve, ms); })]);
  }

  function request(url, opts) {
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ASSET_TIMEOUT_MS);
    var o = opts || {};
    if (ctrl) o.signal = ctrl.signal;
    return fetch(url, o).then(function (res) {
      clearTimeout(timer);
      return res;
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  function fetchBytes(url, item) {
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ASSET_TIMEOUT_MS);
    return fetch(url, ctrl ? { signal: ctrl.signal } : undefined).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      var total = parseInt(res.headers.get("content-length"), 10) || 0;
      var encoded = !!res.headers.get("content-encoding");
      if (!res.body || !res.body.getReader) return res.arrayBuffer();
      var reader = res.body.getReader();
      var loaded = 0;
      return (function pump() {
        return reader.read().then(function (r) {
          if (r.done) return;
          loaded += r.value.length;
          if (total && !encoded) {
            item.f = Math.min(loaded / total, 0.98);
            recalc();
          }
          return pump();
        });
      })();
    }).then(function () {
      clearTimeout(timer);
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  function decodeImage(url) {
    return withTimeout(new Promise(function (resolve) {
      var img = new Image();
      img.onload = img.onerror = function () { resolve(); };
      img.src = url;
      if (img.decode) img.decode().then(resolve, resolve);
    }), ASSET_TIMEOUT_MS);
  }

  function loadFont(spec) {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    return withTimeout(document.fonts.load(spec, "Aa0"), ASSET_TIMEOUT_MS);
  }

  function warmTrackMeta(trackUrl, item) {
    var cached = null;
    try { cached = JSON.parse(localStorage.getItem(SC_CACHE_PREFIX + trackUrl)); } catch (err) {}
    var fresh = cached && cached.title && (Date.now() - cached.ts) < SC_CACHE_TTL;
    var metaP = fresh ? Promise.resolve(cached) : request(SC_OEMBED + encodeURIComponent(trackUrl)).then(function (r) {
      if (!r.ok) throw new Error("oEmbed " + r.status);
      return r.json();
    }).then(function (data) {
      var title = data.title || "Untitled";
      var artist = data.author_name || "";
      var suffix = artist ? " by " + artist : "";
      if (suffix && title.slice(-suffix.length) === suffix) title = title.slice(0, -suffix.length);
      var meta = {
        title: title,
        artist: artist,
        artworkUrl: data.thumbnail_url ? data.thumbnail_url.replace("-large.", "-t500x500.") : null,
        ts: Date.now()
      };
      try { localStorage.setItem(SC_CACHE_PREFIX + trackUrl, JSON.stringify(meta)); } catch (err) {}
      return meta;
    });
    return metaP.then(function (meta) {
      item.f = 0.5;
      recalc();
      return meta && meta.artworkUrl ? decodeImage(meta.artworkUrl) : null;
    });
  }

  function queueImage(url) {
    addItem(1, function (item) {
      // Same-origin: real byte progress, then decode. Cross-origin (can't read
      // the bytes without CORS): let an Image element load + decode it.
      if (!sameOrigin(url)) return decodeImage(url);
      return fetchBytes(url, item).then(function () { return decodeImage(url); });
    });
  }
  function queueData(url) {
    addItem(2, function (item) { return fetchBytes(url, item); });
  }
  function queueMedia(url) {
    addItem(3, function (item) { return sameOrigin(url) ? fetchBytes(url, item) : Promise.resolve(); });
  }

  IMAGES.forEach(function (url) { var u = claim(url); if (u) queueImage(u); });
  DATA.forEach(function (url) { var u = claim(url); if (u) queueData(u); });
  FONTS.forEach(function (spec) {
    addItem(1, function () { return loadFont(spec); });
  });
  SC_TRACKS.forEach(function (url) {
    addItem(1, function (item) { return warmTrackMeta(url, item); });
  });
  addItem(1, function () {
    return request(SC_API, { mode: "no-cors" });
  });

  // ---- MUSIC ----
  // 1) The current track: build the real player (iframe + Widget API) and wait
  //    for READY. Heavy weight so the bar honestly reflects the music.
  addItem(6, function (item) {
    musicReady = waitFor(function () {
      var c = document.querySelector(".sc-player");
      return c && c._scPreload ? c : null;
    }, MUSIC_TIMEOUT_MS).then(function (player) {
      if (!player) return null;
      item.f = 0.1; recalc();
      return withTimeout(player._scPreload(function (v) {
        item.f = Math.max(item.f, 0.1 + v * 0.9);
        recalc();
      }), MUSIC_TIMEOUT_MS).then(function () { return player; });
    });
    return musicReady;
  });

  // 2) The other playlist tracks: load each in a hidden iframe until its widget
  //    is READY, then throw the iframe away. Leaves SoundCloud's player page,
  //    scripts and connections warm for when the playlist advances.
  function warmTrackFrame(trackUrl, item) {
    return new Promise(function (resolve) {
      var f = document.createElement("iframe");
      var done = false;
      f.setAttribute("aria-hidden", "true");
      f.tabIndex = -1;
      f.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
      function finish() {
        if (done) return;
        done = true;
        try { if (f.parentNode) f.parentNode.removeChild(f); } catch (err) {}
        resolve();
      }
      f.onerror = finish;
      f.onload = function () {
        item.f = 0.6; recalc();
        if (window.SC && window.SC.Widget) {
          try {
            window.SC.Widget(f).bind(window.SC.Widget.Events.READY, finish);
          } catch (err) { finish(); return; }
        }
        setTimeout(finish, 5000); // READY may already have fired; don't wait on it forever
      };
      f.src = SC_EMBED + encodeURIComponent(trackUrl) + SC_EMBED_PARAMS;
      document.body.appendChild(f);
      setTimeout(finish, 8000); // blocked / offline / never fires load: don't hold the bar for it
    });
  }

  // ---- AUTO-DISCOVERY (runs once the DOM is parsed; stylesheets are loaded by then) ----
  var URL_RE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]*))\s*\)/g;

  function classify(u) {
    var path = u.split("#")[0].split("?")[0].toLowerCase();
    if (/\.(woff2?|ttf|otf|eot)$/.test(path)) return "font";
    if (/\.(png|jpe?g|gif|webp|avif|svg|ico|bmp)$/.test(path)) return "image";
    if (/\.(mp4|webm|ogv|mov|mp3|ogg|wav|m4a|aac|flac)$/.test(path)) return "media";
    return "other";
  }

  function takeCssUrls(text, base) {
    var m;
    URL_RE.lastIndex = 0;
    while ((m = URL_RE.exec(text))) {
      var raw = m[1] || m[2] || m[3];
      if (!raw || raw.charAt(0) === "#") continue;
      var full;
      try { full = new URL(raw, base).href; } catch (err) { continue; }
      var kind = classify(full);
      if (kind === "image") { var i = claim(full); if (i) queueImage(i); }
      else if (kind === "media") { var d = claim(full); if (d) queueMedia(d); }
      // fonts are handled below via document.fonts.load of each @font-face
    }
  }

  var fontSpecs = {};
  function scanRules(rules, base) {
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      try {
        if (rule.type === 3 && rule.styleSheet) { scanSheet(rule.styleSheet); continue; } // @import
        if (rule.type === 5) { // @font-face
          var fam = (rule.style.getPropertyValue("font-family") || "").replace(/["']/g, "").trim();
          var wt = (rule.style.getPropertyValue("font-weight") || "400").trim().split(/\s+/)[0];
          if (wt === "normal") wt = "400"; else if (wt === "bold") wt = "700";
          var st = (rule.style.getPropertyValue("font-style") || "normal").trim().split(/\s+/)[0];
          if (fam) fontSpecs[st + " " + wt + ' 1em "' + fam + '"'] = true;
        }
        takeCssUrls(rule.cssText || "", base);
        if (rule.cssRules && rule.cssRules.length) scanRules(rule.cssRules, base);
      } catch (err) {}
    }
  }
  function scanSheet(sheet) {
    var rules;
    try { rules = sheet.cssRules; } catch (err) { return; } // cross-origin sheet: unreadable
    if (rules) scanRules(rules, sheet.href || document.baseURI);
  }

  function discover() {
    try {
      // images in the markup
      var els = document.querySelectorAll("img, picture source, video[poster], [data-src]");
      Array.prototype.forEach.call(els, function (el) {
        var list = [el.getAttribute("src"), el.getAttribute("data-src"), el.getAttribute("poster")];
        var set = el.getAttribute("srcset") || el.getAttribute("data-srcset");
        if (set) set.split(",").forEach(function (part) { list.push(part.trim().split(/\s+/)[0]); });
        list.forEach(function (u) { var a = claim(u); if (a) queueImage(a); });
      });
      // <video>/<audio> files in the markup
      Array.prototype.forEach.call(document.querySelectorAll("video[src], audio[src], video source[src], audio source[src]"), function (el) {
        var a = claim(el.getAttribute("src")); if (a) queueMedia(a);
      });
      // favicons / touch icons
      Array.prototype.forEach.call(document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]'), function (el) {
        var a = claim(el.getAttribute("href")); if (a) queueImage(a);
      });
      // inline style="background:url(...)"
      Array.prototype.forEach.call(document.querySelectorAll('[style*="url("]'), function (el) {
        takeCssUrls(el.getAttribute("style") || "", document.baseURI);
      });
      // stylesheets: url(...) images + @font-face
      Array.prototype.forEach.call(document.styleSheets, scanSheet);
      Object.keys(fontSpecs).forEach(function (spec) {
        if (FONTS.indexOf(spec) === -1) addItem(1, function () { return loadFont(spec); });
      });

      // the playlist: waveform files, any track not in SC_TRACKS, and a warm-up of every other track
      var playerEl = document.querySelector(".sc-player");
      var tracks = [];
      if (playerEl) {
        try { tracks = JSON.parse(playerEl.getAttribute("data-tracks") || "[]"); } catch (err) {}
        var legacy = playerEl.getAttribute("data-track-url");
        if (!tracks.length && legacy) tracks = [{ url: legacy, waveform: playerEl.getAttribute("data-waveform") }];
      }
      if (!tracks.length) tracks = SC_TRACKS.map(function (u) { return { url: u }; });
      tracks.forEach(function (t) {
        if (!t || !t.url) return;
        if (t.waveform) { var w = claim(t.waveform); if (w) queueData(w); }
        if (SC_TRACKS.indexOf(t.url) === -1) {
          addItem(1, function (item) { return warmTrackMeta(t.url, item); });
        }
        addItem(2, function (item) {
          return (musicReady || Promise.resolve(null)).then(function (player) {
            // skip the track that is already built as the real player
            if (player && player._scCurrentUrl && player._scCurrentUrl() === t.url) return;
            return withTimeout(warmTrackFrame(t.url, item), MUSIC_TIMEOUT_MS);
          });
        });
      });
    } catch (err) {}
    // let the browser finish every font it has been asked for, then call discovery done
    withTimeout(document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve(), ASSET_TIMEOUT_MS)
      .then(resolveDiscovery, resolveDiscovery);
  }

  addItem(1, function () { return discoveryDone; });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", discover);
  else discover();

  addItem(4, function () {
    return new Promise(function (resolve) {
      if (document.readyState === "complete") resolve();
      else window.addEventListener("load", resolve);
    });
  });
  recalc();

  setTimeout(function () {
    forced = true;
    for (var i = 0; i < items.length; i++) items[i].f = 1;
    recalc();
  }, MAX_WAIT_MS);

  function hideOverlay() {
    preloader.classList.add("is-hidden");
    document.documentElement.classList.remove("preloader-lock");
    try { sessionStorage.setItem(SKIP_KEY, "1"); } catch (err) {}
    preloader.addEventListener("transitionend", function onEnd() {
      preloader.removeEventListener("transitionend", onEnd);
      if (preloader.parentNode) preloader.parentNode.removeChild(preloader);
    });
  }

  function runFinishSequence() {
    if (!word) { hideOverlay(); return; }
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        word.classList.add("is-leaving");
        setTimeout(hideOverlay, EXIT_MS);
      });
    });
  }

  function waitForEnterClick(cb) {
    if (!enterPrompt) { cb(); return; }
    var done = false;
    enterPrompt.classList.add("is-shown");

    function enter() {
      if (done) return;
      done = true;
      document.removeEventListener("click", enter);
      document.removeEventListener("keydown", onKey);
      enterPrompt.classList.remove("is-shown");
      var playBtn = document.querySelector(".sc-player-hit");
      if (playBtn) playBtn.click();
      cb();
    }
    function onKey(e) {
      if (e.key === "Enter" || e.key === " ") enter();
    }
    document.addEventListener("click", enter);
    document.addEventListener("keydown", onKey);
  }

  function completeBar() {
    if (finished) return;
    finished = true;
    if (loadbar) loadbar.classList.add("is-done");
    waitForEnterClick(runFinishSequence);
  }

  var lastTs = 0;
  function frame(ts) {
    if (!lastTs) lastTs = ts;
    var dt = Math.min(ts - lastTs, 100);
    lastTs = ts;
    var pace = MIN_VISIBLE_MS > 0 ? ((Date.now() - startTime) / MIN_VISIBLE_MS) * 100 : 100;
    var goal = Math.min(target, pace, 100);
    if (goal < shown) goal = shown; // late discoveries grow the total; never move the bar backwards
    shown += (goal - shown) * (1 - Math.exp(-dt / EASE_MS));
    if (goal >= 100 && shown > 99.5) shown = 100;
    paint(shown);
    if (shown >= 100) { completeBar(); return; }
    requestAnimationFrame(frame);
  }

  fill.classList.add("is-finishing");
  requestAnimationFrame(frame);

  requestAnimationFrame(function () {
    requestAnimationFrame(function () {
      preloader.classList.add("is-revealed");
    });
  });
})();
