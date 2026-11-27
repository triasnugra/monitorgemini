import fs from "node:fs";
import path from "node:path";

const EVENTS_PATH = path.resolve("data/events.json");

const DEFAULT_EVENTS = [
  {
    id: "nfp-2026-12",
    title: "US Non-Farm Payrolls (NFP) & Unemployment Rate",
    currency: "USD",
    impact: "HIGH",
    datetime_utc: "2026-12-04T13:30:00Z",
    eliz_advice: "Waspadai liquidity hunt di 5m/15m tepat saat rilis data. Tunggu candle 15m close dan retest level."
  },
  {
    id: "cpi-2026-12",
    title: "US Consumer Price Index (CPI YoY/MoM)",
    currency: "USD",
    impact: "HIGH",
    datetime_utc: "2026-12-10T13:30:00Z",
    eliz_advice: "High-impact catalyst. No trigger, no trade — jangan pasang limit order buta sebelum CPI keluar."
  },
  {
    id: "fomc-2026-12",
    title: "FOMC Interest Rate Decision & Press Conference",
    currency: "USD",
    impact: "HIGH",
    datetime_utc: "2026-12-16T19:00:00Z",
    eliz_advice: "Volatilitas ekstrem & fakeout sweep dua arah. Kurangi size 50% atau flat 2 jam sebelum hingga 1 jam sesudah rilis."
  }
];

function run() {
  let existing = [];
  if (fs.existsSync(EVENTS_PATH)) {
    try {
      const raw = JSON.parse(fs.readFileSync(EVENTS_PATH, "utf-8"));
      existing = Array.isArray(raw.events) ? raw.events : Array.isArray(raw) ? raw : [];
    } catch {
      existing = [];
    }
  }

  const mergedMap = new Map();
  for (const ev of [...DEFAULT_EVENTS, ...existing]) {
    mergedMap.set(ev.id || `${ev.title}-${ev.datetime_utc}`, ev);
  }

  const now = Date.now();
  const in24h = now + 24 * 60 * 60 * 1000;
  const past6h = now - 6 * 60 * 60 * 1000;

  const events = Array.from(mergedMap.values())
    .sort((a, b) => new Date(a.datetime_utc) - new Date(b.datetime_utc))
    .map((ev) => {
      const ts = new Date(ev.datetime_utc).getTime();
      const isUpcoming24h = ev.impact === "HIGH" && ts >= past6h && ts <= in24h;
      const hoursDiff = Math.round(((ts - now) / (1000 * 60 * 60)) * 10) / 10;
      return {
        ...ev,
        is_active_warning: isUpcoming24h,
        hours_until: hoursDiff
      };
    });

  const activeWarnings = events.filter((e) => e.is_active_warning);

  const output = {
    updated_at_utc: new Date().toISOString(),
    has_24h_warning: activeWarnings.length > 0,
    warning_count: activeWarnings.length,
    active_warnings: activeWarnings,
    events
  };

  fs.mkdirSync(path.dirname(EVENTS_PATH), { recursive: true });
  fs.writeFileSync(EVENTS_PATH, JSON.stringify(output, null, 2));
  console.log(`[Calendar Sync] Total events: ${events.length} | Active 24h Warnings: ${activeWarnings.length}`);
}

run();
