/* All hover/focus flourishes for the primary nav, combined:
   Side Quests, Archive, API, GitHub (per-item flourishes) and Experiments
   (scramble-reveal). "Work" is intentionally left with just the shared
   underline (see style.css). Self-contained, no dependencies. */
(() => {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduceMotion) return;

  const links = document.querySelectorAll(".primary-nav a");

  function labelNode(a) {
    for (const n of a.childNodes) {
      if (n.nodeType === Node.TEXT_NODE && n.textContent.trim().length > 0) return n;
    }
    return null;
  }

  /* Side Quests: split into per-letter spans that hop up in a left-to-right
     wave on hover, plus a small "+1" toast. The letters are decorative
     (aria-hidden) with the real label moved to aria-label so screen readers
     still hear "Side Quests", not each letter individually. */
  function setupQuest(a, node) {
    const text = node.nodeValue;
    a.classList.add("nav-quest");
    a.setAttribute("aria-label", text.trim());

    const wrap = document.createElement("span");
    wrap.className = "nq-letters";
    wrap.setAttribute("aria-hidden", "true");
    [...text].forEach((ch, i) => {
      if (/\s/.test(ch)) {
        // A bare whitespace-only text node is stripped as an anonymous flex
        // item inside display:inline-flex, collapsing the gap between the
        // words. Wrapping it in an element keeps it a real flex item.
        const space = document.createElement("span");
        space.className = "nq-space";
        space.textContent = ch;
        wrap.appendChild(space);
        return;
      }
      const span = document.createElement("span");
      span.className = "nq-letter";
      span.textContent = ch;
      span.style.transitionDelay = `${i * 22}ms`;
      wrap.appendChild(span);
    });
    node.replaceWith(wrap);

    const toast = document.createElement("span");
    toast.className = "nq-toast";
    toast.textContent = "+1";
    toast.setAttribute("aria-hidden", "true");
    a.appendChild(toast);
  }

  /* Archive: normal at rest. A one-shot flicker plays on hover/focus-in
     (settling into an old-film tint) and another one-shot flicker plays
     on hover/focus-out (settling back to normal). The keyframes and the
     settled "hovered" tint live in style.css; this just toggles which
     one-shot animation runs and cleans up after it finishes. */
  function setupArchive(a) {
    a.classList.add("nav-archive");

    function play(onClass, offClass) {
      a.classList.remove(offClass);
      void a.offsetWidth; // restart the animation if retriggered mid-flicker
      a.classList.add(onClass);
    }
    const flickerIn = () => play("nav-archive-in", "nav-archive-out");
    const flickerOut = () => play("nav-archive-out", "nav-archive-in");

    a.addEventListener("mouseenter", flickerIn);
    a.addEventListener("focus", flickerIn);
    a.addEventListener("mouseleave", flickerOut);
    a.addEventListener("blur", flickerOut);
    a.addEventListener("animationend", (e) => {
      if (e.animationName === "nav-archive-flicker-in" || e.animationName === "nav-archive-flicker-out") {
        a.classList.remove("nav-archive-in", "nav-archive-out");
      }
    });
  }

  /* API: wraps the label with { } brace spans and a blinking "_" cursor,
     all decorative (aria-hidden) — the visible label text itself is left
     untouched so the accessible name stays plain "API". */
  function setupApi(a, node) {
    a.classList.add("nav-api");

    const label = document.createElement("span");
    label.className = "napi-label";
    label.textContent = node.nodeValue;

    const braceL = document.createElement("span");
    braceL.className = "napi-brace napi-brace-l";
    braceL.textContent = "{";
    braceL.setAttribute("aria-hidden", "true");

    const braceR = document.createElement("span");
    braceR.className = "napi-brace napi-brace-r";
    braceR.textContent = "}";
    braceR.setAttribute("aria-hidden", "true");

    const cursor = document.createElement("span");
    cursor.className = "napi-cursor";
    cursor.textContent = "_";
    cursor.setAttribute("aria-hidden", "true");

    node.replaceWith(braceL, label, braceR, cursor);
  }

  /* GitHub: a small generic external-link icon fades/slides in beside the
     label. Deliberately not GitHub's own mark — just a plain glyph. */
  function setupGithub(a) {
    a.classList.add("nav-github");
    const icon = document.createElement("span");
    icon.className = "ngh-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML =
      '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6">' +
      '<path d="M6 3H3v10h10v-3" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M9 3h4v4M13 3 7 9" stroke-linecap="round" stroke-linejoin="round"/>' +
      "</svg>";
    a.appendChild(icon);
  }

  /* Experiments: scramble-reveal. Characters resolve left-to-right on
     hover-in and right-to-left (and faster) on hover-out. */
  const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*_-/\\<>[]{}|";
  const IN_PER_CHAR_MS = 26;    // hover-in: stagger between characters locking in, left to right
  const IN_REVEAL_MS = 90;      // hover-in: how long a character scrambles before it locks
  const OUT_PER_CHAR_MS = 16;   // hover-out: stagger, right to left — quicker than the entrance
  const OUT_REVEAL_MS = 55;     // hover-out: how long a character scrambles before it locks
  const scrambleOriginals = new WeakMap(); // Text node -> original string

  function randChar() {
    return CHARS[(Math.random() * CHARS.length) | 0];
  }

  function scramble(node, direction = "in") {
    let original = scrambleOriginals.get(node);
    if (original === undefined) {
      original = node.nodeValue;
      scrambleOriginals.set(node, original);
    }

    const id = (node._scrambleId = (node._scrambleId || 0) + 1);
    const start = performance.now();
    const len = original.length;
    const perChar = direction === "out" ? OUT_PER_CHAR_MS : IN_PER_CHAR_MS;
    const reveal = direction === "out" ? OUT_REVEAL_MS : IN_REVEAL_MS;

    function frame(now) {
      if (node._scrambleId !== id) return; // a newer hover/leave superseded this run
      const elapsed = now - start;
      let out = "";
      let done = true;

      for (let i = 0; i < len; i++) {
        const ch = original[i];
        if (/\s/.test(ch)) { out += ch; continue; }
        const pos = direction === "out" ? (len - 1 - i) : i; // "out" locks right -> left
        const lockAt = pos * perChar + reveal;
        if (elapsed < lockAt) { out += randChar(); done = false; }
        else out += ch;
      }

      node.nodeValue = out;
      if (!done) requestAnimationFrame(frame);
      else node.nodeValue = original;
    }
    requestAnimationFrame(frame);
  }

  function setupExperiments(a, node) {
    a.addEventListener("mouseenter", () => scramble(node, "in"));
    a.addEventListener("focus", () => scramble(node, "in"));
    a.addEventListener("mouseleave", () => scramble(node, "out"));
    a.addEventListener("blur", () => scramble(node, "out"));
  }

  links.forEach((a) => {
    const node = labelNode(a);
    if (!node) return;
    const text = node.textContent.trim();
    if (text === "Side Quests") setupQuest(a, node);
    else if (text === "Archive") setupArchive(a);
    else if (text === "API") setupApi(a, node);
    else if (text === "GitHub") setupGithub(a);
    else if (text === "Experiments") setupExperiments(a, node);
    // "Work" is intentionally left alone here.
  });
})();
