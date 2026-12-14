/**
 * Collector oficial OPCOM PZU (Piața pentru Ziua Următoare — România).
 * Descarcă CSV-urile oficiale cu rezoluție PT15M (96 intervale/zi) direct de la:
 *   https://www.opcom.ro/rapoarte-pzu-raportPIP-export-csv/{zi}/{luna}/{an}/ro
 * Calculează atât seriile la 15 minute, cât și mediile orare (PT60M),
 * salvează snapshot-urile brute (SHA-256) și persistă în `market_price`.
 */
import crypto from 'node:crypto';
import { getMeta, recordCollectorRun, saveRawSnapshot } from '../db.mjs';
import { ronToEur, round } from '../services/normalizer.mjs';

export function buildOpcomCsvUrl(isoDate) {
  const [yyyy, mm, dd] = isoDate.split('-');
  return `https://www.opcom.ro/rapoarte-pzu-raportPIP-export-csv/${Number(dd)}/${Number(mm)}/${yyyy}/ro`;
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Parser pur pentru CSV-ul oficial OPCOM PZU (testat unitar cu snapshot real).
 */
export function parseOpcomPzuCsv(csvText, fallbackIsoDate) {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let deliveryDate = fallbackIsoDate;
  const headerMatch = lines[0]?.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (headerMatch) {
    const [, dd, mm, yyyy] = headerMatch;
    deliveryDate = `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }

  const summary = {
    delivery_date: deliveryDate,
    base_ron_mwh: null,
    peak_ron_mwh: null,
    off_peak_ron_mwh: null,
    total_volume_mwh: null,
    storage_first2h_ron_mwh: null,
    storage_last2h_ron_mwh: null,
  };

  const intervals = [];

  for (const line of lines) {
    const cols = parseCsvLine(line);
    if (cols.length < 3) continue;

    if (cols[0].startsWith('ROPEX_DAM_Base')) {
      summary.base_ron_mwh = Number(cols[1]);
      summary.total_volume_mwh = Number(cols[2]);
    } else if (cols[0].startsWith('ROPEX_DAM_Peak')) {
      summary.peak_ron_mwh = Number(cols[1]);
    } else if (cols[0].startsWith('ROPEX_DAM_Off_Peak')) {
      summary.off_peak_ron_mwh = Number(cols[1]);
    } else if (cols[0].startsWith('ROPEX_DAM_Storage') && cols.length >= 5) {
      summary.storage_first2h_ron_mwh = Number(cols[3]);
      summary.storage_last2h_ron_mwh = Number(cols[4]);
    } else if (cols[0] === 'Romania' && /^\d+$/.test(cols[1])) {
      const intervalIdx = Number(cols[1]);
      const priceRonMwh = Number(cols[2]);
      const volumeMw = Number(cols[3]);
      const buyMw = Number(cols[4]);
      const sellMw = Number(cols[5]);
      const resolution = cols[6] || 'PT15M';

      if (Number.isFinite(priceRonMwh)) {
        const minutesOffset = resolution === 'PT15M' ? (intervalIdx - 1) * 15 : (intervalIdx - 1) * 60;
        const hh = String(Math.floor(minutesOffset / 60)).padStart(2, '0');
        const mm = String(minutesOffset % 60).padStart(2, '0');
        const ts = `${deliveryDate}T${hh}:${mm}:00`;

        intervals.push({
          ts,
          delivery_date: deliveryDate,
          interval_index: intervalIdx,
          price_ron_mwh: round(priceRonMwh, 2),
          volume_mw: Number.isFinite(volumeMw) ? round(volumeMw, 2) : null,
          buy_volume_mw: Number.isFinite(buyMw) ? round(buyMw, 2) : null,
          sell_volume_mw: Number.isFinite(sellMw) ? round(sellMw, 2) : null,
          resolution,
        });
      }
    }
  }

  if (intervals.length > 0 && (summary.base_ron_mwh === null || Number.isNaN(summary.base_ron_mwh))) {
    const avg = intervals.reduce((acc, r) => acc + r.price_ron_mwh, 0) / intervals.length;
    summary.base_ron_mwh = round(avg, 2);
  }

  return { deliveryDate, summary, intervals };
}

export function aggregateHourlyFromPt15m(intervals) {
  const byHour = new Map();
  for (const row of intervals) {
    const hourIdx = Math.floor((row.interval_index - 1) / 4) + 1;
    if (!byHour.has(hourIdx)) byHour.set(hourIdx, []);
    byHour.get(hourIdx).push(row);
  }
  const hourly = [];
  for (const [hourIdx, bucket] of [...byHour.entries()].sort((a, b) => a[0] - b[0])) {
    const hh = String(hourIdx - 1).padStart(2, '0');
    const deliveryDate = bucket[0].delivery_date;
    const avg = (key) => round(bucket.reduce((s, x) => s + (x[key] ?? 0), 0) / bucket.length, 2);
    hourly.push({
      ts: `${deliveryDate}T${hh}:00:00`,
      delivery_date: deliveryDate,
      interval_index: hourIdx,
      price_ron_mwh: avg('price_ron_mwh'),
      volume_mw: avg('volume_mw'),
      buy_volume_mw: avg('buy_volume_mw'),
      sell_volume_mw: avg('sell_volume_mw'),
      resolution: 'PT60M',
    });
  }
  return hourly;
}

export function getBucharestIsoDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Bucharest',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export async function fetchOpcomDay(db, isoDate, { storeSnapshot = true } = {}) {
  const url = buildOpcomCsvUrl(isoDate);
  const res = await fetch(url, {
    headers: { 'User-Agent': 'UtilitatiRO-Observatory/0.1 (+public-data)' },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    throw new Error(`OPCOM HTTP ${res.status} pentru ${isoDate}`);
  }
  const csvText = await res.text();
  const parsed = parseOpcomPzuCsv(csvText, isoDate);
  if (parsed.intervals.length === 0) {
    return { isoDate, written: 0, hash: null, published: false };
  }

  const hash = crypto.createHash('sha256').update(csvText).digest('hex');
  if (storeSnapshot) {
    saveRawSnapshot(db, {
      source: `opcom-pzu-${isoDate}`,
      sourceUrl: url,
      contentHash: hash,
      httpStatus: res.status,
      payload: csvText,
    });
  }

  const fxEurRon = Number(getMeta(db, 'fx_eur_ron', '5.3487'));
  const upsertPrice = db.prepare(`
    INSERT INTO market_price (ts, delivery_date, market, interval_index, price_ron_mwh, price_eur_mwh, volume_mw, buy_volume_mw, sell_volume_mw, source, fetched_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPCOM', ?)
    ON CONFLICT(ts, market) DO UPDATE SET
      price_ron_mwh = excluded.price_ron_mwh,
      price_eur_mwh = excluded.price_eur_mwh,
      volume_mw = excluded.volume_mw,
      buy_volume_mw = excluded.buy_volume_mw,
      sell_volume_mw = excluded.sell_volume_mw,
      fetched_at = excluded.fetched_at
  `);

  const nowIso = new Date().toISOString();
  const pt15m = parsed.intervals.filter((r) => r.resolution === 'PT15M');
  const pt60m = pt15m.length >= 24 ? aggregateHourlyFromPt15m(pt15m) : parsed.intervals;

  let written = 0;
  for (const row of pt15m) {
    upsertPrice.run(
      row.ts,
      row.delivery_date,
      'OPCOM_PZU_PT15M',
      row.interval_index,
      row.price_ron_mwh,
      ronToEur(row.price_ron_mwh, fxEurRon),
      row.volume_mw,
      row.buy_volume_mw,
      row.sell_volume_mw,
      nowIso,
    );
    written++;
  }
  for (const row of pt60m) {
    upsertPrice.run(
      row.ts,
      row.delivery_date,
      'OPCOM_PZU_PT60M',
      row.interval_index,
      row.price_ron_mwh,
      ronToEur(row.price_ron_mwh, fxEurRon),
      row.volume_mw,
      row.buy_volume_mw,
      row.sell_volume_mw,
      nowIso,
    );
    written++;
  }

  if (parsed.summary.base_ron_mwh !== null) {
    db.prepare(`
      INSERT INTO market_summary (delivery_date, market, base_ron_mwh, peak_ron_mwh, off_peak_ron_mwh, total_volume_mwh, storage_first2h_ron_mwh, storage_last2h_ron_mwh, source_url, fetched_at)
      VALUES (?, 'OPCOM_PZU', ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(delivery_date, market) DO UPDATE SET
        base_ron_mwh = excluded.base_ron_mwh,
        peak_ron_mwh = excluded.peak_ron_mwh,
        off_peak_ron_mwh = excluded.off_peak_ron_mwh,
        total_volume_mwh = excluded.total_volume_mwh,
        storage_first2h_ron_mwh = excluded.storage_first2h_ron_mwh,
        storage_last2h_ron_mwh = excluded.storage_last2h_ron_mwh,
        fetched_at = excluded.fetched_at
    `).run(
      parsed.deliveryDate,
      parsed.summary.base_ron_mwh,
      parsed.summary.peak_ron_mwh ?? parsed.summary.base_ron_mwh,
      parsed.summary.off_peak_ron_mwh ?? parsed.summary.base_ron_mwh,
      parsed.summary.total_volume_mwh ?? 0,
      parsed.summary.storage_first2h_ron_mwh,
      parsed.summary.storage_last2h_ron_mwh,
      url,
      nowIso,
    );
  }

  return { isoDate: parsed.deliveryDate, written, hash, published: true };
}

export async function runOpcomPzuCollector(db, { backfillDays = 6 } = {}) {
  const t0 = performance.now();
  let totalWritten = 0;
  let latestHash = null;
  const errors = [];

  // Verificăm azi, mâine (dacă a fost publicat după 13:45 EET) și zilele anterioare care nu sunt încă în DB
  const offsets = [0, 1];
  for (let i = 1; i <= backfillDays; i++) offsets.push(-i);

  for (const offset of offsets) {
    const isoDate = getBucharestIsoDate(offset);
    if (offset < -1) {
      const existing = db
        .prepare("SELECT COUNT(*) AS cnt FROM market_price WHERE delivery_date = ? AND market = 'OPCOM_PZU_PT15M'")
        .get(isoDate);
      if (existing.cnt >= 92) continue; // deja arhivat complet
    }
    try {
      const res = await fetchOpcomDay(db, isoDate, { storeSnapshot: offset >= -1 });
      totalWritten += res.written;
      if (offset === 0 && res.hash) latestHash = res.hash;
    } catch (err) {
      if (offset <= 0) errors.push(`${isoDate}: ${err.message}`);
    }
  }

  const latencyMs = performance.now() - t0;
  const hasToday = db
    .prepare("SELECT COUNT(*) AS cnt FROM market_price WHERE delivery_date = ? AND market = 'OPCOM_PZU_PT15M'")
    .get(getBucharestIsoDate(0)).cnt > 0;

  recordCollectorRun(db, {
    collectorName: 'opcom-pzu',
    status: hasToday ? (errors.length ? 'degraded' : 'ok') : 'error',
    latencyMs,
    recordsWritten: totalWritten,
    lastHash: latestHash,
    errorMessage: errors.length ? errors.join('; ') : null,
  });

  return { ok: hasToday, written: totalWritten, hash: latestHash, errors };
}
