const STATE = {
  signalsData: null,
  eventsData: null,
  journal: []
};

const STORAGE_KEY = "monitorgemini_trade_journal_v2";

function formatDateDisplay(isoStr) {
  if (!isoStr) return "Menunggu Hasil";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  return d.toLocaleString("id-ID", {
    timeZone: "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }) + " UTC";
}

function toDateOnlyUTC(isoStr) {
  if (!isoStr) return "";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

function updateClock() {
  const now = new Date();
  document.getElementById("utc-clock").textContent = "UTC: " + now.toISOString().replace("T", " ").slice(0, 19);
}

async function init() {
  setInterval(updateClock, 1000);
  updateClock();

  try {
    const [sigRes, evRes, jrnRes] = await Promise.all([
      fetch("./data/aggregated-signals.json?t=" + Date.now()),
      fetch("./data/events.json?t=" + Date.now()),
      fetch("./data/journal.json?t=" + Date.now())
    ]);

    STATE.signalsData = await sigRes.json();
    STATE.eventsData = await evRes.json();
    const repoJournal = await jrnRes.json();

    const localSaved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    STATE.journal = Array.isArray(localSaved) ? localSaved : repoJournal.entries || [];

    populateFilterOptions();
    renderMacroBanner();
    renderKPIs();
    renderAllViews();
    renderCalendar();
    renderJournal();
    bindEvents();
  } catch (err) {
    console.error("Gagal memuat data MonitorGemini:", err);
  }
}

function populateFilterOptions() {
  const all = STATE.signalsData?.all_signals || [];
  const coins = [...new Set(all.map((s) => s.symbol))].sort();
  const machines = STATE.signalsData?.machines_summary || [];

  const coinSelect = document.getElementById("filter-coin");
  coins.forEach((c) => {
    const opt = document.createElement("option");
    opt.value = c;
    opt.textContent = c;
    coinSelect.appendChild(opt);
  });

  const machineSelect = document.getElementById("filter-machine");
  machines.forEach((m) => {
    const opt = document.createElement("option");
    opt.value = m.id;
    opt.textContent = m.name;
    machineSelect.appendChild(opt);
  });
}

function renderMacroBanner() {
  const banner = document.getElementById("macro-banner");
  const warnings = STATE.eventsData?.active_warnings || [];
  if (warnings.length === 0) {
    banner.classList.add("hidden");
    return;
  }
  const text = warnings
    .map((w) => `⚠️ HIGH-IMPACT EVENT (<24 JAM): ${w.title} (${formatDateDisplay(w.datetime_utc)}) — ${w.eliz_advice}`)
    .join(" | ");
  banner.textContent = text;
  banner.classList.remove("hidden");
}

function renderKPIs() {
  const data = STATE.signalsData;
  document.getElementById("last-sync").textContent = "Sync: " + formatDateDisplay(data.generated_at_utc);

  const actionable = (data.consensus_signals || []).filter((c) => c.is_actionable).length;
  document.getElementById("kpi-actionable").textContent = actionable;

  const onlineCount = (data.machines_summary || []).filter((m) => m.online).length;
  document.getElementById("kpi-machines").textContent = `${onlineCount} / 8`;

  const warnCount = STATE.eventsData?.warning_count || 0;
  const macroEl = document.getElementById("kpi-macro");
  macroEl.textContent = warnCount > 0 ? `${warnCount} WARNING` : "AMAN";
  macroEl.className = "kpi-value " + (warnCount > 0 ? "text-amber" : "text-green");
}

function getFilteredSignals() {
  const coin = document.getElementById("filter-coin").value;
  const machine = document.getElementById("filter-machine").value;
  const tglAnalisis = document.getElementById("filter-tgl-analisis").value;
  const tglHasil = document.getElementById("filter-tgl-hasil").value;
  const validMode = document.getElementById("filter-valid-only").value;

  return (STATE.signalsData?.all_signals || []).filter((s) => {
    if (coin !== "ALL" && s.symbol !== coin) return false;
    if (machine !== "ALL" && s.machine_id !== machine) return false;
    if (tglAnalisis && toDateOnlyUTC(s.tanggal_analisis) !== tglAnalisis) return false;
    if (tglHasil && toDateOnlyUTC(s.tanggal_hasil_analisis) !== tglHasil) return false;
    if (validMode === "VALID_ONLY" && !s.is_valid) return false;
    return true;
  });
}

function renderAllViews() {
  renderConsensus();
  renderMachinesTable();
}

function renderConsensus() {
  const container = document.getElementById("consensus-grid");
  const validMode = document.getElementById("filter-valid-only").value;
  const coin = document.getElementById("filter-coin").value;

  let list = STATE.signalsData?.consensus_signals || [];
  if (coin !== "ALL") list = list.filter((c) => c.symbol === coin);
  if (validMode === "VALID_ONLY") list = list.filter((c) => c.is_actionable);

  if (list.length === 0) {
    container.innerHTML = `<div class="consensus-card neutral"><strong>Tidak ada sinyal konsensus yang lolos filter ketat.</strong><span class="panel-desc">Prinsip @eliz883: Patience is the best trade. Lebih baik skip daripada force entry.</span></div>`;
    return;
  }

  container.innerHTML = list
    .map((c) => {
      const cls = c.consensus_direction === "LONG" ? "long" : c.consensus_direction === "SHORT" ? "short" : "neutral";
      const badgeCls = cls === "long" ? "badge-long" : cls === "short" ? "badge-short" : "badge-neutral";
      return `
        <div class="consensus-card ${cls}">
          <div class="card-top">
            <span class="coin-title">${c.symbol}</span>
            <span class="badge ${badgeCls}">${c.consensus_direction} • Skor ${c.consensus_score}/100</span>
          </div>
          <div class="levels-grid">
            <div><span class="kpi-label">Entry Zone</span><br/>${c.entry_zone ? c.entry_zone.join(" - ") : "-"}</div>
            <div><span class="kpi-label">Stop Loss</span><br/><span class="text-red">${c.stop_loss || "-"}</span></div>
            <div><span class="kpi-label">Take Profit</span><br/><span class="text-green">${c.take_profits ? c.take_profits.join(" / ") : "-"}</span></div>
          </div>
          <div class="panel-desc">${c.eliz_verdict}</div>
        </div>
      `;
    })
    .join("");
}

function renderMachinesTable() {
  const tbody = document.getElementById("machines-tbody");
  const rows = getFilteredSignals();

  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;color:var(--text-muted);padding:20px;">Tidak ada sinyal yang sesuai kriteria filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows
    .map((r) => {
      const badgeCls =
        r.is_valid && r.direction === "LONG"
          ? "badge-long"
          : r.is_valid && r.direction === "SHORT"
          ? "badge-short"
          : "badge-neutral";

      return `
        <tr>
          <td><strong>${r.machine_name}</strong><br/><span class="kpi-sub">${r.timeframe}</span></td>
          <td><strong>${r.symbol}</strong></td>
          <td>${formatDateDisplay(r.tanggal_analisis)}</td>
          <td>${formatDateDisplay(r.tanggal_hasil_analisis)}</td>
          <td><span class="badge ${badgeCls}">${r.status_label}</span></td>
          <td><strong>${r.eliz_score}</strong>/100<br/><span class="kpi-sub">${r.rr_ratio}R</span></td>
          <td><code>${r.entry_low ? `${r.entry_low} - ${r.entry_high}` : "-"}</code></td>
          <td><code class="text-red">${r.stop_loss || "-"}</code></td>
          <td><code class="text-green">${r.tp_levels.length ? r.tp_levels.join(", ") : "-"}</code></td>
          <td class="reason-cell">${r.explanation}</td>
        </tr>
      `;
    })
    .join("");
}

function renderCalendar() {
  const container = document.getElementById("calendar-list");
  const events = STATE.eventsData?.events || [];
  container.innerHTML = events
    .map(
      (ev) => `
      <div class="event-item ${ev.is_active_warning ? "warn" : ""}">
        <div class="card-top">
          <strong>${ev.title}</strong>
          <span class="badge ${ev.is_active_warning ? "badge-short" : "badge-neutral"}">${ev.impact}</span>
        </div>
        <div class="kpi-sub" style="margin:4px 0;">Waktu: ${formatDateDisplay(ev.datetime_utc)}</div>
        <div class="panel-desc">${ev.eliz_advice}</div>
      </div>
    `
    )
    .join("");
}

function renderJournal() {
  const tbody = document.getElementById("journal-tbody");
  const taken = STATE.journal.filter((j) => j.taken === "YES" && (j.result === "TP" || j.result === "SL"));
  const wins = taken.filter((j) => j.result === "TP").length;
  const wr = taken.length ? Math.round((wins / taken.length) * 100) : 0;

  document.getElementById("kpi-winrate").textContent = `${wr}%`;
  document.getElementById("kpi-journal-count").textContent = `${STATE.journal.length} log (${taken.length} closed)`;

  tbody.innerHTML = STATE.journal
    .map((j) => {
      const badge = j.direction === "LONG" ? "badge-long" : "badge-short";
      return `
        <tr>
          <td><strong>${j.symbol}</strong></td>
          <td>${formatDateDisplay(j.tanggal_analisis)}</td>
          <td>${formatDateDisplay(j.tanggal_hasil_analisis)}</td>
          <td><span class="badge ${badge}">${j.direction}</span></td>
          <td>${j.taken}</td>
          <td><strong>${j.result}</strong> ${j.pnl_r ? `(${j.pnl_r})` : ""}</td>
          <td>${j.notes}</td>
        </tr>
      `;
    })
    .join("");
}

function bindEvents() {
  ["filter-coin", "filter-machine", "filter-tgl-analisis", "filter-tgl-hasil", "filter-valid-only"].forEach((id) => {
    document.getElementById(id).addEventListener("change", renderAllViews);
  });

  document.getElementById("btn-reset-filter").addEventListener("click", () => {
    document.getElementById("filter-coin").value = "ALL";
    document.getElementById("filter-machine").value = "ALL";
    document.getElementById("filter-tgl-analisis").value = "";
    document.getElementById("filter-tgl-hasil").value = "";
    document.getElementById("filter-valid-only").value = "VALID_ONLY";
    renderAllViews();
  });

  document.getElementById("journal-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const entry = {
      id: "JRN-" + Date.now(),
      symbol: document.getElementById("j-symbol").value.toUpperCase().trim(),
      direction: document.getElementById("j-direction").value,
      tanggal_analisis: new Date(document.getElementById("j-tgl-analisis").value).toISOString(),
      tanggal_hasil_analisis: document.getElementById("j-tgl-hasil").value
        ? new Date(document.getElementById("j-tgl-hasil").value).toISOString()
        : null,
      taken: document.getElementById("j-taken").value,
      result: document.getElementById("j-result").value,
      pnl_r: document.getElementById("j-pnl").value.trim(),
      notes: document.getElementById("j-notes").value.trim()
    };
    STATE.journal.unshift(entry);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STATE.journal));
    e.target.reset();
    renderJournal();
  });

  document.getElementById("btn-export-journal").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ entries: STATE.journal }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "journal.json";
    a.click();
    URL.revokeObjectURL(url);
  });
}

init();
