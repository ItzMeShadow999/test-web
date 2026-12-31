/* Hero binary field artwork.
   Full-bleed grid of muted "0"/"1" characters filling the entire hero as a
   background layer, fading out toward the edges and dimming slightly behind
   the centered title so the text stays legible. There's no centerpiece mark
   anymore — the field itself is the artwork. Kept deliberately quiet: low
   density, low contrast, slow flicker, and a soft pointer response, so it
   reads as texture rather than as a display. Works with or without Anime.js:
   `animated` just decides whether cells flicker over time or the field is
   drawn once and left static (also honors reduced motion, since the caller
   only passes animated:true when it's safe to move).
   Color: the resting field is the site's own original warm rust/red-orange,
   same hue as --accent, kept muted. On top of that quiet base, two
   flourishes read as "sci-fi HUD": near the cursor, digits ease toward a
   punchier hover-orange with a real canvas shadowBlur glow, turned up a
   notch (paintCell), and every few seconds a small cluster flashes red
   (--hero-glitch) as a "signal glitch" (flickerTick). All the actual RGB
   numbers live in style.css as --hero-field-rgb-base/-range, --hero-hud-rgb
   and --hero-glitch-rgb (see init()), not here, so CSS stays the one place
   that defines the palette. */
(() => {
  const CELL = 20; // px between digit centers, before DPR scaling
  const FONT = "11px 'JetBrains Mono', ui-monospace, monospace";
  const FLICKER_POOL = 0.02; // fraction of cells eligible to flicker per tick
  const FLICKER_MS = 220; // ms between flicker ticks
  const POINTER_RADIUS = 100; // px, how far the cursor's push/glow reaches
  const POINTER_PUSH = 10; // px, max distance a digit gets shoved outward
  const POINTER_EASE = 0.16; // 0-1, how quickly digits catch up each frame

  function smoothstep(edge0, edge1, x) {
    const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  // Parses a CSS custom property like "90, 115, 120" into [90, 115, 120].
  // Falls back to `fallback` if the property is missing or malformed, so a
  // page that hasn't picked up the latest style.css still renders correctly.
  function readRgbTriple(styles, propName, fallback) {
    const raw = styles.getPropertyValue(propName);
    if (!raw) return fallback;
    const parts = raw.split(",").map((n) => parseInt(n.trim(), 10));
    if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return fallback;
    return parts;
  }

  function init({ hero, animated }) {
    if (!hero) return; // pages without a .hero (archive.html, api.html) have nothing to draw into
    const canvas = hero.querySelector(".hv-canvas");
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext("2d");
    const container = canvas.parentElement; // .hero-visual
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    // Digit color: driven by tokens in style.css — the site's own original
    // warm orange for the resting field, plus two colors that already exist
    // elsewhere on the site (not invented) for the flourish: -hud is the
    // brighter hover-orange from .btn-primary:hover, -glitch is --text.
    const heroStyles = getComputedStyle(hero);
    const colorBase = readRgbTriple(heroStyles, "--hero-field-rgb-base", [120, 95, 90]);
    const colorRange = readRgbTriple(heroStyles, "--hero-field-rgb-range", [45, 25, 20]);
    const hudRgb = readRgbTriple(heroStyles, "--hero-hud-rgb", [255, 98, 80]);
    const glitchRgb = readRgbTriple(heroStyles, "--hero-glitch-rgb", [237, 39, 29]);
    const GLITCH_CHANCE = 0.05; // per flicker tick (~220ms) → a cluster flashes roughly every 4-5s
    const GLITCH_MS = [160, 300]; // min/max duration of one glitch flash

    let cols = 0;
    let rows = 0;
    let w = 0;
    let h = 0;
    let cells = []; // flat array: { ch, alpha, warm }
    let raf = null;
    let flickerTimer = null;
    let resizeTimer = null;
    let visible = true;
    let pointerRaf = null;
    let particles = []; // digits currently falling after a shake
    let gapped = []; // cells left empty (or fading back in) after a shake
    let spillRaf = null;
    const pointer = { x: -9999, y: -9999, active: false };

    function edgeFade(nx, ny) {
      // nx, ny in [0,1]. Feather all four edges.
      const fx = Math.min(smoothstep(0, 0.14, nx), smoothstep(0, 0.14, 1 - nx));
      const fy = Math.min(smoothstep(0, 0.16, ny), smoothstep(0, 0.16, 1 - ny));
      return fx * fy;
    }

    function centerDim(nx, ny) {
      // Dim digits sitting behind the centered title/text so it stays legible.
      const dx = nx - 0.5;
      const dy = ny - 0.5;
      const dist = Math.sqrt(dx * dx + dy * dy);
      return 0.38 + 0.62 * smoothstep(0.1, 0.4, dist);
    }

    function buildGrid() {
      const rect = container.getBoundingClientRect();
      w = Math.max(1, Math.round(rect.width));
      h = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = FONT;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      cols = Math.max(1, Math.floor(w / CELL));
      rows = Math.max(1, Math.floor(h / CELL));
      const offX = (w - cols * CELL) / 2 + CELL / 2;
      const offY = (h - rows * CELL) / 2 + CELL / 2;

      particles = [];
      gapped = [];
      cells = new Array(cols * rows);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = offX + c * CELL;
          const y = offY + r * CELL;
          const nx = x / w;
          const ny = y / h;
          const base = 0.06 + Math.random() * 0.26;
          const fade = edgeFade(nx, ny) * centerDim(nx, ny);
          cells[r * cols + c] = {
            x,
            y,
            ch: Math.random() < 0.5 ? "0" : "1",
            alpha: base * fade,
            warm: Math.random(), // intensity mix, 0-1: 0 = dim rust, 1 = brighter orange
            ox: 0, // current eased push-away offset from the cursor
            oy: 0,
            glow: 0, // current eased brightness boost from the cursor
            glitchUntil: 0, // performance.now() timestamp; while now < this, paints as --hero-glitch instead
            vis: 1, // 0-1 fade; 0 while the digit has fallen out of the field after a shake
            goneUntil: 0, // performance.now() timestamp when the gap starts filling back in
          };
        }
      }
    }

    function paintCell(cell, now) {
      if (cell.vis < 0.02) return; // fallen out of the field for now
      const isGlitch = now < cell.glitchUntil;
      let r, g, b, alpha;

      if (isGlitch) {
        r = glitchRgb[0]; g = glitchRgb[1]; b = glitchRgb[2];
        alpha = Math.min(0.9, cell.alpha * 2.4);
        ctx.shadowColor = `rgba(${r}, ${g}, ${b}, 0.95)`;
        ctx.shadowBlur = 14;
      } else {
        const mix = Math.min(1, cell.warm + cell.glow * 0.5);
        r = colorBase[0] + Math.round(colorRange[0] * mix);
        g = colorBase[1] + Math.round(colorRange[1] * mix);
        b = colorBase[2] + Math.round(colorRange[2] * mix);
        // Close to the cursor, ease the muted field color toward the
        // punchier hover-orange and light up with real shadowBlur — this is
        // the "flare" moment, everywhere else stays quiet texture.
        if (cell.glow > 0.02) {
          r += Math.round((hudRgb[0] - r) * cell.glow * 0.85);
          g += Math.round((hudRgb[1] - g) * cell.glow * 0.85);
          b += Math.round((hudRgb[2] - b) * cell.glow * 0.85);
        }
        alpha = Math.min(0.6, cell.alpha * (1 + cell.glow * 0.8));
        if (cell.glow > 0.1) {
          ctx.shadowColor = `rgba(${r}, ${g}, ${b}, ${Math.min(1, alpha * 1.7).toFixed(3)})`;
          ctx.shadowBlur = 12 * cell.glow;
        } else {
          ctx.shadowBlur = 0;
        }
      }

      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(alpha * cell.vis).toFixed(3)})`;
      ctx.fillText(cell.ch, cell.x + cell.ox, cell.y + cell.oy);
    }

    function draw() {
      ctx.clearRect(0, 0, w, h);
      const now = performance.now();
      for (let i = 0; i < cells.length; i++) paintCell(cells[i], now);
      paintParticles();
      ctx.shadowBlur = 0; // don't leak glow state onto whatever draws next
    }

    // Push digits away from the cursor and brighten them nearby, easing
    // smoothly back to rest once the pointer moves off or leaves.
    function updatePointer() {
      let settling = false;
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        let tx = 0, ty = 0, glow = 0;
        if (pointer.active) {
          const dx = cell.x - pointer.x;
          const dy = cell.y - pointer.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < POINTER_RADIUS) {
            const force = 1 - dist / POINTER_RADIUS;
            const eased = force * force;
            const nx = dist > 0.01 ? dx / dist : 0;
            const ny = dist > 0.01 ? dy / dist : 1;
            tx = nx * eased * POINTER_PUSH;
            ty = ny * eased * POINTER_PUSH;
            glow = eased;
          }
        }
        cell.ox += (tx - cell.ox) * POINTER_EASE;
        cell.oy += (ty - cell.oy) * POINTER_EASE;
        cell.glow += (glow - cell.glow) * POINTER_EASE;
        if (Math.abs(cell.ox) > 0.05 || Math.abs(cell.oy) > 0.05 || cell.glow > 0.01) settling = true;
      }

      return settling;
    }

    function pointerLoop() {
      const stillMoving = updatePointer();
      draw();
      if (pointer.active || stillMoving) {
        pointerRaf = requestAnimationFrame(pointerLoop);
      } else {
        pointerRaf = null;
      }
    }

    function ensurePointerLoop() {
      if (!pointerRaf) pointerRaf = requestAnimationFrame(pointerLoop);
    }

    function onPointerMove(e) {
      const rect = container.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
      pointer.active = true;
      ensurePointerLoop();
    }

    function onPointerLeave() {
      pointer.active = false;
      ensurePointerLoop();
    }

    function onPointerEnd() {
      // Touch devices don't fire pointerleave when the finger lifts, so
      // release on pointerup/pointercancel too and let it ease back to rest.
      pointer.active = false;
      ensurePointerLoop();
    }

    /* Shake spill: a hard shake knocks some digits out of the field. They fall with gravity
       (the way the phone is tilted, fed by setGravity), bounce off the hero edges and skid to a
       stop, while their cells stay empty for a few seconds before fading back in. */
    const SPILL_G = 2400; // px/s^2 at a full 1g tilt
    const grav = { x: 0, y: 9.8 }; // m/s^2 in screen axes, eased so a shaking hand cannot whip it around
    let spillT = 0;

    function setGravity(gx, gy) {
      grav.x += (gx - grav.x) * 0.15;
      grav.y += (gy - grav.y) * 0.15;
    }

    function spill(strength) {
      if (!animated || !visible) return;
      const r = container.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) return; // hero is scrolled out of view
      const now = performance.now();
      const share = 0.2 + 0.2 * strength; // some of the digits, never all
      const kick = 300 + 500 * strength;
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        if (cell.vis < 1 || cell.alpha < 0.03 || Math.random() > share) continue;
        cell.vis = 0;
        cell.goneUntil = now + 5000 + Math.random() * 4000;
        gapped.push(cell);
        particles.push({
          cell,
          ch: cell.ch,
          x: cell.x + cell.ox,
          y: cell.y + cell.oy,
          vx: (Math.random() - 0.5) * kick,
          vy: (Math.random() - 0.5) * kick,
          pad: Math.random() * 28, // each digit rests a little off the edge so they pile up in a band
          a: Math.min(0.6, 0.2 + cell.alpha),
        });
      }
      if (!spillRaf) spillRaf = requestAnimationFrame(spillLoop);
    }

    function spillLoop(t) {
      const dt = Math.min(0.032, (t - (spillT || t)) / 1000);
      spillT = t;
      const now = performance.now();
      const gx = (grav.x / 9.8) * SPILL_G;
      const gy = (grav.y / 9.8) * SPILL_G;
      const bounce = (v) => (Math.abs(v) < 20 ? 0 : -v * 0.5);
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        if (now >= p.cell.goneUntil) { particles.splice(i, 1); continue; }
        p.vx = (p.vx + gx * dt) * (1 - 0.1 * dt);
        p.vy = (p.vy + gy * dt) * (1 - 0.1 * dt);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const lo = 6 + p.pad;
        if (p.x < lo) { p.x = lo; p.vx = bounce(p.vx); p.vy *= 0.98; }
        else if (p.x > w - lo) { p.x = w - lo; p.vx = bounce(p.vx); p.vy *= 0.98; }
        if (p.y < lo) { p.y = lo; p.vy = bounce(p.vy); p.vx *= 0.98; }
        else if (p.y > h - lo) { p.y = h - lo; p.vy = bounce(p.vy); p.vx *= 0.98; }
      }
      for (let i = gapped.length - 1; i >= 0; i--) {
        const c = gapped[i];
        if (now < c.goneUntil) continue;
        c.vis += (1 - c.vis) * 0.05 + 0.002;
        if (c.vis >= 0.99) { c.vis = 1; gapped.splice(i, 1); }
      }
      draw();
      if (gapped.length) spillRaf = requestAnimationFrame(spillLoop);
      else { spillRaf = null; spillT = 0; }
    }

    function paintParticles() {
      if (!particles.length) return;
      const now = performance.now();
      ctx.shadowBlur = 0;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const fade = Math.min(1, (p.cell.goneUntil - now) / 700);
        ctx.fillStyle = `rgba(${hudRgb[0]}, ${hudRgb[1]}, ${hudRgb[2]}, ${(p.a * fade).toFixed(3)})`;
        ctx.fillText(p.ch, p.x, p.y);
      }
    }

    function flickerTick() {
      if (!visible) return;
      const count = Math.max(1, Math.round(cells.length * FLICKER_POOL));
      for (let i = 0; i < count; i++) {
        const idx = (Math.random() * cells.length) | 0;
        const cell = cells[idx];
        const nx = cell.x / w;
        const ny = cell.y / h;
        const base = 0.06 + Math.random() * 0.26;
        cell.alpha = base * edgeFade(nx, ny) * centerDim(nx, ny);
        if (Math.random() < 0.3) cell.ch = cell.ch === "0" ? "1" : "0";
        cell.warm = Math.random();
      }

      // Rare "signal glitch": flash a small cluster of neighboring digits in
      // --hero-glitch (a vivid red) for a couple hundred ms. Purely a style
      // flourish, kept rare enough that the field still reads as quiet
      // texture the rest of the time.
      if (cells.length && Math.random() < GLITCH_CHANCE) {
        const now = performance.now();
        const clusterSize = 3 + Math.floor(Math.random() * 4);
        const originIdx = (Math.random() * cells.length) | 0;
        for (let k = 0; k < clusterSize; k++) {
          const idx = Math.min(cells.length - 1, Math.max(0, originIdx + k - (clusterSize >> 1)));
          cells[idx].glitchUntil = now + GLITCH_MS[0] + Math.random() * (GLITCH_MS[1] - GLITCH_MS[0]);
        }
      }

      draw();
    }

    function loop() {
      flickerTick();
      flickerTimer = setTimeout(() => { raf = requestAnimationFrame(loop); }, FLICKER_MS);
    }

    function start() {
      buildGrid();
      draw();
      if (animated) {
        stop();
        raf = requestAnimationFrame(loop);
      }
    }

    function stop() {
      if (raf) cancelAnimationFrame(raf);
      if (flickerTimer) clearTimeout(flickerTimer);
      raf = null;
      flickerTimer = null;
    }

    function onResize() {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(start, 150);
    }

    document.addEventListener("visibilitychange", () => {
      visible = document.visibilityState === "visible";
      if (visible && animated && !raf) raf = requestAnimationFrame(loop);
      if (!visible) {
        stop();
        if (pointerRaf) cancelAnimationFrame(pointerRaf);
        pointerRaf = null;
        pointer.active = false;
      }
    });

    window.addEventListener("resize", onResize, { passive: true });

    // Listen on the whole hero: .hero-inner sits on top of .hero-visual, so
    // events on the visual itself never fire. Coordinates stay container-relative.
    // Pointer Events cover mouse, touch, and pen alike.
    hero.addEventListener("pointermove", onPointerMove, { passive: true });
    hero.addEventListener("pointerdown", onPointerMove, { passive: true });
    hero.addEventListener("pointerleave", onPointerLeave, { passive: true });
    hero.addEventListener("pointerup", onPointerEnd, { passive: true });
    hero.addEventListener("pointercancel", onPointerEnd, { passive: true });

    // Used by the shake handler in script.js (phones only)
    window.BinaryField.spill = spill;
    window.BinaryField.setGravity = setGravity;

    start();
  }

  window.BinaryField = { init };
})();