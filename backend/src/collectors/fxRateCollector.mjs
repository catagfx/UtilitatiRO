/**
 * Collector curs oficial EUR/RON (Frankfurter / BCE cu fallback BNR/cache DB).
 */
import crypto from 'node:crypto';
import { getMeta, recordCollectorRun, saveRawSnapshot, setMeta } from '../db.mjs';

const FX_URL = 'https://api.frankfurter.dev/v1/latest?base=EUR&symbols=RON';

export async function runFxRateCollector(db) {
  const t0 = performance.now();
  try {
    const res = await fetch(FX_URL, {
      headers: { 'User-Agent': 'UtilitatiRO-Observatory/0.1' },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) throw new Error(`FX HTTP ${res.status}`);
    const rawText = await res.text();
    const json = JSON.parse(rawText);
    const rate = Number(json?.rates?.RON);
    if (!Number.isFinite(rate) || rate < 3 || rate > 8) {
      throw new Error(`Curs EUR/RON invalid: ${rate}`);
    }

    const hash = crypto.createHash('sha256').update(rawText).digest('hex');
    saveRawSnapshot(db, {
      source: 'fx-eur-ron',
      sourceUrl: FX_URL,
      contentHash: hash,
      httpStatus: res.status,
      payload: rawText,
    });

    setMeta(db, 'fx_eur_ron', rate.toFixed(4));
    setMeta(db, 'fx_eur_ron_date', json.date || new Date().toISOString().slice(0, 10));

    recordCollectorRun(db, {
      collectorName: 'fx-eur-ron',
      status: 'ok',
      latencyMs: performance.now() - t0,
      recordsWritten: 1,
      lastHash: hash,
    });
    return { ok: true, rate, date: json.date };
  } catch (err) {
    const cached = Number(getMeta(db, 'fx_eur_ron', '5.3487'));
    setMeta(db, 'fx_eur_ron', cached.toFixed(4));
    recordCollectorRun(db, {
      collectorName: 'fx-eur-ron',
      status: 'degraded',
      latencyMs: performance.now() - t0,
      recordsWritten: 0,
      errorMessage: `${err.message} (folosit cache ${cached})`,
    });
    return { ok: false, rate: cached, error: err.message };
  }
}
