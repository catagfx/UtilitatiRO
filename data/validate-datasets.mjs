#!/usr/bin/env node
/**
 * Script de validare a seturilor de date curatoriate (apă ANRSC + oferte electricitate/gaze).
 * Verifică structura, intervalele numerice, URL-urile oficiale, datele de aprobare
 * și corespondența județelor cu GeoJSON-ul oficial al României.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const errors = [];

const geojson = JSON.parse(fs.readFileSync(path.join(__dirname, 'romania-counties.geojson'), 'utf8'));
const validCounties = new Set(geojson.features.map((f) => f.properties.name));

// 1. Validare tarife apă-canal
const water = JSON.parse(fs.readFileSync(path.join(__dirname, 'water-tariffs.json'), 'utf8'));
if (typeof water.vat_rate !== 'number' || water.vat_rate < 0 || water.vat_rate > 0.3) {
  errors.push(`water-tariffs.json: vat_rate invalid (${water.vat_rate})`);
}
const seenWaterIds = new Set();
const seenCounties = new Set();
for (const op of water.operators ?? []) {
  if (!op.id || seenWaterIds.has(op.id)) errors.push(`water-tariffs.json: id lipsă sau duplicat (${op.id})`);
  seenWaterIds.add(op.id);
  if (typeof op.water_no_vat !== 'number' || op.water_no_vat <= 1 || op.water_no_vat > 40) {
    errors.push(`water-tariffs.json[${op.id}]: water_no_vat în afara intervalului plauzibil (${op.water_no_vat})`);
  }
  if (typeof op.sewerage_no_vat !== 'number' || op.sewerage_no_vat <= 1 || op.sewerage_no_vat > 40) {
    errors.push(`water-tariffs.json[${op.id}]: sewerage_no_vat în afara intervalului plauzibil (${op.sewerage_no_vat})`);
  }
  if (!op.source_url?.startsWith('https://')) {
    errors.push(`water-tariffs.json[${op.id}]: source_url trebuie să fie HTTPS`);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(op.effective_from ?? '')) {
    errors.push(`water-tariffs.json[${op.id}]: effective_from invalid (${op.effective_from})`);
  }
  for (const county of op.counties ?? []) {
    if (!validCounties.has(county)) {
      errors.push(`water-tariffs.json[${op.id}]: județ necunoscut în GeoJSON (${county})`);
    }
    seenCounties.add(county);
  }
}

// 2. Validare oferte energie electrică & gaze
const offersDoc = JSON.parse(fs.readFileSync(path.join(__dirname, 'energy-offers.json'), 'utf8'));
const providerIds = new Set((offersDoc.providers ?? []).map((p) => p.id));
if ((offersDoc.distribution_zones ?? []).length !== 8) {
  errors.push(`energy-offers.json: așteptate 8 zone de distribuție, găsite ${offersDoc.distribution_zones?.length}`);
}
for (const o of offersDoc.offers ?? []) {
  if (!providerIds.has(o.provider_id)) {
    errors.push(`energy-offers.json[${o.id}]: provider_id necunoscut (${o.provider_id})`);
  }
  if (!['electricitate', 'gaze'].includes(o.utility_type)) {
    errors.push(`energy-offers.json[${o.id}]: utility_type invalid (${o.utility_type})`);
  }
  if (!['casnic', 'noncasnic'].includes(o.client_type)) {
    errors.push(`energy-offers.json[${o.id}]: client_type invalid (${o.client_type})`);
  }
  if (typeof o.active_energy_no_vat !== 'number' || o.active_energy_no_vat <= 0.05 || o.active_energy_no_vat > 5) {
    errors.push(`energy-offers.json[${o.id}]: active_energy_no_vat implauzibil (${o.active_energy_no_vat})`);
  }
  if (!o.source_url?.startsWith('https://')) {
    errors.push(`energy-offers.json[${o.id}]: source_url trebuie să fie HTTPS`);
  }
}

if (errors.length > 0) {
  console.error('❌ Validarea a eșuat cu următoarele erori:');
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

console.log(
  `✅ Seturi de date validate cu succes: ${water.operators.length} operatori apă (${seenCounties.size}/${validCounties.size} județe acoperite direct), ${offersDoc.offers.length} oferte energie/gaze (${offersDoc.providers.length} furnizori, ${offersDoc.distribution_zones.length} zone de distribuție).`,
);
