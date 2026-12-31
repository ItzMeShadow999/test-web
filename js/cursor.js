/* Custom distance-stretch cursor. Self-contained, no dependencies. */
(() => {
  /* Skip on touch / mobile. Needs a PRIMARY pointer that is fine and can hover
     (a phone with a stylus or a paired mouse still reports any-pointer: fine,
     which is why the old check let it through), and a viewport wider than the
     640px mobile layout. */
  const isDesktopPointer =
    window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
    !window.matchMedia("(max-width: 640px)").matches;
  if (!isDesktopPointer) return;

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---- Tunable constants ---- */
  const REST_LEN = 19;              // tail length at rest, px (from tip)
  const MAX_EXTRA_LEN = 13;         // extra tail length added at full stretch, px
  const HALF_WIDTH = 8.5;           // half width of the shape at rest, px
  const MIN_WIDTH_FACTOR = 0.55;    // perpendicular compression at full stretch
  const MAX_DIST = 260;             // px of continuous travel that maxes out the distance factor
  const DIST_EASE = 1.5;            // >1 curves the distance factor so tiny movements barely register at all
  const MAX_SPEED = 1.1;            // px/ms that maxes out the speed factor — full stretch needs BOTH factors near max
  const POS_SMOOTH_MS = 110;        // time constant (ms) for position easing (Point A -> Point B glide) — frame-rate independent
  const ANGLE_LERP_MS = 70;         // time constant (ms) for the angle smoothing — frame-rate independent
  const ANGLE_EPS = 0.004;          // px/ms below which the smoothed vector is too small to trust for angle
  const DIST_RELEASE_MS = 200;      // time constant (ms) for the travelled-distance tally to bleed off once the cursor stops
  const SPEED_ATTACK_MS = 45;       // time constant (ms), speed factor rising
  const SPEED_RELEASE_MS = 130;     // time constant (ms), speed factor falling — spring-like return
  const IDLE_MS = 60;               // no pointermove for this long -> tallies reset
  const NATIVE_CURSOR_SELECTOR = "[data-native-cursor]"; // elements that want their own cursor instead of this shape

  /* ---- Proximity tint: cursor shifts from white toward the theme accent
     color as it nears "tint targets" (e.g. the status graph), reaching full
     accent color right around where it crosses into a native-cursor zone. ---- */
  const TINT_TARGET_SELECTOR = "[data-cursor-tint], .status-chart-canvas-wrap";
  const TINT_MAX_DIST = 220;        // px from the target's edge where tinting starts
  const TINT_EASE = 1.3;            // >1 = tint stays low far away, ramps up as it gets close
  const REST_COLOR_RGB = { r: 255, g: 255, b: 255 };
  const FALLBACK_ACCENT_HEX = "#ef4b3a";

  /* ---- Shape geometry (tip sits at local 0,0, arrow points toward +x = 0deg = right) ---- */
  const VB_W = 110, VB_H = 36;
  const TIP_X = 80, TIP_Y = 18; // tip's pixel offset inside the box (= -viewBox minX/minY)

  const svgNS = "http://www.w3.org/2000/svg";
  const el = document.createElementNS(svgNS, "svg");
  el.setAttribute("viewBox", `-${TIP_X} -${TIP_Y} ${VB_W} ${VB_H}`);
  el.setAttribute("width", VB_W);
  el.setAttribute("height", VB_H);
  el.setAttribute("aria-hidden", "true");
  el.classList.add("cc-cursor");
  el.style.transformOrigin = `${TIP_X}px ${TIP_Y}px`;

  /* Plain solid triangle, tip at local 0,0, pointing toward +x (rotate 0 = right) */
  const poly = document.createElementNS(svgNS, "polygon");
  poly.setAttribute(
    "points",
    `0,0 ${-REST_LEN},${-HALF_WIDTH} ${-REST_LEN},${HALF_WIDTH}`
  );
  poly.setAttribute("fill", "#ffffff");
  el.appendChild(poly);
  document.body.appendChild(el);

  document.documentElement.classList.add("cc-active");

  /* ---- Tint color setup ---- */
  function hexToRgb(hex) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || "");
    return m
      ? { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) }
      : { r: 239, g: 75, b: 58 };
  }
  const accentVar = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
  const ACCENT_RGB = hexToRgb(accentVar || FALLBACK_ACCENT_HEX);

  function lerpChannel(a, b, t) { return Math.round(a + (b - a) * t); }
  function tintColor(t) {
    return `rgb(${lerpChannel(REST_COLOR_RGB.r, ACCENT_RGB.r, t)}, ${lerpChannel(REST_COLOR_RGB.g, ACCENT_RGB.g, t)}, ${lerpChannel(REST_COLOR_RGB.b, ACCENT_RGB.b, t)})`;
  }

  /* Closest distance from a point to a rect's edge, 0 if the point is inside. */
  function distToRect(px, py, r) {
    const dx = Math.max(r.left - px, 0, px - r.right);
    const dy = Math.max(r.top - py, 0, py - r.bottom);
    return Math.hypot(dx, dy);
  }

  let tintTargets = [];
  function refreshTintTargets() {
    tintTargets = Array.from(document.querySelectorAll(TINT_TARGET_SELECTOR));
  }
  refreshTintTargets();
  window.addEventListener("load", refreshTintTargets);

  /* ---- State ---- */
  let mx = 0, my = 0;       // raw pointer target
  let rx = 0, ry = 0;       // rendered position — eases toward mx,my so the shape glides
                             // from Point A to Point B instead of snapping every event
  let lastMoveT = 0;
  let travelDist = 0;       // px covered so far in the current continuous move — distance factor
  let curSpeed = 0;         // smoothed speed of that same motion — speed factor
  let targetAngle = 0;      // rad
  let curAngle = 0;
  let started = false;
  let prevFrameT = performance.now();

  function lerpAngle(a, b, t) {
    let diff = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    return a + diff * t;
  }

  /* Frame-rate independent smoothing factor: same effective response
     whether frames land every 8ms or every 40ms (matters under bursty,
     chaotic input where rAF timing gets uneven). */
  function timeFactor(dtMs, tauMs) {
    return 1 - Math.exp(-dtMs / tauMs);
  }

  function onMove(e) {
    const now = performance.now();
    const freshGesture = !started || now - lastMoveT > IDLE_MS;

    // Sum the actual path length travelled since this gesture began. A quick
    // flick between two nearby points barely adds to this; a long drag keeps
    // building it up the further it goes.
    travelDist = freshGesture ? 0 : travelDist + Math.hypot(e.clientX - mx, e.clientY - my);

    mx = e.clientX; my = e.clientY;
    lastMoveT = now;

    if (!started) {
      started = true;
      rx = mx; ry = my; // snap on the first move only, so it doesn't glide in from the corner
      el.classList.add("cc-visible");
    }

    const overNative = !!(e.target && e.target.closest && e.target.closest(NATIVE_CURSOR_SELECTOR));
    el.classList.toggle("cc-native-hide", overNative);
    el.classList.add("cc-visible"); // re-show after a leave the enter event missed
  }

  function onLeave() { el.classList.remove("cc-visible"); }
  function onEnter() { if (started) el.classList.add("cc-visible"); }

  window.addEventListener("pointermove", onMove, { passive: true });
  document.addEventListener("mouseleave", onLeave);
  document.addEventListener("mouseenter", onEnter);
  /* Brave/Chromium often skip document mouseleave when the pointer exits through
     the toolbar, leaving a ghost cursor stuck inside the page. mouseout with no
     relatedTarget (and window blur) catch it. */
  document.addEventListener("mouseout", (e) => { if (!e.relatedTarget) onLeave(); });
  window.addEventListener("blur", onLeave);

  function frame() {
    const now = performance.now();
    const dtFrame = Math.min(now - prevFrameT, 64); // clamp so a stalled tab doesn't cause a huge catch-up jump
    prevFrameT = now;
    const idle = now - lastMoveT > IDLE_MS;

    /* Ease the rendered position toward the raw pointer target instead of
       snapping to it on every event. This is what turns a fast flick into a
       smooth glide from Point A to Point B rather than a series of jumps. */
    const posK = timeFactor(dtFrame, POS_SMOOTH_MS);
    const prevRx = rx, prevRy = ry;
    rx += (mx - rx) * posK;
    ry += (my - ry) * posK;

    /* The head's direction is derived from this same eased motion (not from
       raw pointer velocity), so the tip is always aimed exactly at the point
       the shape is actually travelling toward — it can no longer lag behind
       and point some other way during a fast move. */
    const ddx = rx - prevRx;
    const ddy = ry - prevRy;
    const moveSpeed = dtFrame > 0 ? Math.hypot(ddx, ddy) / dtFrame : 0;
    if (!idle && moveSpeed > ANGLE_EPS) targetAngle = Math.atan2(ddy, ddx);
    curAngle = lerpAngle(curAngle, targetAngle, timeFactor(dtFrame, ANGLE_LERP_MS));

    // Once the cursor stops, ease the tally back down to zero (a spring-like
    // snap back to rest) rather than holding the last distance forever.
    if (idle) {
      travelDist -= travelDist * timeFactor(dtFrame, DIST_RELEASE_MS);
      if (travelDist < 0.5) travelDist = 0;
    }
    // Curved (not linear) so a very small movement contributes almost
    // nothing — it takes real, meaningful travel before this factor rises.
    const distT = Math.pow(Math.min(travelDist, MAX_DIST) / MAX_DIST, DIST_EASE);

    // Speed factor, smoothed separately (fast attack, slower release) from
    // this same eased motion. Distance alone let a slow-but-long drag rack up
    // enough travel to fully stretch even though it never looked fast — this
    // factor requires it to also be moving briskly right now.
    const rawSpeedTarget = idle ? 0 : moveSpeed;
    const speedTau = rawSpeedTarget > curSpeed ? SPEED_ATTACK_MS : SPEED_RELEASE_MS;
    curSpeed += (rawSpeedTarget - curSpeed) * timeFactor(dtFrame, speedTau);
    if (curSpeed < 0.0008) curSpeed = 0;
    const speedT = Math.min(curSpeed, MAX_SPEED) / MAX_SPEED;

    // Needs both: real ground covered AND real speed right now.
    const t = distT * speedT;
    const stretch = reduceMotion ? 1 : 1 + (t * MAX_EXTRA_LEN) / REST_LEN;
    const compress = reduceMotion ? 1 : 1 - t * (1 - MIN_WIDTH_FACTOR);
    const deg = (curAngle * 180) / Math.PI;

    // Distance from the (eased) cursor position to the nearest tint target's
    // edge -> how "orange" the shape gets. 0 once it's touching/inside.
    let tintDist = Infinity;
    for (let i = 0; i < tintTargets.length; i++) {
      const d = distToRect(rx, ry, tintTargets[i].getBoundingClientRect());
      if (d < tintDist) tintDist = d;
    }
    const tintLinear = tintTargets.length ? 1 - Math.min(tintDist, TINT_MAX_DIST) / TINT_MAX_DIST : 0;
    const tintT = Math.pow(Math.max(tintLinear, 0), TINT_EASE);
    poly.setAttribute("fill", tintColor(tintT));

    el.style.transform =
      `translate3d(${rx - TIP_X}px, ${ry - TIP_Y}px, 0) rotate(${deg}deg) scale(${stretch}, ${compress})`;

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
