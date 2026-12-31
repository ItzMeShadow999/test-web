const CB_API = "https://custom-badges.shadow-164.workers.dev";

const POLL_INTERVAL_MS = 50 * 1000;
const TICK_INTERVAL_MS = 1000;
const CHART_LIB_TIMEOUT_MS = 8000;
const CHART_LIB_POLL_MS = 200;
const UPTIME_DAYS = 30; 

const STATUS_LABELS = {
  operational: "Everything looks good",
  degraded: "Experiencing some issues",
  down: "Service is unavailable",
  unknown: "Status unknown",
};

const SUB_LABELS = {
  operational: "Operational",
  degraded: "Degraded",
  down: "Failing",
  idle: "No traffic",
};

(function statusPage() {
  const pillEl = document.getElementById("statusPill");
  const pillTextEl = document.getElementById("statusPillText");
  const updatedEl = document.getElementById("statusUpdated");
  const uptimeEl = document.getElementById("statUptime");
  const latencyEl = document.getElementById("statLatency");
  const latencyPercentilesEl = document.getElementById("statLatencyPercentiles");
  const requestsEl = document.getElementById("statRequests");
  const errorStateEl = document.getElementById("statusErrorState");
  const chartCanvas = document.getElementById("statusChart");
  const chartWrap = chartCanvas ? chartCanvas.parentElement : null;

  (function forceChartCursor() {
    if (!chartCanvas) return;
    chartCanvas.setAttribute("data-native-cursor", "");
    const CURSOR_CSS = "url('./images/cursor.png') 1 1, none";
    const apply = () => chartCanvas.style.setProperty("cursor", CURSOR_CSS, "important");
    apply();
    chartCanvas.addEventListener("mousemove", apply);
    chartCanvas.addEventListener("mouseenter", apply);
  })();
  const legendEl = document.getElementById("statusChartLegend");
  const chartTitleEl = document.getElementById("statusChartTitle");
  const tooltipEl = document.getElementById("statusChartTooltip");
  const uptimeTooltipEl = document.getElementById("statusUptimeTooltip");
  const subCards = Array.from(document.querySelectorAll(".status-sub-card"));
  const incidentsListEl = document.getElementById("statusIncidentsList");
  const quotaListEl = document.getElementById("statusQuotaList");
  const uptimeStripEl = document.getElementById("statusUptimeStrip");
  const uptimeCaptionEl = document.getElementById("statusUptimeCaption");

  if (!pillEl) return;

  (function wireEmbedButton() {
    const embedBtn = document.getElementById("statusEmbedBtn");
    const embedBtnTextEl = document.getElementById("statusEmbedBtnText");
    if (!embedBtn || !embedBtnTextEl) return;

    const DEFAULT_LABEL = embedBtnTextEl.textContent;
    let resetTimer = null;

    embedBtn.addEventListener("click", async () => {
      clearTimeout(resetTimer);
      const embedUrl = `${CB_API}/embed/status?t=${Date.now()}`;
      try {
        await navigator.clipboard.writeText(embedUrl);
        embedBtnTextEl.textContent = "Copied!";
        embedBtn.classList.add("copied");
      } catch {
        embedBtnTextEl.textContent = "Couldn't copy";
        embedBtn.classList.remove("copied");
      }
      resetTimer = setTimeout(() => {
        embedBtnTextEl.textContent = DEFAULT_LABEL;
        embedBtn.classList.remove("copied");
      }, 1800);
    });
  })();

  const CATEGORY_LABELS = {
    overall: "Overall",
    request: "Main API",
    kvRead: "KV Reads",
    kvWrite: "KV Writes",
    kvDelete: "KV Deletes",
    verify: "Discord Verify",
  };

  const QUOTA_CATEGORIES = ["kvWrite", "kvDelete", "kvRead"];

  const CHART_SERIES = [
    { key: "verify", label: "Discord Verify", color: "--danger" },
    { key: "kvDelete", label: "KV Deletes", color: "--amber" },
    { key: "kvWrite", label: "KV Writes", color: "--foil" },
    { key: "kvRead", label: "KV Reads", color: "--green" },
    { key: "request", label: "Main API", color: "--violet" },
  ];

  let lastUpdatedAt = null;
  let chart = null;
  let legendBuilt = false;
  let chartLibReady = false;
  let chartLibUnavailable = false;
  let chartLibWaitStarted = false;

  let ttTargetX = 0, ttTargetY = 0, ttCurX = 0, ttCurY = 0;
  let ttTargetOpacity = 0, ttCurOpacity = 0;
  let ttAnimRunning = false, ttInited = false;

  function animateTooltip() {
    const posEase = 0.35;
    const opEase = 0.28;
    ttCurX += (ttTargetX - ttCurX) * posEase;
    ttCurY += (ttTargetY - ttCurY) * posEase;
    ttCurOpacity += (ttTargetOpacity - ttCurOpacity) * opEase;

    tooltipEl.style.transform =
      `translate3d(${ttCurX.toFixed(2)}px, ${ttCurY.toFixed(2)}px, 0) translate(-50%, calc(-100% - 10px))`;
    tooltipEl.style.opacity = ttCurOpacity.toFixed(3);

    const settled =
      Math.abs(ttTargetX - ttCurX) < 0.1 &&
      Math.abs(ttTargetY - ttCurY) < 0.1 &&
      Math.abs(ttTargetOpacity - ttCurOpacity) < 0.004;

    if (!settled) {
      requestAnimationFrame(animateTooltip);
    } else {
      ttAnimRunning = false;
    }
  }

  function startTooltipAnim() {
    if (!ttAnimRunning) {
      ttAnimRunning = true;
      requestAnimationFrame(animateTooltip);
    }
  }

  function waitForChartLib(onReady) {
    if (typeof Chart !== "undefined") {
      chartLibReady = true;
      onReady();
      return;
    }
    if (chartLibWaitStarted) return;
    chartLibWaitStarted = true;

    const startedAt = Date.now();
    const timer = setInterval(() => {
      if (typeof Chart !== "undefined") {
        clearInterval(timer);
        chartLibReady = true;
        onReady();
        return;
      }
      if (window.__chartLoadFailed || Date.now() - startedAt > CHART_LIB_TIMEOUT_MS) {
        clearInterval(timer);
        chartLibUnavailable = true;
        showChartUnavailable();
      }
    }, CHART_LIB_POLL_MS);
  }

  function showChartUnavailable() {
    if (!chartWrap) return;
    if (errorStateEl) errorStateEl.style.display = "none";
    if (chartCanvas) chartCanvas.style.visibility = "hidden";
    let msgEl = chartWrap.querySelector(".status-chart-lib-error");
    if (!msgEl) {
      msgEl = document.createElement("div");
      msgEl.className = "status-error-state status-chart-lib-error";
      msgEl.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4M12 17h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/></svg>' +
        "<span>Couldn't load chart.umd.min.js. Make sure it's deployed alongside status.html, then reload.</span>";
      chartWrap.appendChild(msgEl);
    }
  }

  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function setPill(kind, text) {
    pillEl.className = "status-pill " + kind;
    pillTextEl.textContent = text;
  }

  function setUnreachable(isUnreachable) {
    if (errorStateEl) errorStateEl.style.display = isUnreachable ? "flex" : "none";
    if (chartCanvas) chartCanvas.style.visibility = isUnreachable ? "hidden" : "visible";
    if (isUnreachable && tooltipEl) { ttTargetOpacity = 0; startTooltipAnim(); }
  }

  function formatAgo(ms) {
    if (ms == null) return "Waiting for first check…";
    const secs = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (secs < 5) return "last updated just now";
    if (secs < 60) return `last updated ${secs}s ago`;
    const mins = Math.round(secs / 60);
    return `last updated ${mins}m ago`;
  }

  function tickUpdatedLabel() {
    updatedEl.textContent = formatAgo(lastUpdatedAt);
  }

  function bucketMinuteLabel(bucketStart) {
    const d = new Date(bucketStart);
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function formatChartRangeTitle(buckets) {
    if (!buckets || !buckets.length) return "Activity per minute — last hour";
    const first = bucketMinuteLabel(buckets[0].bucketStart);
    const last = bucketMinuteLabel(buckets[buckets.length - 1].bucketStart);
    return `Activity per minute — ${first} - ${last}`;
  }

  function hexToRgba(hex, alpha) {
    const clean = hex.replace("#", "");
    const full = clean.length === 3 ? clean.split("").map(c => c + c).join("") : clean;
    const num = parseInt(full, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function buildLegend() {
    if (!legendEl || legendBuilt) return;
    legendEl.innerHTML = CHART_SERIES.map(s => {
      const color = cssVar(s.color);
      return `<span class="status-chart-legend-item" style="color:${color}">` +
        `<span class="status-chart-legend-dot" style="background:${color}"></span>${s.label}</span>`;
    }).join("");
    legendBuilt = true;
  }

  function externalTooltip(context) {
    const { chart: c, tooltip } = context;
    if (!tooltipEl) return;

    if (!tooltip || tooltip.opacity === 0) {
      ttTargetOpacity = 0;
      startTooltipAnim();
      return;
    }

    const items = tooltip.dataPoints || [];
    const titleLabel = tooltip.title && tooltip.title[0] ? tooltip.title[0] : "";

    const rows = items
      .slice()
      .reverse()
      .map(item => {
        const series = CHART_SERIES.find(s => s.label === item.dataset.label);
        const color = series ? cssVar(series.color) : cssVar("--text-dim");
        return (
          `<div class="status-chart-tooltip-row">` +
          `<span class="status-chart-tooltip-label"><span class="dot" style="background:${color}"></span>${item.dataset.label}</span>` +
          `<span class="status-chart-tooltip-value">${item.formattedValue}</span>` +
          `</div>`
        );
      })
      .join("");

    tooltipEl.innerHTML = `<div class="status-chart-tooltip-title">${titleLabel}</div>${rows}`;

    ttTargetOpacity = 1;
    ttTargetX = tooltip.caretX;
    ttTargetY = tooltip.caretY;
    if (!ttInited) {
      ttCurX = ttTargetX;
      ttCurY = ttTargetY;
      ttInited = true;
    }
    startTooltipAnim();
  }

  const crosshairPlugin = {
    id: "statusCrosshair",
    afterDatasetsDraw(c) {
      const active = c.getActiveElements();
      if (!active || !active.length) return;
      const { ctx, chartArea } = c;
      const x = active[0].element.x;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x, chartArea.top);
      ctx.lineTo(x, chartArea.bottom);
      ctx.lineWidth = 1;
      ctx.strokeStyle = cssVar("--border-hover") || cssVar("--border");
      ctx.stroke();
      ctx.restore();
    },
  };

  const BUCKET_STEP_MS = 60 * 1000;
  function fillBucketGaps(buckets) {
    if (!Array.isArray(buckets) || buckets.length < 2) return buckets || [];
    const filled = [buckets[0]];
    for (let i = 1; i < buckets.length; i++) {
      const prev = filled[filled.length - 1];
      const cur = buckets[i];
      let gapStart = prev.bucketStart + BUCKET_STEP_MS;
      while (gapStart < cur.bucketStart) {
        filled.push({ bucketStart: gapStart });
        gapStart += BUCKET_STEP_MS;
      }
      filled.push(cur);
    }
    return filled;
  }

  function seriesDatasets(buckets) {
    return CHART_SERIES.map(s => {
      const color = cssVar(s.color);
      const data = buckets.map(b => {
        const cat = b[s.key];
        return cat ? cat.ok + cat.error : 0;
      });
      return {
        label: s.label,
        data,
        borderColor: color,
        backgroundColor: hexToRgba(color, 0.28),
        fill: s.key === "verify" ? "origin" : "-1",
        stack: "activity",
        tension: 0.35,
        borderWidth: 2,
        pointRadius: 0,
        pointHoverRadius: 4,
        pointHoverBackgroundColor: color,
        pointHoverBorderColor: cssVar("--bg-card"),
        pointHoverBorderWidth: 2,
      };
    });
  }

  function ensureChart(labels, buckets) {
    const gridColor = cssVar("--border");
    const textColor = cssVar("--text-dim");
    const datasets = seriesDatasets(buckets);

    buildLegend();

    if (chart) {
      chart.data.labels = labels;
      datasets.forEach((ds, i) => {
        chart.data.datasets[i].data = ds.data;
        chart.data.datasets[i].borderColor = ds.borderColor;
        chart.data.datasets[i].backgroundColor = ds.backgroundColor;
        chart.data.datasets[i].pointHoverBackgroundColor = ds.pointHoverBackgroundColor;
        chart.data.datasets[i].pointHoverBorderColor = ds.pointHoverBorderColor;
      });
      chart.options.scales.x.ticks.color = textColor;
      chart.options.scales.y.ticks.color = textColor;
      chart.options.scales.x.grid.color = gridColor;
      chart.options.scales.y.grid.color = gridColor;
      chart.update("none");
      return;
    }

    if (!chartCanvas) return;

    if (typeof Chart === "undefined") {
      if (!chartLibUnavailable) waitForChartLib(() => ensureChart(labels, buckets));
      return;
    }

    if (chartWrap) {
      const staleMsg = chartWrap.querySelector(".status-chart-lib-error");
      if (staleMsg) staleMsg.remove();
      if (chartCanvas) chartCanvas.style.visibility = "visible";
    }

    chart = new Chart(chartCanvas.getContext("2d"), {
      type: "line",
      data: { labels, datasets },
      plugins: [crosshairPlugin],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        layout: { padding: { right: 0, top: 4 } },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: { enabled: false, mode: "index", intersect: false, external: externalTooltip },
        },
        scales: {
          x: {
            ticks: { color: textColor, autoSkip: false, maxRotation: 0 },
            grid: { color: gridColor },
            afterBuildTicks(axis) {
              const total = axis.chart.data.labels.length;
              if (total <= 1) return;
              const desiredCount = Math.min(8, total);
              const lastIndex = total - 1;
              const seen = new Set();
              const indices = [];
              for (let i = 0; i < desiredCount; i++) {
                const idx = Math.round((i * lastIndex) / (desiredCount - 1));
                if (!seen.has(idx)) {
                  seen.add(idx);
                  indices.push(idx);
                }
              }
              axis.ticks = indices.map(value => ({ value }));
            },
          },
          y: {
            stacked: true,
            beginAtZero: true,
            ticks: { color: textColor, precision: 0 },
            grid: { color: gridColor },
          },
        },
      },
    });
  }

  function escapeHtml(str) {
    return String(str).replace(/[<>&]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]));
  }

  function renderSubsystems(categories) {
    for (const card of subCards) {
      const cat = card.dataset.cat;
      const info = categories && categories[cat];
      const valueEl = card.querySelector(".status-sub-value");
      if (!info || info.status === "idle" || info.total === 0) {
        card.dataset.status = "idle";
        valueEl.textContent = "No traffic";
        continue;
      }
      card.dataset.status = info.status;
      const reasonHtml = info.reasonLabel
        ? `<span class="reason">${escapeHtml(info.reasonLabel)}</span>`
        : "";
      valueEl.innerHTML =
        `${info.uptimePct}%<span class="frac">${info.ok}/${info.total} ok · ${SUB_LABELS[info.status]}</span>${reasonHtml}`;
    }
  }

  function clearSubsystems() {
    for (const card of subCards) {
      card.dataset.status = "";
      const valueEl = card.querySelector(".status-sub-value");
      if (valueEl) valueEl.textContent = "—";
    }
  }

  function formatIncidentTime(ms) {
    const d = new Date(ms);
    return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function formatResetIn(resetsAt) {
    if (!resetsAt) return "";
    const ms = resetsAt - Date.now();
    if (ms <= 0) return "resetting…";
    const mins = Math.round(ms / 60000);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    const parts = h ? `${h}h ${m}m` : `${m}m`;
    return `resets in ${parts} (00:00 UTC)`;
  }

  let _lastCategories = null;

  function renderQuota(quota) {
    if (!quotaListEl) return;
    const q = quota || {};

    if (!QUOTA_CATEGORIES.some(cat => q[cat])) {
      quotaListEl.innerHTML = '<div class="status-incidents-empty">Quota data unavailable.</div>';
      return;
    }

    const cats = _lastCategories || {};
    const bothFailing =
      cats.kvWrite && cats.kvWrite.status === "down" &&
      cats.verify  && cats.verify.status  === "down";

    const rows = QUOTA_CATEGORIES.map(cat => {
      const info = q[cat];
      if (!info) return "";

      let pct, level, countDisplay;
      if (bothFailing && (cat === "kvWrite" || cat === "kvDelete")) {
        pct          = 100;
        level        = "danger";
        countDisplay = "1,000 / 1,000";
      } else {
        pct          = info.limit ? Math.min(100, (info.used / info.limit) * 100) : 0;
        level        = pct >= 90 ? "danger" : pct >= 70 ? "warn" : "ok";
        countDisplay = `${info.used.toLocaleString()} / ${info.limit.toLocaleString()}`;
      }
      let row =
        `<div class="status-quota-row">` +
        `<div class="status-quota-row-top">` +
        `<span class="status-quota-label">${escapeHtml(CATEGORY_LABELS[cat] || cat)}</span>` +
        `<span class="status-quota-count">${countDisplay}</span>` +
        `</div>` +
        `<div class="status-quota-bar"><div class="status-quota-bar-fill" data-level="${level}" style="width:${pct}%"></div></div>` +
        `<div class="status-quota-reset">${escapeHtml(formatResetIn(info.resetsAt))}</div>` +
        `</div>`;

      if (cat === "kvDelete" && q.kvWrite && q.kvDelete) {
        const usedTotal  = q.kvWrite.used + q.kvDelete.used;
        const limitTotal = 1000; 
        let cPct, cLevel, cCountDisplay;
        if (bothFailing) {
          cPct = 100;
          cLevel = "danger";
          cCountDisplay = `${limitTotal.toLocaleString()} / ${limitTotal.toLocaleString()}`;
        } else {
          cPct   = limitTotal ? Math.min(100, (usedTotal / limitTotal) * 100) : 0;
          cLevel = cPct >= 90 ? "danger" : cPct >= 70 ? "warn" : "ok";
          cCountDisplay = `${usedTotal.toLocaleString()} / ${limitTotal.toLocaleString()}`;
        }
        row +=
          `<div class="status-quota-row">` +
          `<div class="status-quota-row-top">` +
          `<span class="status-quota-label">KV Quota</span>` +
          `<span class="status-quota-count">${cCountDisplay}</span>` +
          `</div>` +
          `<div class="status-quota-bar"><div class="status-quota-bar-fill" data-level="${cLevel}" style="width:${cPct}%"></div></div>` +
          `<div class="status-quota-reset">${escapeHtml(formatResetIn(q.kvWrite.resetsAt))}</div>` +
          `</div>`;
      }

      return row;
    }).join("");

    quotaListEl.innerHTML = rows;
  }

  function renderDailyUptime(dailyUptime) {
    if (!uptimeStripEl) return;
    const rows = (dailyUptime && dailyUptime.request) || [];

    const padded = rows.slice(-UPTIME_DAYS);
    while (padded.length < UPTIME_DAYS) padded.unshift(null);

    uptimeStripEl.innerHTML = padded
      .map(r => {
        if (!r) return '<div class="status-uptime-bar" data-status="nodata" data-tt-date="No data"></div>';
        const label = r.status === "idle" ? "No traffic" : `${r.uptimePct}% uptime · ${SUB_LABELS[r.status] || r.status}`;
        return `<div class="status-uptime-bar" data-status="${escapeHtml(r.status)}" data-tt-date="${escapeHtml(r.date)}" data-tt-label="${escapeHtml(label)}"${r.reasonLabel ? ` data-tt-reason="${escapeHtml(r.reasonLabel)}"` : ""}></div>`;
      })
      .join("");

    if (uptimeCaptionEl) {
      const oldest = padded.find(r => r);
      uptimeCaptionEl.innerHTML =
        `<span>${oldest ? escapeHtml(oldest.date) : `${UPTIME_DAYS} days ago`}</span><span>Today</span>`;
    }

    if (uptimeTooltipEl) {
      const wrap = uptimeStripEl.closest(".status-uptime-wrap") || uptimeStripEl.parentElement;
      const bars = uptimeStripEl.querySelectorAll(".status-uptime-bar");
      const dotColor = {
        operational: "var(--green)",
        degraded: "var(--amber)",
        down: "var(--danger)",
        idle: "var(--text-faint)",
        nodata: "var(--text-faint)",
      };
      const showFor = bar => {
        const status = bar.getAttribute("data-status");
        const date = bar.getAttribute("data-tt-date");
        const label = bar.getAttribute("data-tt-label");
        const reason = bar.getAttribute("data-tt-reason");
        const dot = `<span class="dot" style="background:${dotColor[status] || "var(--text-faint)"}"></span>`;
        uptimeTooltipEl.innerHTML =
          `<div class="status-chart-tooltip-title">${escapeHtml(date)}</div>` +
          (label
            ? `<div class="status-chart-tooltip-row"><span class="status-chart-tooltip-label">${dot}${escapeHtml(label)}</span></div>`
            : "") +
          (reason
            ? `<div class="status-chart-tooltip-row"><span class="status-chart-tooltip-label">${dot}${escapeHtml(reason)}</span></div>`
            : "");
        const wrapRect = wrap.getBoundingClientRect();
        const barRect = bar.getBoundingClientRect();
        const ttWidth = uptimeTooltipEl.offsetWidth;
        const edgeMargin = 8;
        const halfWidth = ttWidth / 2;
        let x = barRect.left - wrapRect.left + barRect.width / 2;
        x = Math.min(Math.max(x, halfWidth + edgeMargin), wrapRect.width - halfWidth - edgeMargin);
        uptimeTooltipEl.style.transform =
          `translate3d(0,0,0) translate(${x}px, ${barRect.top - wrapRect.top}px) translate(-50%, calc(-100% - 10px))`;
        uptimeTooltipEl.style.opacity = "1";
      };
      const hide = () => { uptimeTooltipEl.style.opacity = "0"; };
      bars.forEach(bar => {
        bar.addEventListener("mouseenter", () => showFor(bar));
        bar.addEventListener("mouseleave", hide);
      });
    }
  }

  function statusBadgeHtml(status) {
    const map = {
      operational: { cls: "operational", dot: "var(--green)",  text: "Operational" },
      degraded:    { cls: "degraded",    dot: "var(--amber)",  text: "Degraded"    },
      down:        { cls: "down",        dot: "var(--danger)", text: "Failing"     },
      idle:        { cls: "unknown",     dot: "var(--text-faint)", text: "No traffic" },
    };
    const s = map[status] || { cls: "unknown", dot: "var(--text-faint)", text: status || "Unknown" };
    return (
      `<span class="inc-status-badge inc-status-badge--${escapeHtml(s.cls)}">` +
      `<span class="inc-badge-dot" style="background:${s.dot}"></span>${escapeHtml(s.text)}</span>`
    );
  }

  function renderIncidents(incidents) {
    if (!incidentsListEl) return;
    const list = Array.isArray(incidents) ? incidents : [];

    const grouped = {};
    list
      .slice()
      .reverse()
      .slice(0, 50)
      .forEach(inc => {
        const cat = inc.category || "overall";
        if (!grouped[cat]) grouped[cat] = [];
        grouped[cat].push(inc);
      });

    const cats = _lastCategories || {};
    const activeFailing = Object.entries(cats)
      .filter(([, c]) => c && (c.status === "down" || c.status === "degraded"))
      .map(([k]) => k);

    const allCats = Array.from(new Set([
      ...Object.keys(grouped),
      ...activeFailing,
    ]));

    if (!allCats.length) {
      incidentsListEl.innerHTML = '<div class="status-incidents-empty">No incidents recorded yet.</div>';
      return;
    }

    const blocks = allCats.map(cat => {
      const label      = CATEGORY_LABELS[cat] || cat;
      const catInfo    = cats[cat];
      const liveStatus = catInfo ? catInfo.status : (grouped[cat] ? null : "unknown");
      const badge      = liveStatus ? statusBadgeHtml(liveStatus) : "";
      const catRows    = (grouped[cat] || []).slice(0, 10);
      const hasRows    = catRows.length > 0;
      const isOpen     = liveStatus === "down" || liveStatus === "degraded";

      const rowsHtml = hasRows
        ? catRows.map(inc => {
            const toText    = SUB_LABELS[inc.to]   || inc.to;
            const fromText  = SUB_LABELS[inc.from] || inc.from;
            const reasonPart = inc.reasonLabel ? ` <span class="inc-row-reason">— ${escapeHtml(inc.reasonLabel)}</span>` : "";
            return (
              `<div class="inc-row" data-to="${escapeHtml(inc.to)}">` +
              `<span class="inc-row-dot"></span>` +
              `<span class="inc-row-text">` +
              `Went from <strong>${escapeHtml(fromText)}</strong> to <strong>${escapeHtml(toText)}</strong>${reasonPart}` +
              `</span>` +
              `<span class="inc-row-time">${escapeHtml(formatIncidentTime(inc.at))}</span>` +
              `</div>`
            );
          }).join("")
        : `<div class="status-incidents-empty" style="padding:8px 2px;">No recorded transitions.</div>`;

      return (
        `<details class="inc-group" ${isOpen ? "open" : ""}>` +
        `<summary class="inc-group-summary">` +
        `<span class="inc-group-chevron">` +
        `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l4 4 4-4"/></svg>` +
        `</span>` +
        `<span class="inc-group-label">${escapeHtml(label)}</span>` +
        badge +
        `</summary>` +
        `<div class="inc-group-body">${rowsHtml}</div>` +
        `</details>`
      );
    }).join("");

    incidentsListEl.innerHTML = blocks;
  }

  function deriveStatus(categories) {
    const cats = categories || {};
    const active = Object.values(cats).filter(c => c && c.status !== "idle");
    if (!active.length) return "unknown";
    const anyDown     = active.some(c => c.status === "down");
    const anyDegraded = active.some(c => c.status === "degraded");
    const allDown     = active.every(c => c.status === "down");
    if (allDown)     return "down";
    if (anyDown || anyDegraded) return "degraded";
    return "operational";
  }

  function renderSnapshot(snapshot) {
    _lastCategories = snapshot.categories || null;
    const status = deriveStatus(snapshot.categories);
    setPill(status, STATUS_LABELS[status] || STATUS_LABELS.unknown);
    renderSubsystems(snapshot.categories);

    const buckets = Array.isArray(snapshot.buckets) ? snapshot.buckets : [];
    const totalOk = buckets.reduce((sum, b) => sum + (b.request ? b.request.ok : 0), 0);
    const totalError = buckets.reduce((sum, b) => sum + (b.request ? b.request.error : 0), 0);
    const totalRequests = totalOk + totalError;
    const totalLatency = buckets.reduce((sum, b) => sum + (b.request ? b.request.totalLatencyMs || 0 : 0), 0);
    const avgLatency = totalRequests ? Math.round(totalLatency / totalRequests) : 0;

    uptimeEl.textContent = typeof snapshot.uptimePct === "number" ? `${snapshot.uptimePct}%` : "—";
    latencyEl.textContent = totalRequests ? `${avgLatency}ms` : "—";
    requestsEl.textContent = totalRequests ? totalRequests.toLocaleString() : "0";

    if (latencyPercentilesEl) {
      const p50 = snapshot.latencyP50;
      const p95 = snapshot.latencyP95;
      latencyPercentilesEl.textContent =
        typeof p50 === "number" && typeof p95 === "number" ? `p50 ${p50}ms · p95 ${p95}ms` : "";
    }

    const chartBuckets = fillBucketGaps(buckets);
    const labels = chartBuckets.map(b => bucketMinuteLabel(b.bucketStart));
    if (chartTitleEl) chartTitleEl.textContent = formatChartRangeTitle(buckets);
    ensureChart(labels, chartBuckets);

    renderIncidents(snapshot.incidents);
    renderQuota(snapshot.quota);
    renderDailyUptime(snapshot.dailyUptime);
  }

  async function poll() {
    try {
      const res = await fetch(`${CB_API}/status`);
      if (!res.ok) throw new Error(`Status endpoint returned ${res.status}`);
      const snapshot = await res.json();
      lastUpdatedAt = Date.now();
      setUnreachable(false);
      renderSnapshot(snapshot);
    } catch (err) {
      console.error("Status poll failed:", err);
      setPill("unknown", "Unable to reach status service");
      setUnreachable(true);
      clearSubsystems();
    }
    tickUpdatedLabel();
  }

  poll();
  setInterval(poll, POLL_INTERVAL_MS);
  setInterval(tickUpdatedLabel, TICK_INTERVAL_MS);
})();