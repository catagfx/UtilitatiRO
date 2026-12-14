/**
 * Collector live Transelectrica SEN (Sistemul Energetic Național).
 * Interoghează endpoint-ul public JSON https://www.transelectrica.ro/sen-filter
 * actualizat la ~10-20 secunde direct din telemetria Dispeceratului Energetic Național.
 */
import crypto from 'node:crypto';
import { recordCollectorRun, saveRawSnapshot } from '../db.mjs';

export const TRANSELECTRICA_SEN_URL = 'https://www.transelectrica.ro/sen-filter';

// Mapare oficială MNEMONICS din scriptul public SENOperareHarta-portlet al Transelectrica
const CROSS_BORDER_LINES = {
  Bulgaria: ['VARN', 'DOBR', 'KOZL1', 'KOZL2', 'BALT', 'UCRS'],
  Ungaria: ['SAND', 'BEKE1', 'BEKE2'],
  Moldova: ['VULC', 'COSE', 'UNGE', 'CIOA', 'GOTE'],
  Serbia: ['DJER', 'PANCEVO21', 'PANCEVO22', 'KUSJ', 'SIP_', 'KIKI'],
  Ucraina: ['MUKA', 'Cod1'],
};

/**
 * Parser pur pentru payload-ul JSON al Transelectrica `/sen-filter` (testat unitar).
 */
export function parseTranselectricaPayload(rawText) {
  const arr = JSON.parse(rawText);
  if (!Array.isArray(arr)) throw new Error('Payload Transelectrica invalid (nu este array)');

  const map = {};
  for (const item of arr) {
    if (item && typeof item === 'object') {
      const [k, v] = Object.entries(item)[0] ?? [];
      if (k !== undefined) map[k] = v;
    }
  }

  const num = (k) => {
    const v = Number(map[k]);
    return Number.isFinite(v) ? Math.round(v) : 0;
  };

  // Format Transelectrica: "26/12/15 0:18:41" -> "2026-12-15 00:18:41"
  const rawClock = String(map.row1_HARTASEN_DATA || '').replace(/\\\//g, '/').trim();
  let gridTimestamp = rawClock;
  const m = rawClock.match(/^(\d{2})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{1,2}):(\d{1,2})$/);
  if (m) {
    const [, yy, mo, dd, hh, mi, ss] = m;
    gridTimestamp = `20${yy}-${mo.padStart(2, '0')}-${dd.padStart(2, '0')} ${hh.padStart(2, '0')}:${mi.padStart(2, '0')}:${ss.padStart(2, '0')}`;
  }

  const crossBorder = {};
  for (const [country, keys] of Object.entries(CROSS_BORDER_LINES)) {
    crossBorder[country] = keys.reduce((sum, key) => sum + num(key), 0);
  }

  return {
    ts: new Date().toISOString(),
    grid_timestamp: gridTimestamp,
    consumption_mw: num('CONS'),
    production_mw: num('PROD'),
    balance_mw: num('SOLD'), // (-) export / (+) import
    nuclear_mw: num('NUCL'),
    gas_mw: num('GAZE'),
    hydro_mw: num('APE'),
    wind_mw: num('EOLIAN'),
    coal_mw: num('CARB'),
    solar_mw: num('FOTO'),
    biomass_mw: num('BMASA'),
    storage_mw: num('ISPOZ'),
    cross_border: crossBorder,
  };
}

export async function runTranselectricaCollector(db) {
  const t0 = performance.now();
  try {
    const res = await fetch(TRANSELECTRICA_SEN_URL, {
      headers: { 'User-Agent': 'UtilitatiRO-Observatory/0.1 (+public-data)' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Transelectrica HTTP ${res.status}`);

    const rawText = await res.text();
    const parsed = parseTranselectricaPayload(rawText);
    const hash = crypto.createHash('sha256').update(rawText).digest('hex');

    // Salvăm snapshot brut doar când se schimbă timestamp-ul de telemetrie
    saveRawSnapshot(db, {
      source: 'transelectrica-sen',
      sourceUrl: TRANSELECTRICA_SEN_URL,
      contentHash: hash,
      httpStatus: res.status,
      payload: rawText,
    });

    db.prepare(`
      INSERT INTO sen_telemetry (
        ts, grid_timestamp, consumption_mw, production_mw, balance_mw,
        nuclear_mw, gas_mw, hydro_mw, wind_mw, coal_mw, solar_mw, biomass_mw, storage_mw,
        cross_border_json, fetched_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      parsed.ts,
      parsed.grid_timestamp,
      parsed.consumption_mw,
      parsed.production_mw,
      parsed.balance_mw,
      parsed.nuclear_mw,
      parsed.gas_mw,
      parsed.hydro_mw,
      parsed.wind_mw,
      parsed.coal_mw,
      parsed.solar_mw,
      parsed.biomass_mw,
      parsed.storage_mw,
      JSON.stringify(parsed.cross_border),
      parsed.ts,
    );

    // Păstrăm ultimele 500 puncte de telemetrie intraday în prototipul SQLite
    db.exec(`
      DELETE FROM sen_telemetry
      WHERE ts NOT IN (SELECT ts FROM sen_telemetry ORDER BY ts DESC LIMIT 500)
    `);

    const latencyMs = performance.now() - t0;
    recordCollectorRun(db, {
      collectorName: 'transelectrica-sen',
      status: 'ok',
      latencyMs,
      recordsWritten: 1,
      lastHash: hash,
    });

    return { ok: true, data: parsed, hash };
  } catch (err) {
    recordCollectorRun(db, {
      collectorName: 'transelectrica-sen',
      status: 'error',
      latencyMs: performance.now() - t0,
      recordsWritten: 0,
      errorMessage: err.message,
    });
    return { ok: false, error: err.message };
  }
}
