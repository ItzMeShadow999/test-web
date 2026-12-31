/* Side quests slat rail (index.html #side-quests, styles in css/style.css).
   Desktop: one slat is open, the others fold down to a numbered spine.
   Hover (mouse, with a short delay), focus or click a spine to open it,
   arrow keys / Home / End move between spines.
   Mobile: every slat stays open and the spines are inert. */
(() => {
  const rail = document.querySelector(".qr");
  if (!rail) return;

  const slats = [...rail.querySelectorAll(".qr-slat")];
  const tabs = slats.map((s) => s.querySelector(".qr-tab"));
  const wide = window.matchMedia("(min-width: 861px)");
  let current = 0;
  let intent = null;

  function render() {
    slats.forEach((slat, i) => {
      const open = !wide.matches || i === current;
      slat.classList.toggle("is-active", open);
      tabs[i].setAttribute("aria-expanded", String(open));
      tabs[i].tabIndex = wide.matches ? 0 : -1;
    });
  }

  function open(i) {
    if (i === current) return;
    current = i;
    render();
  }

  slats.forEach((slat, i) => {
    const tab = tabs[i];

    tab.addEventListener("click", () => { if (wide.matches) open(i); });
    tab.addEventListener("focus", () => { if (wide.matches) open(i); });

    slat.addEventListener("pointerenter", (e) => {
      if (e.pointerType !== "mouse" || !wide.matches) return;
      clearTimeout(intent);
      intent = setTimeout(() => open(i), 110);
    });
    slat.addEventListener("pointerleave", () => clearTimeout(intent));

    tab.addEventListener("keydown", (e) => {
      if (!wide.matches) return;
      let to = null;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") to = (i + 1) % slats.length;
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") to = (i - 1 + slats.length) % slats.length;
      else if (e.key === "Home") to = 0;
      else if (e.key === "End") to = slats.length - 1;
      if (to === null) return;
      e.preventDefault();
      tabs[to].focus();
    });
  });

  wide.addEventListener("change", render);
  render();
})();
