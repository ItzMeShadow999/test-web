/*
  Pulls live public repo + follower counts from the GitHub REST API
  (no backend needed: api.github.com/users/:username sends
  Access-Control-Allow-Origin: * so a plain client-side fetch works),
  and caches the response in localStorage so repeat visits don't spend
  an API call every load and stay well under GitHub's 60/hour
  unauthenticated rate limit.

  Three-tier fallback, best to worst:
    1. Fresh cache (< CACHE_TTL_MS old)      -> used instantly, no network call.
    2. Live fetch (cache missing or stale)   -> used, and re-cached.
    3. Stale cache, if the live fetch fails  -> still real data, just old.
    4. Static numbers already in the HTML    -> if there's no cache at all
       and the fetch also fails (offline, rate-limited, etc).
*/
(function () {
  var GITHUB_USER = "ItzMeShadow999";
  var CACHE_KEY = "github-stats:" + GITHUB_USER;
  var CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

  function readCache() {
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.fetchedAt !== "number" || !parsed.data) return null;
      return parsed;
    } catch (err) {
      return null; // storage unavailable/corrupt — treat as no cache
    }
  }

  function writeCache(data) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ fetchedAt: Date.now(), data: data }));
    } catch (err) {
      // Storage full or unavailable (e.g. private browsing) — skip caching,
      // the live-fetched numbers still get applied this visit.
    }
  }

  function setStat(labelPattern, value) {
    document.querySelectorAll(".fact-num[data-count]").forEach(function (el) {
      var label = el.nextElementSibling;
      if (label && label.classList.contains("fact-label") && labelPattern.test(label.textContent)) {
        el.setAttribute("data-count", value);
        el.textContent = value;
        el.dispatchEvent(new CustomEvent("stats:updated"));
      }
    });
  }

  function applyStats(data) {
    if (!data) return;

    if (typeof data.public_repos === "number") {
      setStat(/repositor/i, data.public_repos);

      document.querySelectorAll(".hero-eyebrow span").forEach(function (span) {
        if (/repositories on GitHub/i.test(span.textContent)) {
          span.textContent = data.public_repos + " repositor" +
            (data.public_repos === 1 ? "y" : "ies") + " on GitHub";
        }
      });

      // Inline count in the GitHub-section prose sentence
      // ("<span class="fact-num-inline">10</span> public repositories...").
      // Plain fact-num/fact-label pairs are covered by setStat() above, but
      // this one sits alone in a sentence, so it needs its own update.
      document.querySelectorAll(".fact-num-inline[data-count]").forEach(function (el) {
        el.setAttribute("data-count", data.public_repos);
        el.textContent = data.public_repos;
        el.dispatchEvent(new CustomEvent("stats:updated"));
      });
    }

    if (typeof data.followers === "number") {
      setStat(/follower/i, data.followers);
    }
  }

  function whenReady(fn) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", fn);
    } else {
      fn();
    }
  }

  var cached = readCache();
  var cacheIsFresh = !!cached && (Date.now() - cached.fetchedAt) < CACHE_TTL_MS;

  if (cached) {
    // Apply immediately, fresh or stale — real cached data beats a network
    // round trip, and stale-but-real still beats the static HTML numbers.
    whenReady(function () { applyStats(cached.data); });
  }

  if (cacheIsFresh) return; // nothing stale to refresh, skip the network call

  fetch("https://api.github.com/users/" + GITHUB_USER)
    .then(function (res) {
      if (!res.ok) throw new Error("GitHub API error " + res.status);
      return res.json();
    })
    .then(function (data) {
      writeCache(data);
      whenReady(function () { applyStats(data); });
    })
    .catch(function (err) {
      // Live fetch failed. If a stale cache was already applied above,
      // that's what stays on screen. If there was no cache at all, the
      // static fallback numbers already baked into the HTML are what's left.
      console.warn("github-stats.js: live fetch failed, falling back —", err);
    });
})();
