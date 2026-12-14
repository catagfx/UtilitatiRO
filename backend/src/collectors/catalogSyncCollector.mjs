/**
 * Collector & Normalizer pentru catalogul de oferte electricitate/gaze și tarifele curatoriate apă-canal.
 * Calculează hash SHA-256 pe fiecare fișier și pe fiecare ofertă pentru detectarea modificărilor
 * și populează tabelele `provider`, `offer`, `price_component` și `raw_snapshot`.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordCollectorRun, saveRawSnapshot } from '../db.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../../../data');

export function runCatalogSyncCollector(db) {
  const t0 = performance.now();
  try {
    const energyRaw = fs.readFileSync(path.join(DATA_DIR, 'energy-offers.json'), 'utf8');
    const waterRaw = fs.readFileSync(path.join(DATA_DIR, 'water-tariffs.json'), 'utf8');

    const energyDoc = JSON.parse(energyRaw);
    const waterDoc = JSON.parse(waterRaw);

    const energyHash = crypto.createHash('sha256').update(energyRaw).digest('hex');
    const waterHash = crypto.createHash('sha256').update(waterRaw).digest('hex');

    saveRawSnapshot(db, {
      source: 'anre-offers-catalog',
      sourceUrl: 'https://posf.ro/comparator',
      contentHash: energyHash,
      httpStatus: 200,
      payload: energyRaw,
    });

    saveRawSnapshot(db, {
      source: 'anrsc-water-tariffs',
      sourceUrl: 'https://www.anrsc.ro/tarife/',
      contentHash: waterHash,
      httpStatus: 200,
      payload: waterRaw,
    });

    const upsertProvider = db.prepare(`
      INSERT INTO provider (id, name, utility_type, region, counties_json, website_url, is_active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        region = excluded.region,
        counties_json = excluded.counties_json,
        website_url = excluded.website_url
    `);

    const upsertOffer = db.prepare(`
      INSERT INTO offer (
        id, provider_id, utility_type, name, client_type, pricing_type, contract_months,
        valid_from, valid_to, source_url, approval_ref, notes, history_json, content_hash, version_no, is_current, fetched_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        pricing_type = excluded.pricing_type,
        valid_from = excluded.valid_from,
        valid_to = excluded.valid_to,
        source_url = excluded.source_url,
        approval_ref = excluded.approval_ref,
        notes = excluded.notes,
        history_json = excluded.history_json,
        version_no = CASE WHEN offer.content_hash != excluded.content_hash THEN offer.version_no + 1 ELSE offer.version_no END,
        content_hash = excluded.content_hash,
        fetched_at = excluded.fetched_at
    `);

    const deleteComponents = db.prepare('DELETE FROM price_component WHERE offer_id = ?');
    const insertComponent = db.prepare(`
      INSERT INTO price_component (offer_id, component_type, value, unit, distribution_zone, includes_vat)
      VALUES (?, ?, ?, ?, ?, 0)
    `);

    const nowIso = new Date().toISOString();
    let written = 0;

    // 1. Furnizori și oferte energie electrică / gaze
    for (const p of energyDoc.providers) {
      upsertProvider.run(p.id, p.name, p.utility_type, p.region, '[]', p.website_url);
      written++;
    }

    for (const o of energyDoc.offers) {
      const offerHash = crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex');
      upsertOffer.run(
        o.id,
        o.provider_id,
        o.utility_type,
        o.name,
        o.client_type,
        o.pricing_type,
        o.contract_months,
        o.valid_from,
        o.valid_to,
        o.source_url,
        o.utility_type === 'gaze' ? energyDoc.gas_protection_ref : 'Comparator ANRE / POSF',
        o.notes,
        JSON.stringify(o.history ?? []),
        offerHash,
        nowIso,
      );
      deleteComponents.run(o.id);
      insertComponent.run(o.id, 'energie', o.active_energy_no_vat, 'RON/kWh', null);
      if (o.daily_subscription_no_vat > 0) {
        insertComponent.run(o.id, 'abonament', o.daily_subscription_no_vat, 'RON/zi', null);
      }
      insertComponent.run(o.id, 'tva', energyDoc.vat_rate, 'ratio', null);
      written++;
    }

    // 2. Operatori și tarife curatoriate apă-canal
    for (const w of waterDoc.operators) {
      upsertProvider.run(w.id, w.name, 'apa', w.region, JSON.stringify(w.counties), w.source_url);
      const wOfferId = `water-${w.id}`;
      const wHash = crypto.createHash('sha256').update(JSON.stringify(w)).digest('hex');
      upsertOffer.run(
        wOfferId,
        w.id,
        'apa',
        `Tarif reglementat apă-canal (${w.city})`,
        'casnic',
        'reglementat',
        null,
        w.effective_from,
        null,
        w.source_url,
        w.approval_ref,
        `Aria deservită: ${w.counties.join(', ')}`,
        JSON.stringify(w.history ?? []),
        wHash,
        nowIso,
      );
      deleteComponents.run(wOfferId);
      insertComponent.run(wOfferId, 'apa_potabila', w.water_no_vat, 'RON/m3', w.region);
      insertComponent.run(wOfferId, 'canalizare_epurare', w.sewerage_no_vat, 'RON/m3', w.region);
      insertComponent.run(wOfferId, 'tva', waterDoc.vat_rate, 'ratio', w.region);
      written++;
    }

    const latencyMs = performance.now() - t0;
    recordCollectorRun(db, {
      collectorName: 'anre-offers-catalog',
      status: 'ok',
      latencyMs,
      recordsWritten: energyDoc.offers.length,
      lastHash: energyHash,
    });
    recordCollectorRun(db, {
      collectorName: 'anrsc-water-tariffs',
      status: 'ok',
      latencyMs,
      recordsWritten: waterDoc.operators.length,
      lastHash: waterHash,
    });

    return { ok: true, written, energyHash, waterHash };
  } catch (err) {
    recordCollectorRun(db, {
      collectorName: 'anre-offers-catalog',
      status: 'error',
      latencyMs: performance.now() - t0,
      recordsWritten: 0,
      errorMessage: err.message,
    });
    return { ok: false, error: err.message };
  }
}
