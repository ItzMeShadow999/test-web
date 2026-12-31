/* Portfolio interactions. Anime.js v4 loads as the global `anime`. */
(() => {
  const root = document.documentElement;
  const A = window.anime;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canAnimate = Boolean(A && A.animate) && !reduce;

  // Without Anime.js, or with reduced motion, nothing stays hidden.
  if (!canAnimate) root.classList.remove("js");

  const { animate, stagger, createTimeline } = A || {};
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  const behavior = reduce ? "auto" : "smooth";

  /* Hide the browser's link preview (the URL bubble in the bottom-left corner) for the NAV BAR and for any
     link marked data-no-preview (currently the hero "See what I'm building" button).
     Every other link on the site keeps its real href, so the browser shows the URL on hover as usual.
     While a mouse pointer is over one of those links its href is set aside, then put back when
     the pointer leaves. Clicks are handled here, so those links still work (same tab, new tab, ctrl/middle click).
     Touch and keyboard use are untouched. The href stays in the HTML for crawlers and no-JS. */
  let held = null;
  const releaseLink = () => {
    if (!held) return;
    held.link.setAttribute("href", held.url);
    held.link.removeAttribute("data-held");
    held = null;
  };
  const openHeld = (newTab) => {
    const url = new URL(held.url, location.href);
    if (newTab || held.link.target === "_blank") { window.open(url.href, "_blank", "noopener"); return; }
    const sameDoc = url.origin === location.origin && url.pathname === location.pathname && url.search === location.search;
    const el = sameDoc && url.hash ? document.getElementById(decodeURIComponent(url.hash.slice(1))) : null;
    if (el) { history.pushState(null, "", url.hash); el.scrollIntoView({ behavior }); return; }
    location.href = url.href;
  };
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType === "touch") return;
    const t = e.target instanceof Element ? e.target : null;
    if (held && t && held.link.contains(t)) return;
    releaseLink();
    const a = t && t.closest(".site-header a[href], a[data-no-preview][href]");
    if (!a) return;
    held = { link: a, url: a.getAttribute("href") };
    a.setAttribute("data-held", "");
    a.removeAttribute("href");
  });
  document.addEventListener("pointerout", (e) => {
    if (held && !(e.relatedTarget instanceof Node && held.link.contains(e.relatedTarget))) releaseLink();
  });
  window.addEventListener("blur", releaseLink);
  document.addEventListener("click", (e) => {
    if (!held || e.button !== 0 || !(e.target instanceof Node) || !held.link.contains(e.target)) return;
    e.preventDefault();
    openHeld(e.ctrlKey || e.metaKey || e.shiftKey);
  });
  document.addEventListener("auxclick", (e) => {
    if (!held || e.button !== 1 || !(e.target instanceof Node) || !held.link.contains(e.target)) return;
    e.preventDefault();
    openHeld(true);
  });

  /* Header background once the page scrolls */
  const hero = $(".hero");
  const header = $("#site-header");
  const syncHeader = () => header.classList.toggle("scrolled", window.scrollY > 12);
  syncHeader();
  window.addEventListener("scroll", syncHeader, { passive: true });

  /* Mobile navigation */
  const toggle = $("#nav-toggle");
  const mobile = $("#mobile-nav");
  function setNav(open) {
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    mobile.setAttribute("aria-hidden", String(!open));
    mobile.classList.toggle("open", open);
    document.body.classList.toggle("nav-open", open);
    if (open && canAnimate) {
      animate($$("a", mobile), {
        opacity: [0, 1],
        translateY: [14, 0],
        delay: stagger(50, { start: 80 }),
        duration: 450,
        ease: "outExpo",
      });
    }
  }
  /* Touch: a tap that lands while the page is still coasting from a fling stops the
     scroll, and many mobile browsers never turn that tap into a click. So for touch we
     open/close on pointerup (a still finger = a tap) and skip the click that may follow.
     Mouse and keyboard still use click. */
  let touchToggleAt = -1e9;
  let touchDown = null;
  toggle.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch") touchDown = { x: e.clientX, y: e.clientY };
  });
  toggle.addEventListener("pointerup", (e) => {
    if (e.pointerType !== "touch" || !touchDown) return;
    const moved = Math.hypot(e.clientX - touchDown.x, e.clientY - touchDown.y) > 10;
    touchDown = null;
    if (moved) return;
    touchToggleAt = performance.now();
    setNav(toggle.getAttribute("aria-expanded") !== "true");
  });
  toggle.addEventListener("pointercancel", () => { touchDown = null; });
  toggle.addEventListener("click", () => {
    if (performance.now() - touchToggleAt < 600) return; // the pointerup above already handled this tap
    setNav(toggle.getAttribute("aria-expanded") !== "true");
  });
  $$("a", mobile).forEach((a) => a.addEventListener("click", () => setNav(false)));
  window.matchMedia("(min-width: 861px)").addEventListener("change", (e) => e.matches && setNav(false));

  /* Shake toast (phones only): shake the phone and a toast drops in from the top.
     Android listens right away. iOS needs a one-time motion permission, which has to be
     asked from a tap, so it is requested on the first tap anywhere on the page.
     Wrap a word in *asterisks* inside a message to make it italic and accent coloured. */
  (() => {
    if (!window.DeviceMotionEvent || !window.matchMedia("(hover: none) and (pointer: coarse)").matches) return;
    const MESSAGES = [
      "Easy there! Shake too hard and the badges will fall off.",
      "Gentle, please. The binary is barely clinging to the screen.",
      "Whoa, those badges were glued on this morning. They are not dry yet.",
      "Keep going and every 1 and 0 will shake loose. I am not sweeping that up.",
      "Steady hands! One more shake and a badge is taking a very long fall.",
      "We have *very* steady hands, don’t we?",
    ];
    const SHAKE_DELTA = 7;       // m/s^2 swing between two readings that counts as a jolt (was 15: needed a very hard shake)
    const SHAKE_JOLTS = 3;       // separate jolts needed...
    const SHAKE_WINDOW_MS = 1000; // ...within this long
    const SHAKE_MIN_GAP_MS = 90; // one stroke of the shake spans several readings, so jolts closer than this count once
    const COOLDOWN_MS = 4000;    // minimum gap between toasts
    const SHOW_MS = 3200;
    let toast = null, hideTimer = 0, lastShown = -1e9, msgIdx = 0;

    /* Build the message with DOM nodes (no innerHTML): *word* becomes <em>word</em> */
    function fillToast(text) {
      toast.replaceChildren();
      text.split(/\*([^*]+)\*/).forEach((part, i) => {
        if (i % 2) {
          const em = document.createElement("em");
          em.textContent = part;
          toast.appendChild(em);
        } else if (part) {
          toast.appendChild(document.createTextNode(part));
        }
      });
    }

    function showToast(text) {
      const now = performance.now();
      if (now - lastShown < COOLDOWN_MS) return;
      lastShown = now;
      if (!toast) {
        const style = document.createElement("style");
        style.textContent =
          ".shake-toast{position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 88px);z-index:200;" +
          "width:max-content;max-width:min(94vw,520px);padding:8px 16px;background:rgba(18,21,25,.94);color:var(--text);" +
          "font:500 12px/1.4 var(--font-mono);text-align:center;pointer-events:none;" +
          "box-shadow:inset 3px 0 var(--accent),inset -3px 0 var(--accent);" +
          "clip-path:polygon(0 0,calc(100% - 10px) 0,100% 10px,100% 100%,10px 100%,0 calc(100% - 10px));" +
          "opacity:0;transform:translate(-50%,-14px);transition:opacity .3s var(--ease),transform .4s var(--ease)}" +
          ".shake-toast em{font-style:italic;font-weight:700;color:var(--accent)}" +
          ".shake-toast.show{opacity:1;transform:translate(-50%,0)}";
        document.head.appendChild(style);
        toast = document.createElement("div");
        toast.className = "shake-toast";
        toast.setAttribute("role", "status");
        toast.setAttribute("aria-live", "polite");
        document.body.appendChild(toast);
      }
      fillToast(text || MESSAGES[msgIdx++ % MESSAGES.length]);
      void toast.offsetWidth; // restart the transition if it was mid-hide
      toast.classList.add("show");
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => toast.classList.remove("show"), SHOW_MS);
    }

    /* Pull down at the very top of the page and the toast says there is nothing up there. */
    const PULL_MESSAGES = ["Nothing up here. Go back down.", "Pulling will not make the page any taller.", "That is the top. I checked."];
    let pullY = null, pullIdx = 0;
    window.addEventListener("touchstart", (e) => { pullY = scrollY <= 0 ? e.touches[0].clientY : null; }, { passive: true });
    window.addEventListener("touchmove", (e) => {
      if (pullY !== null && e.touches[0].clientY - pullY > 80) { pullY = null; showToast(PULL_MESSAGES[pullIdx++ % PULL_MESSAGES.length]); }
    }, { passive: true });

    const HARD_DELTA = 16; // m/s^2 swing for a hard jolt: two of them within a second spill digits out of the binary field
    let lastMag = null, jolts = [], hardJolts = [], lastSpill = -1e9;
    function onMotion(e) {
      const a = e.accelerationIncludingGravity;
      if (!a) return;
      const mag = Math.hypot(a.x || 0, a.y || 0, a.z || 0);
      /* The fall direction comes from onTilt below, not from these accelerometer axes. */
      /* A far harder shake than the toast needs: spill some digits out of the field. */
      const d = lastMag === null ? 0 : Math.abs(mag - lastMag);
      if (d > HARD_DELTA) {
        const t = performance.now();
        hardJolts = hardJolts.filter((j) => t - j < SHAKE_WINDOW_MS);
        if (!hardJolts.length || t - hardJolts[hardJolts.length - 1] >= SHAKE_MIN_GAP_MS) hardJolts.push(t);
        if (hardJolts.length >= 2 && t - lastSpill > 6000) {
          hardJolts = [];
          lastSpill = t;
          window.BinaryField?.spill?.(Math.min(1, (d - HARD_DELTA) / 24));
        }
      }
      if (lastMag !== null && Math.abs(mag - lastMag) > SHAKE_DELTA) {
        const t = performance.now();
        jolts = jolts.filter((j) => t - j < SHAKE_WINDOW_MS);
        if (jolts.length && t - jolts[jolts.length - 1] < SHAKE_MIN_GAP_MS) { lastMag = mag; return; }
        jolts.push(t);
        if (jolts.length >= SHAKE_JOLTS) { jolts = []; showToast(); }
      }
      lastMag = mag;
    }
    /* Which way is down on the screen. deviceorientation (beta/gamma) means the same thing on iOS
       and Android, unlike the accelerometer axes, whose signs differ between browsers. */
    function onTilt(e) {
      if (e.beta == null || e.gamma == null) return;
      const b = (e.beta * Math.PI) / 180, g = (e.gamma * Math.PI) / 180;
      const gx0 = Math.cos(b) * Math.sin(g), gy0 = Math.sin(b); // gravity along the screen axes, in g
      const [gx, gy] = [[gx0, gy0], [gy0, -gx0], [-gx0, -gy0], [-gy0, gx0]][((((screen.orientation ? screen.orientation.angle : window.orientation) || 0) / 90) | 0) & 3];
      const dz = (v) => (Math.abs(v) < 0.15 ? 0 : v - Math.sign(v) * 0.15); // ~9 degrees of slack so a slightly tilted hand still drops straight down
      window.BinaryField?.setGravity?.(dz(gx) * 9.8, dz(gy) * 9.8);
    }
    const listen = () => {
      window.addEventListener("devicemotion", onMotion, { passive: true });
      window.addEventListener("deviceorientation", onTilt, { passive: true });
    };

    if (typeof DeviceMotionEvent.requestPermission === "function") {
      window.addEventListener("pointerup", () => {
        DeviceMotionEvent.requestPermission().then((s) => { if (s === "granted") listen(); }).catch(() => {});
      }, { once: true });
    } else {
      listen();
    }
  })();

  /* Scroll helpers */
  $("#scroll-cue")?.addEventListener("click", () => $("#about").scrollIntoView({ behavior }));
  $("#back-to-top")?.addEventListener("click", () => window.scrollTo({ top: 0, behavior }));

  /* Badge demo: hover tooltip is CSS, popup and rotation are here */
  if ($("#badge-demo")) {
  const samples = [
    { icon: "images/heart.png", name: "Shadow", desc: "I code and like Teto.", main: "#1d1d1d", second: "#4a1a15", color: "#ffffff", anim: "scale" },
    { icon: "images/Disc.png", name: "Preset", desc: "A saved badge you can apply again.", main: "#111c33", second: "#24468a", color: "#e8f0ff", anim: "slide" },
    { icon: "images/clover.png", name: "Pack", desc: "A bundle of badges you can share.", main: "#12241a", color: "#d6ffe6", anim: "fade" },
  ];
  let idx = 0;
  const chip = $("#badge-chip");
  const popup = $("#badge-popup");
  const demo = $("#badge-demo");
  const tip = $("#badge-tooltip");
  const cardOpen = () => !popup.hidden && popup.dataset.open === "1";

  /* Badge icons are images (images/heart.png, Disc.png, clover.png) */
  function setIcon(el, src) {
    let img = el.firstElementChild;
    if (!img || img.tagName !== "IMG") {
      img = document.createElement("img");
      img.alt = "";
      img.draggable = false;
      el.replaceChildren(img);
    }
    img.src = src;
  }

  let rollId = 0;

  function renderBadge() {
    const s = samples[idx];
    setIcon($("#chip-glyph"), s.icon);
    setIcon($("#pop-glyph"), s.icon);
    $("#chip-name").textContent = s.name;
    $("#pop-name").textContent = s.name;
    $("#pop-desc").textContent = s.desc;
    setIcon($("#tip-glyph"), s.icon);
    $("#tip-name").textContent = s.name;
    renderTheme();
  }

  /* Colors and animation style per sample, same idea as the badge editor:
     solid or gradient background, name color, fade / scale / slide. */
  function renderTheme() {
    const s = samples[idx];
    const row = demo.closest(".demo-row") || demo;
    const set = (k, v) => { demo.style.setProperty(k, v); row.style.setProperty(k, v); };
    /* Only the base colors are set here. The gradients, pointer colors and the smooth
       color glide between badges are all derived in CSS (see the @property block). */
    set("--bd-main", s.main);
    set("--bd-second", s.second || s.main);
    set("--bd-name", s.color);
    syncTail();
    tip.dataset.anim = s.anim;
  }

  /* Center the card on the badge, keep it inside the screen, aim the tail at the badge */
  function syncTail() {
    const vw = document.documentElement.clientWidth;
    const w = Math.min(230, vw * 0.8);
    const c = chip.getBoundingClientRect();
    const d = demo.getBoundingClientRect();
    const center = c.left + c.width / 2;
    const left = Math.max(8, Math.min(center - w / 2, vw - w - 8));
    demo.style.setProperty("--card-x", left - d.left + "px");
    demo.style.setProperty("--tail-x", Math.max(20, Math.min(center - left, w - 20)) + "px");
  }

  /* Same idea for the quick popup: centered, nudged only if it would leave the screen */
  function placeTip() {
    const vw = document.documentElement.clientWidth;
    const c = chip.getBoundingClientRect();
    const w = tip.offsetWidth;
    const left = c.left + c.width / 2 - w / 2;
    const shift = Math.max(8 - left, 0) - Math.max(left + w - (vw - 8), 0);
    demo.style.setProperty("--tip-shift", shift + "px");
  }

  function openPopup() {
    popup.dataset.open = "1";
    popup.hidden = false;
    tip.classList.remove("show");
    syncTail();
    chip.setAttribute("aria-expanded", "true");
    if (canAnimate) {
      const a = samples[idx].anim;
      const from = { translateY: [0, 0], scale: [1, 1] };
      if (a === "scale") from.scale = [0.9, 1];
      if (a === "slide") from.translateY = [10, 0];
      animate(popup, Object.assign({ opacity: [0, 1], duration: 320, ease: "outExpo", onComplete: () => { if (popup.dataset.open === "1") popup.style.transform = ""; } }, from));
    }
  }

  function closePopup() {
    if (popup.hidden) return;
    popup.dataset.open = "0";
    chip.setAttribute("aria-expanded", "false");
    if (!canAnimate) { popup.hidden = true; return; }
    animate(popup, {
      opacity: 0,
      translateY: 6,
      duration: 180,
      ease: "outQuad",
      onComplete: () => { if (popup.dataset.open !== "1") popup.hidden = true; },
    });
  }

  chip.addEventListener("click", () => (popup.hidden || popup.dataset.open === "0" ? openPopup() : closePopup()));
  /* Quick popup on hover / keyboard focus, hidden while the full card is open */
  const showTip = () => { if (cardOpen()) return; placeTip(); tip.classList.add("show"); };
  const hideTip = () => tip.classList.remove("show");
  chip.addEventListener("mouseenter", showTip);
  chip.addEventListener("mouseleave", hideTip);
  chip.addEventListener("focus", () => { if (chip.matches(":focus-visible")) showTip(); });
  chip.addEventListener("blur", hideTip);
  window.addEventListener("resize", syncTail);
  $("#badge-popup-close").addEventListener("click", () => { closePopup(); chip.focus(); });
  $("#badge-rotate").addEventListener("click", () => {
    const btn = $("#badge-rotate");
    const w0 = chip.getBoundingClientRect().width;
    idx = (idx + 1) % samples.length;
    renderBadge();
    if (!canAnimate) return;
    const w1 = chip.getBoundingClientRect().width;
    const id = ++rollId;
    /* drop leftover transforms afterwards so icons and text render crisp again */
    const clearTf = (els) => () => { if (id === rollId) els.forEach((e) => { e.style.transform = ""; }); };

    /* icons spin and pop in */
    const glyphs = [$("#chip-glyph"), $("#pop-glyph")];
    animate(glyphs, { scale: [0.3, 1], rotate: [-200, 0], duration: 760, ease: "outBack(2)", onComplete: clearTf(glyphs) });

    /* names and description roll up into place */
    const names = [$("#chip-name"), $("#pop-name")];
    const desc = [$("#pop-desc")];
    animate(names, { opacity: [0, 1], translateY: [10, 0], duration: 600, ease: "outExpo", onComplete: clearTf(names) });
    animate(desc, { opacity: [0, 1], translateY: [10, 0], duration: 600, delay: 90, ease: "outExpo", onComplete: clearTf(desc) });

    /* the badge button springs to its new width (this is what used to snap), Rotate follows it */
    if (Math.abs(w1 - w0) > 1) {
      chip.classList.add("morphing");
      animate(chip, {
        width: [w0 + "px", w1 + "px"],
        duration: 850,
        ease: "outElastic(1, .6)",
        onUpdate: syncTail,
        onComplete: () => { chip.style.width = ""; chip.classList.remove("morphing"); syncTail(); },
      });
    }
    animate(chip, { scale: [0.9, 1], duration: 900, ease: "outElastic(1, .5)", onComplete: clearTf([chip]) });

    /* ring pulse on the badge button, press bounce on the Rotate button */
    chip.classList.remove("bd-pulse");
    void chip.offsetWidth;
    chip.classList.add("bd-pulse");
    chip.addEventListener("animationend", () => chip.classList.remove("bd-pulse"), { once: true });
    animate(btn, { scale: [0.9, 1], duration: 550, ease: "outBack(2)", onComplete: clearTf([btn]) });

    /* if the card is open it gives a little bump too */
    if (cardOpen()) animate(popup, { scale: [0.96, 1], duration: 550, ease: "outBack", onComplete: clearTf([popup]) });
  });
  document.addEventListener("click", (e) => {
    if (!demo.contains(e.target) && !e.target.closest("#badge-rotate")) closePopup();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !popup.hidden) { closePopup(); chip.focus(); }
  });
  renderTheme();
  }
  document.addEventListener("keydown", (e) => e.key === "Escape" && setNav(false));

  /* Hero binary field artwork. Runs even without Anime.js / with reduced motion,
     it just falls back to a static field (see binary-field.js). */
  if (window.BinaryField) {
    window.BinaryField.init({ hero, anime: A, animated: canAnimate });
  }

  if (!canAnimate) return;

  /* Page entrance */
  if (hero) createTimeline({ defaults: { ease: "outExpo" } })
    .add(".hero-eyebrow", { opacity: [0, 1], translateY: [12, 0], duration: 800 })
    .add(".hero-title .word", { translateY: ["110%", "0%"], duration: 1100, delay: stagger(70) }, "-=500")
    .add(".hero .hero-sub, .hero .hero-actions", { opacity: [0, 1], translateY: [16, 0], duration: 900, delay: stagger(100) }, "-=700")
    .add(".scroll-cue", { opacity: [0, 1], duration: 800 }, "-=400");

  /* Section reveals as they scroll into view */
  const revealObserver = new IntersectionObserver(
    (entries) => entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      revealObserver.unobserve(entry.target);
      animate(entry.target, { opacity: [0, 1], translateY: [20, 0], duration: 900, ease: "outExpo" });
    }),
    { rootMargin: "0px 0px -8% 0px", threshold: 0.12 }
  );
  $$(".reveal-up, .reveal-line").filter((el) => !el.closest(".hero")).forEach((el) => revealObserver.observe(el));

  /* Number counters. github-stats.js is deferred, so it always runs after
     this script — and its live fetch can resolve even later than that. So
     we never trust a data-count value captured once at setup: every tween
     reads it fresh when it actually fires, and a live correction that lands
     after the counter has already run (or is still running) triggers a
     quick re-tween to the corrected number instead of leaving the stale
     fallback on screen. */
  $$("[data-count]").forEach((el) => {
    const state = { v: 0 };
    let tween = null;
    let started = false;
    el.textContent = "0";

    function countTo(end) {
      if (tween) tween.pause();
      tween = animate(state, {
        v: end,
        duration: started ? 500 : 2600,
        ease: "outExpo",
        onUpdate: () => { el.textContent = Math.round(state.v); },
      });
      started = true;
    }

    const counterObserver = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting) return;
      counterObserver.disconnect();
      countTo(Number(el.dataset.count));
    });
    counterObserver.observe(el);

    el.addEventListener("stats:updated", () => { if (started) countTo(Number(el.dataset.count)); });
  });

  /* Word roll: drops in from above, or rises in from below.
     Uses measured pixel offsets, not percent strings — anime.js won't
     reliably tween a negative percent transform. */
  $$("[data-roll]").forEach((word) => {
    const dir = word.dataset.roll === "down" ? -1 : 1;
    const dist = word.offsetHeight;
    word.style.transform = `translateY(${dir * dist}px)`;
    const rollObserver = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting) return;
      rollObserver.disconnect();
      animate(word, { translateY: [dir * dist, 0], duration: 2600, ease: "outExpo" });
    });
    rollObserver.observe(word.closest(".stat, li") || word.parentElement);
  });

  /* Small nudge on external link arrows */
  $$(".btn, .gist-link, .quest-links a").forEach((link) => {
    const icon = $(".ext-icon", link);
    if (!icon) return;
    const move = (x, y) => animate(icon, { translateX: x, translateY: y, duration: 220, ease: "outQuad" });
    link.addEventListener("mouseenter", () => move(3, -3));
    link.addEventListener("mouseleave", () => move(0, 0));
    link.addEventListener("focus", () => move(3, -3));
    link.addEventListener("blur", () => move(0, 0));
  });
  window.__ready = true;
})();