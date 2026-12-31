/* GLOBAL FOOTER (for AIs and humans editing this site)
   The footer is defined ONCE, here. Every page (index.html, archive.html, api.html, and any page added
   later) just contains <script src="footer.js"></script> where the footer should appear, before script.js.
   - To change the footer (wordmark, social links, sitemap tabs), edit the template below. Nothing else.
   - Keep the Sitemap tabs in the same order as the nav in each page's header.
   - The only per-page difference is handled automatically: on index.html in-page links are "#work" and the
     logo goes to "#top"; on every other page they are "index.html#work" and "index.html".
   - Each social link sets its own hover color with style="--brand:#hex" (falls back to the site accent).
   - It also loads dot-text.js, which draws the dot-matrix wordmark, so pages do not need to include it. */
(function () {
  var me = document.currentScript;
  if (!me) return;

  var path = location.pathname.split("/").pop();
  var onHome = path === "" || path === "index.html" || path === "index";
  var home = onHome ? "" : "index.html";
  var logoHref = onHome ? "#top" : "index.html";

  var html = `
<style>
  .footer-music-dropdown { position: relative; }
  .footer-music-toggle {
    display: inline-flex; align-items: center; gap: .4em;
    cursor: pointer; transition: color .2s ease;
  }
  .footer-music-toggle:hover,
  .footer-music-toggle[aria-expanded="true"] { color: var(--accent, #ef323d); }
  .footer-music-caret { flex: none; transition: transform .2s ease; }
  .footer-music-toggle[aria-expanded="true"] .footer-music-caret { transform: rotate(180deg); }
  .footer-music-menu {
    list-style: none; margin: 0; padding: .25em 0;
    position: absolute; left: 0; top: calc(100% + .6em);
    min-width: 180px;
    background: linear-gradient(160deg, rgba(255,255,255,.09), rgba(255,255,255,.02) 45%, rgba(255,255,255,.05));
    backdrop-filter: blur(16px) saturate(160%);
    -webkit-backdrop-filter: blur(16px) saturate(160%);
    border: 1px solid rgba(255,255,255,.14);
    border-radius: 8px;
    box-shadow: 0 10px 30px rgba(0,0,0,.4), inset 0 1px 0 rgba(255,255,255,.08);
    opacity: 0; visibility: hidden; transform: translateY(-6px);
    transform-origin: top left;
    transition: opacity .18s ease, transform .18s ease, visibility .18s;
    z-index: 50;
  }
  .footer-music-dropdown.is-open .footer-music-menu {
    opacity: 1; visibility: visible; transform: translateY(0);
  }
  .footer-music-item {
    display: flex; flex-direction: column; gap: .15em;
    padding: .6em .9em;
    color: inherit; text-decoration: none; opacity: .75;
    border-bottom: 1px solid rgba(255,255,255,.08);
    transition: opacity .15s ease, color .15s ease;
  }
  .footer-music-menu li:last-child .footer-music-item { border-bottom: none; }
  .footer-music-item:hover { opacity: 1; color: var(--accent, #ef323d); }
  .footer-music-artist {
    font-size: .68em; opacity: .6; text-align: left;
  }
</style>
<footer class="site-footer">
  <div class="section-inner footer-main">
    <div class="footer-brand reveal-up">
      <a href="${logoHref}" class="logo">
        <img class="logo-mark" src="favicon.svg" alt="" width="20" height="20" aria-hidden="true">
        <span class="logo-text">Shadow</span>
      </a>
      <div class="dot-text" id="dot-text" role="img" aria-label="Shadow"></div>
      <div class="footer-socials">
        <a href="https://discord.com/users/1065604516399026176" target="_blank" rel="noopener" aria-label="Discord" style="--brand:#5865f2">
          <svg class="footer-social-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.3 5.4A18 18 0 0 0 15.7 4l-.3.6a13 13 0 0 1 3.9 1.5 15 15 0 0 0-13 0A13 13 0 0 1 10.2 4.6L9.9 4a18 18 0 0 0-4.6 1.4C2.6 9.1 1.9 12.7 2.2 16.3a18 18 0 0 0 5.4 2.7l.9-1.4a12 12 0 0 1-1.9-.9l.5-.4a13 13 0 0 0 11.3 0l.5.4a12 12 0 0 1-1.9.9l.9 1.4a18 18 0 0 0 5.4-2.7c.4-4.1-.6-7.7-2.4-10.9ZM9.3 14.3c-.9 0-1.7-.9-1.7-2s.7-2 1.7-2 1.7.9 1.7 2-.8 2-1.7 2Zm5.4 0c-.9 0-1.7-.9-1.7-2s.8-2 1.7-2 1.7.9 1.7 2-.8 2-1.7 2Z"/></svg>
        </a>
        <a href="https://x.com/ItzMeShadow999" target="_blank" rel="noopener" aria-label="X (Twitter)" style="--brand:#ffffff">
          <svg class="footer-social-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.244 2H21.5l-7.5 8.57L23 22h-6.756l-5.29-6.36L4.9 22H1.64l8.02-9.17L1 2h6.914l4.78 5.82Zm-1.183 18h1.8L7.02 3.9H5.1Z"/></svg>
        </a>
        <a href="https://www.xbox.com/en-IN/play/user/ItzMeShadow999" target="_blank" rel="noopener" aria-label="Minecraft (Xbox)" style="--brand:#ef323d">
          <svg class="footer-social-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.912 0A6.913 6.913 0 000 6.912V24h17.088A6.912 6.912 0 0024 17.088V0h-4.992zm10.111 2.594c.566 0 1.024 2.505 1.024 3.07a1.024 1.024 0 11-2.047 0c0-.565.459-3.07 1.023-3.07zM14.41 5.498c.69.19 2.082 3.77 3.637 2.215 1.448-1.448 2.049 7.164 2.049 7.164l-2.05-1.022s.002-2.048-3.07-4.095c-3.809-2.54-8.189-.867-8.189 3.07 0 8.033 13.309 5.12 13.309 5.12s-.002 2.046-2.05 2.046H5.765c-2.047 0-2.05-2.047-2.05-2.047V7.713c0-2.048 2.05-2.049 2.05-2.049h4.093c2.048 0 4.096 2.049 4.096 2.049 0-1.49.117-2.098.328-2.205a.175.175 0 01.13-.01z"/></svg>
        </a>
        <a href="https://open.spotify.com/user/31femiq6n7z345hxlguqdzgouliq?si=5ff96b5099604e1c" target="_blank" rel="noopener" aria-label="Spotify" style="--brand:#1db954">
          <svg class="footer-social-icon" viewBox="-16 -16 337 337" fill="currentColor" aria-hidden="true"><path d="M152.441,0C68.385,0,0,68.39,0,152.453C0,236.568,68.385,305,152.441,305 C236.562,305,305,236.568,305,152.453C305,68.39,236.562,0,152.441,0z M75.08,208.47c17.674-5.38,35.795-8.108,53.857-8.108 c30.676,0,60.96,7.774,87.592,22.49c1.584,0.863,3.024,3.717,3.67,7.27c0.646,3.552,0.389,7.205-0.648,9.105 c-1.309,2.438-3.965,4.014-6.768,4.014c-1.389,0-2.61-0.312-3.831-0.972c-24.448-13.438-52.116-20.542-80.015-20.542 c-16.855,0-33.402,2.495-49.167,7.409c-0.768,0.233-1.558,0.352-2.348,0.352c-3.452,0.001-6.448-2.198-7.453-5.461 C68.612,219.566,71.419,209.667,75.08,208.47z M68.43,152.303c19.699-5.355,40.057-8.071,60.508-8.071 c36.765,0,73.273,8.896,105.601,25.739c2.266,1.15,3.936,3.1,4.701,5.49c0.776,2.421,0.542,5.024-0.669,7.347 c-2.885,5.646-6.257,9.44-8.393,9.44c-1.514,0-2.975-0.363-4.43-1.09c-30.019-15.632-62.59-23.558-96.811-23.558 c-19.035,0-37.71,2.503-55.489,7.435c-0.827,0.224-1.676,0.337-2.521,0.337c-4.277,0.001-8.046-2.888-9.162-7.013 C60.336,162.994,63.601,153.616,68.43,152.303z M66.727,115.606c-0.903,0.223-1.826,0.335-2.744,0.335 c-5.169,0.001-9.648-3.492-10.892-8.487c-1.559-6.323,2.397-13.668,8.126-15.111c22.281-5.473,45.065-8.248,67.72-8.248 c43.856,0,85.857,9.86,124.851,29.312c2.708,1.336,4.727,3.642,5.687,6.493c0.96,2.854,0.748,5.926-0.592,8.64 c-1.826,3.655-5.772,7.59-10.121,7.59c-1.677,0-3.399-0.393-4.924-1.109c-35.819-17.921-74.477-27.008-114.9-27.008 C108.164,108.014,87.234,110.568,66.727,115.606z"/></svg>
        </a>
        <a href="https://www.last.fm/user/ItzMeShadow999" target="_blank" rel="noopener" aria-label="Last.fm" style="--brand:#d51007">
          <svg class="footer-social-icon" viewBox="-110 -110 2268 2268" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M 967.2 0 L 1081.6 0 C 1088.9 3.2 1116.2 4.2 1125.4 5 C 1185.2 10.4 1243.5 21.6 1301.4 37.9 C 1589.4 119.2 1827.5 322.1 1953.5 593.6 C 2004.4 703.8 2035.8 820 2044.4 940.6 C 2044.9 947.5 2045.5 961.9 2048 967.6 L 2048 1079.6 C 2045 1087.5 2044 1111.5 2043.3 1120.7 C 2038.8 1181.1 2027.3 1239.2 2011.4 1297.7 C 1950 1518 1816.9 1711.5 1633.2 1847.7 C 1582.6 1884.6 1528.9 1917.2 1472.8 1944.9 C 1362.2 2000.3 1234.5 2034.5 1111.5 2044.3 C 1104.5 2044.9 1091.8 2045.6 1085.6 2048 L 963.2 2048 C 952.6 2044.1 897.7 2041.2 882.9 2039 C 870.5 2037.2 856.4 2034.6 843.9 2032.4 C 733.7 2012.8 627.5 1975.2 529.6 1921.1 C 285.6 1786.5 106.9 1558.5 34.4 1289.5 C 19.4 1233 8.6 1176 4.3 1117.9 C 3.6 1108.5 2.8 1089.8 0 1081.5 L 0 966.4 C 2.5 959.5 3.4 941.4 4 933.3 C 14.9 799.1 52.7 672.9 114.6 552.9 C 228 333.6 416.9 162.7 646.5 71.9 C 676.5 59.7 707.1 49.1 738.2 40.1 C 801 22.5 864.5 9.7 929.5 4.4 C 937.1 3.8 961.3 2.9 967.2 0 z M 1428.7 615.4 C 1471.5 612.4 1526.1 623.8 1565 640.8 C 1623.5 666.4 1671.4 711.2 1700.8 767.9 C 1709.8 785.1 1715.8 801.2 1722.7 819.2 C 1715.3 821.1 1707.3 823.4 1700 825.8 C 1656.6 839.8 1611.3 851.1 1568.4 866.1 C 1558.5 841.5 1547.7 823.2 1527 806 C 1498 782.3 1460.9 770.9 1423.7 774.2 C 1391.3 777.2 1352.2 795.6 1331.5 821.2 C 1321.3 833.8 1314 849.8 1316 866.4 C 1317.8 880.9 1326.8 891.9 1338.2 900.3 C 1362.4 918.4 1394 927.2 1422.4 936.7 C 1465.8 951.2 1510.3 962.9 1553.4 978.5 C 1590.7 991.9 1630.1 1009.3 1661.3 1034 C 1703 1067 1728.4 1111.6 1734.5 1164.5 C 1741.2 1222.5 1728.2 1280.3 1691.5 1326.4 C 1649.3 1379.5 1570.6 1415.5 1504 1422.9 C 1480 1425.6 1456 1425.2 1431.9 1425.2 C 1376.3 1425.2 1321.9 1423.2 1267.2 1412.4 C 1205.3 1400.2 1140.7 1375.9 1093.5 1332.7 C 1006.2 1252.8 954 1054.5 898.1 944.5 C 874.6 898.3 847 849.5 805.9 816.7 C 758.4 778.9 702.9 768.6 643.6 775.6 C 587.4 782.2 536.9 805.7 501.5 850.9 C 463 900.1 449.5 964.2 444.8 1025.2 C 443.6 1041 441.9 1057.8 443.9 1073.6 C 451.7 1134 492.3 1206.8 540.4 1243.7 C 620.7 1305.1 739.7 1297.7 820.2 1240.6 C 833.3 1231.2 845.9 1220.7 856.7 1208.8 C 859.4 1205.8 864.1 1198.9 867.8 1198.4 L 911.4 1283.9 C 919.4 1299.5 928.9 1319.4 937.8 1334.4 C 893.6 1405.5 803.8 1418.8 727.2 1425.4 C 609.4 1435.5 493.1 1409.6 403.6 1329 C 319.3 1252.6 275.9 1151.8 282.7 1038.1 C 289.6 923.6 311.7 819.2 392.1 731.9 C 490.3 625.5 663.4 590.7 799.1 634.6 C 993.9 697.7 1062.8 916 1132.7 1086.1 C 1150.4 1127.8 1177 1190 1207.5 1222.1 C 1272.4 1290.3 1488.1 1321.6 1555.2 1247.2 C 1569.1 1231.8 1576.3 1211.4 1575.1 1190.7 C 1574.1 1174.2 1566.4 1160.9 1552.8 1151.6 C 1527.8 1135 1496.9 1126.1 1468.5 1117.1 C 1339.2 1075.8 1168.4 1040.6 1159.2 873.9 C 1155.9 812.5 1177.4 752.4 1218.9 707 C 1273.4 646.3 1349.3 619.8 1428.7 615.4 z"/></svg>
        </a>
        <a href="https://www.reddit.com/user/ItzMeShadow999" target="_blank" rel="noopener" aria-label="Reddit" style="--brand:#ff4500">
          <svg class="footer-social-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M22 12.3a2.3 2.3 0 0 0-3.9-1.6 11 11 0 0 0-5.6-1.8l1-4.6 3.3.7a1.7 1.7 0 1 0 .2-1l-3.7-.8a.5.5 0 0 0-.6.4l-1.1 5.2a11 11 0 0 0-5.7 1.8 2.3 2.3 0 1 0-2.5 3.8 4.3 4.3 0 0 0 0 .6c0 3.2 3.7 5.8 8.3 5.8s8.3-2.6 8.3-5.8a4.3 4.3 0 0 0 0-.6A2.3 2.3 0 0 0 22 12.3ZM7.5 14a1.3 1.3 0 1 1 2.6 0 1.3 1.3 0 0 1-2.6 0Zm7.2 3.6a4.7 4.7 0 0 1-5.4 0 .5.5 0 0 1 .6-.8 3.7 3.7 0 0 0 4.2 0 .5.5 0 0 1 .6.8Zm-.4-2.3a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6Z"/></svg>
        </a>
      </div>
    </div>
    <div class="footer-links reveal-up">
      <p class="footer-links-title">Sitemap</p>
      <ul>
        <li><a href="${home}#work">Work</a></li>
        <li><a href="${home}#side-quests">Side Quests</a></li>
        <li><a href="${home}#experiments">Experiments</a></li>
        <li><a href="archive.html">Archive</a></li>
        <li><a href="api.html">API</a></li>
        <li><a href="https://github.com/ItzMeShadow999" target="_blank" rel="noopener">GitHub</a></li>
        <li class="footer-music-dropdown">
          <a href="#" class="footer-music-toggle" id="footer-music-toggle" aria-haspopup="true" aria-expanded="false" aria-controls="footer-music-menu">
            <span>Music used</span>
            <svg class="footer-music-caret" viewBox="0 0 12 8" width="10" height="7" aria-hidden="true"><path d="M1 1l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </a>
          <ul class="footer-music-menu" id="footer-music-menu" role="menu" aria-label="Music used">
            <li role="none"><a role="menuitem" href="https://soundcloud.com/perturbator/perturbator-future-club" target="_blank" rel="noopener" class="footer-music-item"><span class="footer-music-title">Future Club</span><span class="footer-music-artist">By Perturbator</span></a></li>
            <li role="none"><a role="menuitem" href="https://soundcloud.com/recordmakers/11-kavinsky-nightcall-1" target="_blank" rel="noopener" class="footer-music-item"><span class="footer-music-title">Nightcall</span><span class="footer-music-artist">By Kavinsky</span></a></li>
            <li role="none"><a role="menuitem" href="https://soundcloud.com/retrynth/moon-dust" target="_blank" rel="noopener" class="footer-music-item"><span class="footer-music-title">Moondust</span><span class="footer-music-artist">By Jaymes Young</span></a></li>
          </ul>
        </li>
      </ul>
    </div>
  </div>
  <div class="section-inner">
    <hr class="footer-sep">
    <div class="footer-inner">
      <p>Shadow. Built by hand, 2026.</p>
      <button class="back-to-top" id="back-to-top">Back to top</button>
    </div>
  </div>
</footer>
`;

  me.insertAdjacentHTML("beforebegin", html);

  var musicWrap = document.querySelector(".footer-music-dropdown");
  var musicToggle = document.getElementById("footer-music-toggle");
  if (musicWrap && musicToggle) {
    var closeMusic = function () {
      musicWrap.classList.remove("is-open");
      musicToggle.setAttribute("aria-expanded", "false");
    };
    musicToggle.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      var open = musicWrap.classList.toggle("is-open");
      musicToggle.setAttribute("aria-expanded", open ? "true" : "false");
    });
    document.addEventListener("click", function (e) {
      if (!musicWrap.contains(e.target)) closeMusic();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") closeMusic();
    });
  }

  var s = document.createElement("script");
  s.src = me.src.replace(/footer\.js(\?.*)?$/, "dot-text.js");
  document.body.appendChild(s);
})();