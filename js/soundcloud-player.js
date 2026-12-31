/* -------------------------------------------------------
   Custom SoundCloud player — one shared "now playing" chip
   object, loaded on every page (index.html, archive.html, api.html).

   Markup needed per player — a PLAYLIST of one or more tracks:
     <div class="sc-player"
          data-tracks='[
            {"url":"https://soundcloud.com/artist-one/track-one","waveform":"audio/one.json"},
            {"url":"https://soundcloud.com/artist-two/track-two","waveform":"audio/two.json"}
          ]'
          role="group" aria-label="Now playing"></div>
   Tracks play in array order, auto-advance to the next one when a
   track finishes, and loop back to the first track after the last
   one — the playlist just keeps going, on every page, until paused.

   Legacy single-track markup is still supported (older pages that
   haven't been updated yet keep working as a one-track "playlist"):
     <div class="sc-player" data-track-url="..." data-waveform="..."></div>

   We still embed SoundCloud's own iframe (their ToS covers that);
   we just hide it and drive it with their Widget API, then draw
   our own controls on top. No audio is downloaded or re-hosted.

   Layout: round "album art" | bar visualizer + track name / timer +
   a progress underline. The whole chip is one click target (play/pause);
   there's no separate button icon by design.

   Track-switch animation: when the playlist advances (auto on FINISH,
   or manually via switchTo), the chip's art + body briefly fade/slide
   out (.is-switching, see sc-player.css), the old iframe/widget is torn
   down and a fresh one is built for the next track's URL, then the
   chip fades back in with the new track's metadata and waveform. The
   fade duration below (SWITCH_ANIM_MS) must match the CSS transition.

   Fast-reload behaviour (this is the important bit):
   - Track title/artist/artwork are cached in localStorage, keyed by
     track URL, the first time they're fetched. Every later page load
     (any page — this is a plain multi-page site, so nav = full reload)
     paints the chip straight from that cache: no network call, no
     "Loading…" flash, nothing to wait on.
   - The heavy part — SoundCloud's actual iframe + Widget API script,
     needed only to play audio — is NOT created on page load at all.
     It's created lazily on first click of the chip. If someone never
     presses play, that cost is never paid.
   - The one-time metadata fetch (when there's no cache yet, or it's
     stale) uses SoundCloud's small oEmbed JSON endpoint rather than
     spinning up the full player just to read a title.

   Continue-playing-across-pages behaviour:
   - This is still a real multi-page site (full reload on nav), so the
     SoundCloud iframe on the old page is destroyed the instant you
     click a link — there's no way to keep that exact audio stream
     alive through a real navigation. What we CAN do, and do, is make
     the next page pick the same track (and position) back up:
     - Playback state (track URL, position in ms, playing y/n) is
       written to localStorage on every PLAY/PAUSE/FINISH-advance and
       every few seconds during playback, and once more on "pagehide"
       (fires right as you navigate away) so the position is fresh.
     - On the next page, the saved track URL is matched against THIS
       page's playlist to pick the starting index. If that saved state
       says it was still playing, and is recent (within
       AUTO_RESUME_WINDOW_MS — a real page nav, not "came back later"),
       the widget is built immediately (skipping the normal lazy/first-
       click behaviour) and told to seek + play as soon as it's ready.
     - If the browser's autoplay policy blocks the resume (can happen
       depending on browser/engagement), the chip just sits there
       already seeked to the right spot — one click continues it.
     - If the saved track was paused, we still seek to that saved
       position the next time it's built (by click), so "paused at
       1:42" stays "paused at 1:42" on the next page too.

   Reliability notes (the "click does nothing until I reload" fixes):
   - The iframe is now created AFTER the Widget API script has loaded,
     and SC.Widget() is attached to it immediately. Before, the iframe
     could finish loading before api.js did, and READY was then never
     delivered, which left a widget that ignored every command.
   - A click never calls play() on a widget that has not fired READY.
     It records "the user wants playback" and the READY handler starts
     it. Extra clicks while loading do not cancel that intent.
   - If READY does not arrive within READY_TIMEOUT_MS the iframe is
     thrown away and rebuilt (up to MAX_BUILD_ATTEMPTS times). A failed
     api.js load is no longer cached forever, so the next try re-injects
     the script. If everything fails, the next click starts a clean try.
   - After a click-triggered play(), if no PLAY event shows up the call
     is repeated once, and if that also does nothing the widget is
     rebuilt once and playback resumes from the same position.
   - switchTo() can no longer leave the chip stuck in the switching
     state if something inside it throws.
   - Public hooks used by js/preloader.js (_scPreload, _scCurrentUrl,
     _scWidget, the scplayer:ready event) are unchanged.
------------------------------------------------------- */
(function () {
  var API_SRC = "https://w.soundcloud.com/player/api.js";
  var OEMBED_SRC = "https://soundcloud.com/oembed?format=json&url=";
  var CACHE_PREFIX = "scPlayerMeta:";
  var CACHE_TTL = 30 * 24 * 60 * 60 * 1000; // 30 days — metadata for a fixed track basically never changes
  var STATE_KEY = "scPlayerState"; // playback position/state, shared across pages — separate from the meta cache above
  var AUTO_RESUME_WINDOW_MS = 30 * 1000; // only auto-resume if the save is this fresh (i.e. an actual page nav, not "came back later")
  var STATE_SAVE_INTERVAL_MS = 3000; // how often we checkpoint position while playing
  var SWITCH_ANIM_MS = 220; // must match the .sc-player-art/.sc-player-body transition duration in sc-player.css
  var READY_TIMEOUT_MS = 10000; // widget iframe gave no READY in this long: rebuild it
  var MAX_BUILD_ATTEMPTS = 3; // iframe builds per ensureWidget() call before giving up until the next click
  var BUILD_RETRY_DELAY_MS = 800; // pause between rebuild attempts
  var API_TIMEOUT_MS = 15000; // api.js script that neither loads nor errors
  var PLAY_RETRY_MS = 1500; // wait this long for a PLAY event before repeating play()
  var apiReady = null;

  function loadApi() {
    if (apiReady) return apiReady;
    apiReady = new Promise(function (resolve, reject) {
      if (window.SC && window.SC.Widget) return resolve();
      var s = document.createElement("script");
      var finished = false;
      var timer = null;
      function fail() {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (s.parentNode) s.parentNode.removeChild(s);
        reject(new Error("sc-player: Widget API script failed to load"));
      }
      s.src = API_SRC;
      s.async = true;
      s.onload = function () {
        if (finished) return;
        if (window.SC && window.SC.Widget) {
          finished = true;
          clearTimeout(timer);
          resolve();
        } else {
          fail();
        }
      };
      s.onerror = fail;
      timer = setTimeout(fail, API_TIMEOUT_MS);
      document.head.appendChild(s);
    });
    // A failed load must not be cached forever, or every later click would
    // wait on the same dead promise until the page is reloaded.
    apiReady.catch(function () { apiReady = null; });
    return apiReady;
  }

  // SoundCloud's artwork_url/avatar_url/thumbnail_url come back as small
  // "-large" (100x100) crops; swap in their higher-res crop for a real
  // static cover.
  function upgradeArtwork(url) {
    if (!url) return null;
    return url.replace("-large.", "-t500x500.");
  }

  function formatTime(ms) {
    var totalSec = Math.max(0, Math.floor((ms || 0) / 1000));
    var m = Math.floor(totalSec / 60);
    var s = totalSec % 60;
    return m + ":" + (s < 10 ? "0" : "") + s;
  }

  function prettifyUrl(trackUrl) {
    var seg = trackUrl.replace(/\/+$/, "").split("/").pop() || "Track";
    return seg.replace(/-/g, " ");
  }

  // ---- localStorage cache: title/artist/artwork only, never playback state ----
  function readCache(trackUrl) {
    try {
      var raw = localStorage.getItem(CACHE_PREFIX + trackUrl);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && parsed.title ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function writeCache(trackUrl, meta) {
    try {
      localStorage.setItem(CACHE_PREFIX + trackUrl, JSON.stringify(meta));
    } catch (e) {
      /* storage full or unavailable (private mode) — just skip caching */
    }
  }

  // ---- localStorage state: which track, where we left off, still playing? ----
  // This is what makes "continue playing across pages" work — see the header note.
  function readState() {
    try {
      var raw = localStorage.getItem(STATE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && parsed.trackUrl ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function writeState(state) {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(state));
    } catch (e) {
      /* storage full or unavailable — losing "resume position" isn't fatal */
    }
  }

  // Lightweight metadata fetch: SoundCloud's oEmbed endpoint returns JSON
  // (title, author_name, thumbnail_url) without loading the full player
  // iframe or Widget API script. Used only on a cold cache / stale cache.
  function fetchMeta(trackUrl) {
    return fetch(OEMBED_SRC + encodeURIComponent(trackUrl)).then(function (r) {
      if (!r.ok) throw new Error("oEmbed " + r.status);
      return r.json();
    }).then(function (data) {
      var title = data.title || "Untitled";
      var artist = data.author_name || "";
      var suffix = artist ? " by " + artist : "";
      if (suffix && title.slice(-suffix.length) === suffix) {
        title = title.slice(0, -suffix.length);
      }
      return {
        title: title,
        artist: artist,
        artworkUrl: upgradeArtwork(data.thumbnail_url),
        ts: Date.now()
      };
    });
  }

  // Read the playlist off a player element — new data-tracks JSON array,
  // falling back to legacy single-track data-track-url/data-waveform so
  // pages that haven't been updated yet still work (as a one-track list).
  function parseTracks(container) {
    var raw = container.getAttribute("data-tracks");
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          var clean = parsed.filter(function (t) { return t && t.url; });
          if (clean.length) return clean;
        }
      } catch (e) {
        console.error("sc-player: bad data-tracks JSON", e);
      }
    }
    var legacyUrl = container.getAttribute("data-track-url");
    if (legacyUrl) {
      return [{ url: legacyUrl, waveform: container.getAttribute("data-waveform") || null }];
    }
    return [];
  }

  function build(container) {
    var tracks = parseTracks(container);
    if (!tracks.length) return;

    container.innerHTML =
      '<div class="sc-player-art" aria-hidden="true"><img class="sc-art-fallback" src="favicon.svg" alt=""></div>' +
      '<div class="sc-player-body">' +
        '<canvas class="sc-player-viz" aria-hidden="true"></canvas>' +
        '<div class="sc-player-row">' +
          '<span class="sc-player-name">Loading\u2026</span>' +
          '<span class="sc-player-time">0:00</span>' +
        '</div>' +
        '<div class="sc-player-progress"><div class="sc-player-progress-fill"></div></div>' +
      '</div>' +
      '<button class="sc-player-hit" type="button" aria-label="Play"></button>';

    var hitBtn = container.querySelector(".sc-player-hit");
    var nameEl = container.querySelector(".sc-player-name");
    var timeEl = container.querySelector(".sc-player-time");
    var progressFill = container.querySelector(".sc-player-progress-fill");
    var vizCanvas = container.querySelector(".sc-player-viz");
    var artEl = container.querySelector(".sc-player-art");
    var duration = 0;
    var widget = null;
    var widgetInit = null;
    var widgetReady = false; // true only between a widget's READY event and its teardown
    var wantPlay = false; // the user (or auto-resume / auto-advance) wants audio playing
    var playAfterSwitch = false; // click that landed during the track-switch animation
    var gen = 0; // bumped on every teardown/rebuild so late callbacks from dead widgets are ignored
    var playCheckTimer = null;
    var lastKnownPosition = 0;
    var isPlayingNow = false;
    var lastStateSaveTs = 0;
    var switching = false;
    // Optional progress callback used by the loading screen (see _scPreload
    // below) — reports roughly how far the widget build has got, 0..1.
    var preloadStage = null;
    function stage(v) { if (preloadStage) { try { preloadStage(v); } catch (e) { /* loader only */ } } }

    // Mini waveform: bars drawn from precomputed local JSON, timed against the
    // real widget's own playback position once one exists. One instance is
    // reused across the whole playlist — switchTo() just points it at the
    // next track's waveform file.
    var viz = (vizCanvas && window.SCVisualizer) ? new SCVisualizer(vizCanvas) : null;

    // Mobile-only hanging bar strip under the header. The canvas always exists
    // but CSS only shows it at <=640px (display:none on desktop), so desktop
    // looks and behaves exactly as before.
    if (viz && container.parentNode) {
      var strip = document.createElement("canvas");
      strip.className = "sc-strip";
      strip.setAttribute("aria-hidden", "true");
      container.parentNode.appendChild(strip);
      viz.setStrip(strip);
    }

    // ---- which track do we start on? match the saved cross-page state
    // against THIS playlist, else start at the first track ----
    var savedState = readState();
    var currentIndex = 0;
    if (savedState) {
      for (var i = 0; i < tracks.length; i++) {
        if (tracks[i].url === savedState.trackUrl) { currentIndex = i; break; }
      }
    }
    var sameTrackSaved = !!(savedState && savedState.trackUrl === tracks[currentIndex].url);
    var shouldAutoResume = sameTrackSaved && savedState.isPlaying &&
      (Date.now() - savedState.ts) < AUTO_RESUME_WINDOW_MS;
    // Only the very first widget we build should consider the saved
    // position; every later track (via playlist advance) starts at 0.
    var resumePos = sameTrackSaved ? (savedState.position || 0) : 0;

    function currentTrack() { return tracks[currentIndex]; }

    function persistState(playingFlag) {
      writeState({
        trackUrl: currentTrack().url,
        position: lastKnownPosition,
        isPlaying: !!playingFlag,
        ts: Date.now()
      });
    }

    function applyMeta(meta) {
      if (!meta) return;
      container.classList.remove("is-loading");
      nameEl.textContent = meta.artist ? meta.title + "  \u2022  " + meta.artist : meta.title;
      if (meta.artworkUrl) {
        var cover = new Image();
        cover.onload = function () {
          cover.className = "sc-art-cover";
          artEl.innerHTML = "";
          artEl.appendChild(cover);
        };
        cover.alt = "";
        cover.src = meta.artworkUrl;
      }
    }

    // ---- paint instantly from cache; only hit the network if there is
    // none yet, or it's old enough to be worth quietly refreshing ----
    function loadMeta(trackUrl) {
      var cached = readCache(trackUrl);
      if (cached) {
        applyMeta(cached);
      } else {
        container.classList.add("is-loading");
      }
      if (!cached || (Date.now() - cached.ts) > CACHE_TTL) {
        fetchMeta(trackUrl).then(function (meta) {
          applyMeta(meta);
          writeCache(trackUrl, meta);
        }).catch(function () {
          if (!cached) {
            container.classList.remove("is-loading");
            nameEl.textContent = prettifyUrl(trackUrl);
          }
        });
      }
    }

    loadMeta(currentTrack().url);
    if (viz && currentTrack().waveform) viz.setWaveform(currentTrack().waveform);

    // Drop the current iframe/widget and invalidate every callback that
    // belongs to it. Safe to call when nothing is built.
    function teardownWidget() {
      gen++;
      clearTimeout(playCheckTimer);
      if (widget) { try { widget.pause(); } catch (e) { /* already gone */ } }
      var oldFrame = container.querySelector(".sc-player-frame");
      if (oldFrame) oldFrame.remove();
      widget = null;
      widgetInit = null;
      widgetReady = false;
      isPlayingNow = false;
      container.classList.remove("is-playing");
      hitBtn.setAttribute("aria-label", "Play");
    }

    // Ask the READY widget to play, and make sure it actually did. play()
    // on its own can be silently ignored (autoplay policy, a stalled
    // iframe), which used to look like "the click did nothing".
    //   fromGesture true  = called synchronously inside a user click, so a
    //                       dead widget is worth rebuilding once.
    //   fromGesture false = called from READY (no gesture); if the browser
    //                       still blocks it, stop trying and let the next
    //                       click play it.
    function startPlayback(fromGesture) {
      if (!widget || !widgetReady) return;
      var w = widget;
      try { w.play(); } catch (e) { /* retried below */ }
      clearTimeout(playCheckTimer);
      playCheckTimer = setTimeout(function () {
        if (widget !== w || !wantPlay || isPlayingNow) return;
        try { w.play(); } catch (e) { /* nothing more to try */ }
        playCheckTimer = setTimeout(function () {
          if (widget !== w || !wantPlay || isPlayingNow) return;
          if (fromGesture) {
            recoverWidget();
          } else {
            wantPlay = false; // likely autoplay-blocked: the next click starts it
          }
        }, PLAY_RETRY_MS * 2);
      }, PLAY_RETRY_MS);
    }

    // A widget that said READY but will not play: rebuild it from scratch
    // at the same position and play as soon as the new one is READY.
    function recoverWidget() {
      console.warn("sc-player: widget did not start playing, rebuilding it");
      var pos = lastKnownPosition;
      teardownWidget();
      wantPlay = true;
      ensureWidget(currentTrack().url, pos);
    }

    // ---- the actual SoundCloud iframe + Widget API for ONE track: created
    // only once someone presses play (or on auto-resume/auto-advance), and
    // torn down + rebuilt from scratch whenever the playlist moves on.
    // The returned promise always resolves (never rejects): on READY, or
    // after the final failed attempt. ----
    function ensureWidget(trackUrl, autoSeekPosition) {
      if (widgetInit) return widgetInit;
      container.classList.add("is-loading");
      var myGen = ++gen;
      var attempt = 0;

      widgetInit = new Promise(function (resolve) {
        var settled = false;
        var watchdog = null;
        var frame = null;

        function settle() {
          if (settled) return;
          settled = true;
          resolve();
        }

        function dropFrame() {
          clearTimeout(watchdog);
          if (frame && frame.parentNode) frame.parentNode.removeChild(frame);
          frame = null;
          widget = null;
          widgetReady = false;
        }

        function giveUp() {
          if (myGen !== gen) { settle(); return; }
          console.warn("sc-player: could not start the SoundCloud widget, the next click will try again");
          dropFrame();
          widgetInit = null;
          wantPlay = false;
          container.classList.remove("is-loading");
          settle();
        }

        function retryOrGiveUp() {
          if (myGen !== gen) { settle(); return; }
          if (attempt >= MAX_BUILD_ATTEMPTS) { giveUp(); return; }
          dropFrame();
          setTimeout(function () {
            if (myGen === gen) buildFrame();
            else settle();
          }, BUILD_RETRY_DELAY_MS);
        }

        function buildFrame() {
          attempt++;
          loadApi().then(function () {
            if (myGen !== gen) return;
            stage(0.35);

            // The iframe is created only now, with the API already present,
            // and the widget is attached in the same tick. That removes the
            // race where the iframe finished loading before api.js did.
            frame = document.createElement("iframe");
            frame.className = "sc-player-frame";
            frame.setAttribute("allow", "autoplay");
            frame.src = "https://w.soundcloud.com/player/?url=" +
              encodeURIComponent(trackUrl) +
              "&auto_play=false&show_artwork=false&show_comments=false&show_user=false&show_reposts=false&visual=false&callback=true";
            container.appendChild(frame);

            var w = SC.Widget(frame);
            widget = w;
            widgetReady = false;
            watchdog = setTimeout(retryOrGiveUp, READY_TIMEOUT_MS);

            var live = function () { return myGen === gen && widget === w; };

            w.bind(SC.Widget.Events.READY, function () {
              if (!live()) return;
              clearTimeout(watchdog);
              widgetReady = true;
              container.classList.remove("is-loading");
              stage(0.7);
              container._scWidget = w;
              container.dispatchEvent(new CustomEvent("scplayer:ready", { detail: { widget: w }, bubbles: true }));
              if (viz) { try { viz.attach(w); } catch (e) { console.warn("sc-player: visualizer attach failed", e); } }

              if (autoSeekPosition > 0) {
                lastKnownPosition = autoSeekPosition;
                w.seekTo(autoSeekPosition);
              }

              // Someone already asked for playback while this was loading
              // (click, auto-resume, auto-advance): start it now.
              if (wantPlay) startPlayback(false);

              w.getCurrentSound(function (sound) {
                if (!live()) return;
                if (sound) {
                  duration = sound.duration || 0;
                  var meta = {
                    title: sound.title || "Untitled",
                    artist: (sound.user && sound.user.username) || "",
                    artworkUrl: upgradeArtwork(sound.artwork_url) ||
                      upgradeArtwork(sound.user && sound.user.avatar_url),
                    ts: Date.now()
                  };
                  applyMeta(meta);
                  writeCache(trackUrl, meta);
                }
                stage(1);
                settle();
              });
              // getCurrentSound is only metadata; never let it hold the loader.
              setTimeout(settle, 2000);
            });

            w.bind(SC.Widget.Events.PLAY, function () {
              if (!live()) return;
              container.classList.add("is-playing");
              hitBtn.setAttribute("aria-label", "Pause");
              isPlayingNow = true;
              wantPlay = true;
              persistState(true);
            });
            w.bind(SC.Widget.Events.PAUSE, function () {
              if (!live()) return;
              container.classList.remove("is-playing");
              hitBtn.setAttribute("aria-label", "Play");
              isPlayingNow = false;
              wantPlay = false;
              persistState(false);
            });
            w.bind(SC.Widget.Events.FINISH, function () {
              if (!live()) return;
              // Playlist loop: hand off to the next track (wrapping back to
              // the first) instead of just stopping.
              advance(true);
            });
            w.bind(SC.Widget.Events.PLAY_PROGRESS, function (e) {
              if (!live()) return;
              timeEl.textContent = formatTime(e.currentPosition);
              if (duration > 0) {
                progressFill.style.width = Math.min(100, (e.currentPosition / duration) * 100) + "%";
              }
              lastKnownPosition = e.currentPosition;
              // Checkpoint every few seconds rather than on every tick (progress
              // fires several times a second) — pagehide below covers the exact moment of nav.
              if (Date.now() - lastStateSaveTs > STATE_SAVE_INTERVAL_MS) {
                lastStateSaveTs = Date.now();
                persistState(true);
              }
            });
          }).catch(function (err) {
            console.warn("sc-player: widget build failed", err);
            retryOrGiveUp();
          });
        }

        buildFrame();
      });
      return widgetInit;
    }

    // ---- move the playlist to a different index, with a short fade/slide
    // transition on the chip (.is-switching, see sc-player.css) while the
    // old track is torn down and the next one's metadata/waveform load ----
    function switchTo(index, opts) {
      opts = opts || {};
      if (switching) return;
      switching = true;
      container.classList.add("is-switching");

      setTimeout(function () {
        try {
          teardownWidget();
          duration = 0;
          lastKnownPosition = 0;
          resumePos = 0; // a fresh track in the playlist, nothing to resume
          progressFill.style.width = "0%";
          timeEl.textContent = formatTime(0);
          container.classList.remove("is-playing", "is-loading");
          artEl.innerHTML = '<img class="sc-art-fallback" src="favicon.svg" alt="">';
          nameEl.textContent = "Loading\u2026";

          currentIndex = index;
          loadMeta(currentTrack().url);
          if (viz && currentTrack().waveform) viz.setWaveform(currentTrack().waveform);
        } finally {
          // Whatever happened above, never leave the chip stuck mid-switch.
          container.classList.remove("is-switching");
          switching = false;
        }

        wantPlay = !!opts.autoplay || playAfterSwitch;
        playAfterSwitch = false;
        if (wantPlay) ensureWidget(currentTrack().url, 0);
      }, SWITCH_ANIM_MS);
    }

    // Advance the playlist by one, looping back to the first track once
    // the last one finishes — this is what makes it play on loop.
    function advance(autoplay) {
      switchTo((currentIndex + 1) % tracks.length, { autoplay: autoplay });
    }

    hitBtn.addEventListener("click", function () {
      // Clicked during the track-switch fade: play the new track once it is built.
      if (switching) { playAfterSwitch = true; return; }

      // Widget is built and READY: toggle right here inside the click so the
      // browser still counts it as a user gesture.
      if (widget && widgetReady) {
        if (isPlayingNow) {
          wantPlay = false;
          widget.pause();
        } else {
          wantPlay = true;
          startPlayback(true);
        }
        return;
      }

      // Not built yet, still loading, or a previous attempt failed. Record
      // the intent (extra impatient clicks never cancel it) and build or
      // keep waiting; READY starts playback.
      wantPlay = true;
      ensureWidget(currentTrack().url, resumePos);
    });

    // Hook for the loading screen (js/preloader.js): build the current
    // track's SoundCloud iframe + Widget API NOW and resolve once it is
    // READY, so the first click on "enter" starts audio instantly instead of
    // spinning up the player at that moment. Does not play anything. Safe to
    // call more than once (ensureWidget is cached).
    container._scCurrentUrl = function () { return currentTrack().url; };
    container._scPreload = function (onStage) {
      preloadStage = onStage || null;
      return ensureWidget(currentTrack().url, resumePos);
    };

    // Continue playing across the page nav that just happened: skip the
    // normal "wait for a click" laziness and pick playback back up now.
    if (shouldAutoResume) {
      wantPlay = true;
      ensureWidget(currentTrack().url, resumePos);
    }

    // Snapshot state right as we leave the page — the most important save,
    // since it's what the next page's shouldAutoResume check reads.
    window.addEventListener("pagehide", function () {
      if (widget) persistState(isPlayingNow);
    });

    // Backgrounding the tab (not navigating away) tears nothing down, but
    // two things can quietly wedge here while hidden:
    //  - some browsers drop a backgrounded requestAnimationFrame handle
    //    outright instead of throttling it, leaving the visualizer's own
    //    _start() guard fooled into thinking a (now-dead) loop is still
    //    running;
    //  - SoundCloud's widget can silently stop advancing while hidden
    //    without ever sending us a PAUSE event, so our state still says
    //    "playing" while nothing actually moves.
    // Re-sync on return either way.
    var hiddenAtPosition = null;
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        hiddenAtPosition = lastKnownPosition;
        return;
      }
      if (viz) viz.resume();
      if (widget && widgetReady && isPlayingNow && hiddenAtPosition !== null) {
        widget.getPosition(function (ms) {
          if (Math.abs(ms - hiddenAtPosition) < 250) {
            console.warn("sc-player: playback looked stalled after returning to the tab, restarting");
            try { widget.play(); } catch (e) { /* nothing we can do */ }
          }
        });
      }
      hiddenAtPosition = null;
    });
  }

  function init() {
    var players = document.querySelectorAll(".sc-player");
    for (var i = 0; i < players.length; i++) build(players[i]);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
