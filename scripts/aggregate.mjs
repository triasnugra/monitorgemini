import fs from "node:fs";
import path from "node:path";

const CONFIG = JSON.parse(fs.readFileSync(path.resolve("config/machines.json"), "utf-8"));
const EVENTS_DATA = fs.existsSync("data/events.json")
  ? JSON.parse(fs.readFileSync(path.resolve("data/events.json"), "utf-8"))
  : { has_24h_warning: false, active_warnings: [] };

async function fetchMachineFeed(machine) {
  try {
    const headers = { "User-Agent": "MonitorGemini-Aggregator/2.1" };
    if (process.env.GITHUB_TOKEN) {
      headers["Authorization"] = `Bearer ${process.env.GITHUB_TOKEN}`;
    }
    const res = await fetch(machine.feed_url, { headers, signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const text = await res.text();
      return parseFlexiblePayload(text);
    }
  } catch (err) {
    // Fallback ke file lokal
  }

  if (machine.local_fallback && fs.existsSync(machine.local_fallback)) {
    const text = fs.readFileSync(machine.local_fallback, "utf-8");
    return parseFlexiblePayload(text);
  }
  return [];
}

function parseFlexiblePayload(rawText) {
  const trimmed = rawText.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) return parsed;
    if (Array.isArray(parsed.signals)) return parsed.signals;
    if (Array.isArray(parsed.trades)) return parsed.trades;
    if (Array.isArray(parsed.records)) return parsed.records;
    if (Array.isArray(parsed.data)) return parsed.data;
    return [parsed];
  } catch {
    return trimmed
      .split("\n")
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  }
}

function normalizeSignal(raw, machine) {
  const symbol = (raw.symbol || raw.coin || raw.pair || raw.ticker || "UNKNOWN")
    .toUpperCase()
    .replace("/", "");

  const rawDir = String(raw.signal || raw.side || raw.direction || raw.bias || "NEUTRAL").toUpperCase();
  let direction = "NEUTRAL";
  if (["LONG", "BUY", "BULLISH"].includes(rawDir)) direction = "LONG";
  else if (["SHORT", "SELL", "BEARISH"].includes(rawDir)) direction = "SHORT";

  const entryLow = Number(raw.entry_low ?? raw.entry_min ?? raw.entry ?? raw.entry_price ?? 0);
  const entryHigh = Number(raw.entry_high ?? raw.entry_max ?? raw.entry ?? raw.entry_price ?? entryLow);
  const entryMid = entryLow && entryHigh ? (entryLow + entryHigh) / 2 : entryLow || entryHigh;

  const stopLoss = Number(raw.stop_loss ?? raw.sl ?? raw.invalidation ?? 0);
  const tp1 = Number(raw.tp1 ?? raw.take_profit_1 ?? raw.tp ?? raw.take_profit ?? 0);
  const tp2 = Number(raw.tp2 ?? raw.take_profit_2 ?? 0);
  const tp3 = Number(raw.tp3 ?? raw.take_profit_3 ?? 0);

  const rawConfidence = Number(raw.confidence ?? raw.score ?? raw.confidence_score ?? 0);

  const tanggalAnalisis =
    raw.tanggal_analisis ||
    raw.analyzed_at ||
    raw.timestamp ||
    raw.created_at ||
    new Date().toISOString();

  const tanggalHasilAnalisis =
    raw.tanggal_hasil_analisis ||
    raw.resolved_at ||
    raw.closed_at ||
    raw.updated_at ||
    null;

  const statusHasil = String(raw.outcome || raw.result || raw.status || "PENDING").toUpperCase();

  const triggerText = raw.trigger || raw.setup || raw.pattern || "";
  const confirmText = raw.confirmation || raw.confirm || raw.obv_confirm || "";
  const htfBias = raw.htf_bias || raw.mtf_bias || raw.trend_bias || "";
  const rawReason = raw.reason || raw.rationale || raw.notes || "";

  return {
    machine_id: machine.id,
    machine_name: machine.name,
    machine_weight: machine.weight,
    machine_specialty: machine.specialty,
    symbol,
    timeframe: raw.timeframe || raw.tf || "15m",
    direction,
    raw_confidence: rawConfidence,
    entry_low: entryLow,
    entry_high: entryHigh,
    entry_mid: entryMid,
    stop_loss: stopLoss,
    tp_levels: [tp1, tp2, tp3].filter((v) => v > 0),
    tanggal_analisis: tanggalAnalisis,
    tanggal_hasil_analisis: tanggalHasilAnalisis,
    outcome: statusHasil,
    trigger: triggerText,
    confirmation: confirmText,
    htf_bias: htfBias,
    raw_reason: rawReason
  };
}

function evaluateElizPhilosophy(sig, hasMacroWarning) {
  const rules = CONFIG.eliz_rules;
  const reasons = [];
  const warnings = [];
  let penalty = 0;

  if (sig.direction === "NEUTRAL") {
    return {
      is_valid: false,
      status_label: "NO TRADE / NEUTRAL",
      eliz_score: 0,
      rr_ratio: 0,
      sl_distance_pct: 0,
      explanation: `[${sig.machine_id.toUpperCase()}] Tidak ada setup valid. Prinsip @eliz883: No trigger, no trade — menunggu sweep atau retest key level.`
    };
  }

  if (!sig.entry_mid || !sig.stop_loss || sig.tp_levels.length === 0) {
    return {
      is_valid: false,
      status_label: "INVALID (NO SL/TP)",
      eliz_score: 15,
      rr_ratio: 0,
      sl_distance_pct: 0,
      explanation: `DITOLAK: Sinyal tidak memiliki level invalidation (SL) atau target TP yang presisi. EliZ melarang entry tanpa titik invalidation jelas.`
    };
  }

  const isLong = sig.direction === "LONG";
  const slValidDirection = isLong ? sig.stop_loss < sig.entry_mid : sig.stop_loss > sig.entry_mid;
  if (!slValidDirection) {
    return {
      is_valid: false,
      status_label: "INVALID (SL LOGIC)",
      eliz_score: 10,
      rr_ratio: 0,
      sl_distance_pct: 0,
      explanation: `DITOLAK: Posisi Stop Loss (${sig.stop_loss}) berlawanan dengan arah ${sig.direction} dari Entry (${sig.entry_mid}).`
    };
  }

  const risk = Math.abs(sig.entry_mid - sig.stop_loss);
  const reward = Math.abs(sig.tp_levels[0] - sig.entry_mid);
  const slDistancePct = Number(((risk / sig.entry_mid) * 100).toFixed(2));
  const rrRatio = risk > 0 ? Number((reward / risk).toFixed(2)) : 0;

  if (slDistancePct > rules.max_sl_percent) {
    warnings.push(`SL terlalu lebar (${slDistancePct}% > batas scalping ${rules.max_sl_percent}%)`);
    penalty += 18;
  } else {
    reasons.push(`Tight stop terjaga (${slDistancePct}%)`);
  }

  if (rrRatio < rules.min_rr_ratio) {
    warnings.push(`R:R rendah (${rrRatio}R < minimal ${rules.min_rr_ratio}R)`);
    penalty += 22;
  } else {
    reasons.push(`R:R sehat (${rrRatio}R ke TP1)`);
  }

  if (sig.trigger) {
    reasons.push(`Trigger terdeteksi: ${sig.trigger}`);
  } else {
    warnings.push("Trigger spesifik tidak tercantum (waspada force entry)");
    penalty += 15;
  }

  if (sig.confirmation) {
    reasons.push(`Konfirmasi: ${sig.confirmation}`);
  } else {
    penalty += 8;
  }

  if (sig.htf_bias) {
    reasons.push(`HTF Bias: ${sig.htf_bias}`);
  }

  if (hasMacroWarning) {
    warnings.push("High-Impact Macro Event <24 jam (kurangi risiko / hindari entry saat rilis)");
    penalty += 12;
  }

  const baseScore = sig.raw_confidence > 0 ? sig.raw_confidence : 75;
  const weightedBonus = (sig.machine_weight - 1.0) * 10;
  const finalScore = Math.max(1, Math.min(100, Math.round(baseScore + weightedBonus - penalty)));

  const isValid = finalScore >= rules.min_passing_score && rrRatio >= 1.5;

  const summaryParts = [
    sig.raw_reason ? sig.raw_reason : `${sig.machine_specialty}.`,
    reasons.length ? `✅ ${reasons.join(" • ")}.` : "",
    warnings.length ? `⚠️ ${warnings.join(" • ")}.` : ""
  ].filter(Boolean);

  return {
    is_valid: isValid,
    status_label: isValid ? `VALID ${sig.direction}` : "INVALID / FILTERED OUT",
    eliz_score: finalScore,
    rr_ratio: rrRatio,
    sl_distance_pct: slDistancePct,
    explanation: summaryParts.join(" ")
  };
}

function buildConsensus(evaluatedSignals) {
  const bySymbol = new Map();

  for (const item of evaluatedSignals) {
    if (!bySymbol.has(item.symbol)) bySymbol.set(item.symbol, []);
    bySymbol.get(item.symbol).push(item);
  }

  const consensusList = [];

  for (const [symbol, items] of bySymbol.entries()) {
    const validLongs = items.filter((i) => i.is_valid && i.direction === "LONG");
    const validShorts = items.filter((i) => i.is_valid && i.direction === "SHORT");

    if (validLongs.length > 0 && validShorts.length > 0) {
      consensusList.push({
        symbol,
        consensus_direction: "CONFLICT (SKIP)",
        is_actionable: false,
        consensus_score: 35,
        agreeing_machines: [],
        conflicting_machines: items.filter((i) => i.is_valid).map((i) => i.machine_id),
        eliz_verdict: `Konflik arah antar-mesin (${validLongs.length} Long vs ${validShorts.length} Short). Prinsip @eliz883: Patience is the best trade — skip saat struktur belum sepakat.`
      });
      continue;
    }

    const activeGroup = validLongs.length > 0 ? validLongs : validShorts;
    if (activeGroup.length === 0) {
      consensusList.push({
        symbol,
        consensus_direction: "NO TRADE",
        is_actionable: false,
        consensus_score: 0,
        agreeing_machines: [],
        conflicting_machines: [],
        eliz_verdict: "Tidak ada mesin yang lolos filter ketat @eliz883 untuk koin ini."
      });
      continue;
    }

    const dir = activeGroup[0].direction;
    const totalWeight = activeGroup.reduce((acc, m) => acc + m.machine_weight, 0);
    const weightedAvgScore =
      activeGroup.reduce((acc, m) => acc + m.eliz_score * m.machine_weight, 0) / totalWeight;

    const confluenceBonus = Math.min(12, (activeGroup.length - 1) * 4);
    const finalConsensusScore = Math.min(100, Math.round(weightedAvgScore + confluenceBonus));

    const avgEntryLow = Number(
      (activeGroup.reduce((a, b) => a + b.entry_low, 0) / activeGroup.length).toFixed(4)
    );
    const avgEntryHigh = Number(
      (activeGroup.reduce((a, b) => a + b.entry_high, 0) / activeGroup.length).toFixed(4)
    );
    const bestSL =
      dir === "LONG"
        ? Math.max(...activeGroup.map((m) => m.stop_loss))
        : Math.min(...activeGroup.map((m) => m.stop_loss));

    const bestTP1 = activeGroup[0].tp_levels[0];
    const bestTP2 = activeGroup[0].tp_levels[1] || null;

    consensusList.push({
      symbol,
      consensus_direction: dir,
      is_actionable: finalConsensusScore >= CONFIG.eliz_rules.min_passing_score,
      consensus_score: finalConsensusScore,
      agreeing_count: activeGroup.length,
      agreeing_machines: activeGroup.map((m) => m.machine_id),
      entry_zone: [avgEntryLow, avgEntryHigh],
      stop_loss: bestSL,
      take_profits: [bestTP1, bestTP2].filter(Boolean),
      latest_tanggal_analisis: activeGroup
        .map((m) => m.tanggal_analisis)
        .sort()
        .reverse()[0],
      latest_tanggal_hasil_analisis:
        activeGroup
          .map((m) => m.tanggal_hasil_analisis)
          .filter(Boolean)
          .sort()
          .reverse()[0] || null,
      eliz_verdict: `${activeGroup.length}/8 mesin terkonfirmasi ${dir} (${activeGroup
        .map((m) => m.machine_id.toUpperCase())
        .join(", ")}). Setup memiliki trigger, konfirmasi, dan tight invalidation sesuai standar @eliz883.`
    });
  }

  return consensusList.sort((a, b) => b.consensus_score - a.consensus_score);
}

async function main() {
  const hasMacroWarning = Boolean(EVENTS_DATA.has_24h_warning);
  const allEvaluated = [];
  const machineStatuses = [];

  for (const machine of CONFIG.machines) {
    const rawItems = await fetchMachineFeed(machine);
    const normalizedItems = rawItems.map((item) => normalizeSignal(item, machine));

    if (normalizedItems.length === 0) {
      const fallback = normalizeSignal({ symbol: "BTCUSDT", signal: "NEUTRAL" }, machine);
      const evaluated = { ...fallback, ...evaluateElizPhilosophy(fallback, hasMacroWarning) };
      allEvaluated.push(evaluated);
      machineStatuses.push({
        id: machine.id,
        name: machine.name,
        specialty: machine.specialty,
        weight: machine.weight,
        online: false,
        latest_signal: evaluated
      });
      continue;
    }

    const evaluatedItems = normalizedItems.map((norm) => ({
      ...norm,
      ...evaluateElizPhilosophy(norm, hasMacroWarning)
    }));

    evaluatedItems.sort((a, b) => new Date(b.tanggal_analisis) - new Date(a.tanggal_analisis));
    allEvaluated.push(...evaluatedItems);

    machineStatuses.push({
      id: machine.id,
      name: machine.name,
      specialty: machine.specialty,
      weight: machine.weight,
      online: true,
      signal_count: evaluatedItems.length,
      latest_signal: evaluatedItems[0]
    });
  }

  const consensus = buildConsensus(allEvaluated);

  const output = {
    generated_at_utc: new Date().toISOString(),
    macro_warning_active: hasMacroWarning,
    eliz_principles: [
      "No trigger, no trade — jangan pernah force entry.",
      "Fokus pada liquidity sweep, range, key levels, dan retest.",
      "Scalping 5m/15m dengan very tight stop & precise invalidation.",
      "Patience is the best trade. Quality > Quantity."
    ],
    machines_summary: machineStatuses,
    consensus_signals: consensus,
    all_signals: allEvaluated
  };

  fs.mkdirSync("data", { recursive: true });
  fs.writeFileSync("data/aggregated-signals.json", JSON.stringify(output, null, 2));
  console.log(
    `[MonitorGemini] Selesai agregasi ${allEvaluated.length} sinyal dari 8 mesin. Actionable consensus: ${
      consensus.filter((c) => c.is_actionable).length
    }`
  );
}

main();
