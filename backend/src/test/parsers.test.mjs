import assert from 'node:assert/strict';
import test from 'node:test';
import { aggregateHourlyFromPt15m, parseOpcomPzuCsv } from '../collectors/opcomPzuCollector.mjs';
import { parseTranselectricaPayload } from '../collectors/transelectricaCollector.mjs';
import { computeOfferEstimate, normalizeWaterOperator } from '../services/normalizer.mjs';

// Snapshot real salvat de la OPCOM PZU (15/12/2026)
const SAMPLE_OPCOM_CSV = `"PIP si volum tranzactionat pentru ziua de livrare: 15/12/2026"

"","Pret mediu [lei/MWh]","Volum [MWh]","Rezolutie"
"ROPEX_DAM_Base (1-24)","1552.43","40387.8","PT15M"
"ROPEX_DAM_Peak (33-80)","1629.32","22547.0","PT15M"
"ROPEX_DAM_Off_Peak (1-32) & (81-96)","1475.53","17840.7","PT15M"
"ROPEX_DAM_Storage Lei/MWh","First 2h/Last2h","First 2h/Last2h","1480.66","1220.44","PT15M"

"Zona de tranzactionare","Interval","Pret de Inchidere a Pietei [lei/MWh]","Volum Tranzactionat [MW]","Volum Tranzactionat pe cumparare [MW]","Volum Tranzactionat pe vanzare [MW]","Rezolutie"
"Romania","1","1742.56","1094.0","1067.0","1094.0","PT15M"
"Romania","2","1352.09","1118.5","1023.1","1118.5","PT15M"
"Romania","3","1437.61","1158.5","993.9","1158.5","PT15M"
"Romania","4","1358.94","1209.9","978.8","1209.9","PT15M"
"Romania","5","1151.28","1256.5","911.9","1256.5","PT15M"
"Romania","6","1140.14","1291.3","873.1","1291.3","PT15M"
"Romania","7","1095.70","1332.9","848.8","1332.9","PT15M"
"Romania","8","1044.18","1389.1","844.5","1389.1","PT15M"`;

// Snapshot real salvat de la Transelectrica (/sen-filter)
const SAMPLE_TRANSELECTRICA_JSON = JSON.stringify([
  { row1_HARTASEN_DATA: '26/12/15 0:18:41' },
  { CONS: '6544' },
  { PROD: '6878' },
  { SOLD: '-334' },
  { NUCL: '1335' },
  { GAZE: '2245' },
  { APE: '1249' },
  { EOLIAN: '1165' },
  { CARB: '639' },
  { FOTO: '-15' },
  { BMASA: '72' },
  { ISPOZ: '186' },
  { VARN: '-412' },
  { DOBR: '-416' },
  { KOZL2: '-163' },
  { SAND: '221' },
  { BEKE1: '312' },
  { VULC: '-409' },
  { CIOA: '-3' },
  { DJER: '-96' },
  { MUKA: '656' },
]);

test('parseOpcomPzuCsv extrage corect ROPEX_DAM și intervalele PT15M', () => {
  const parsed = parseOpcomPzuCsv(SAMPLE_OPCOM_CSV, '2026-12-15');
  assert.equal(parsed.deliveryDate, '2026-12-15');
  assert.equal(parsed.summary.base_ron_mwh, 1552.43);
  assert.equal(parsed.summary.peak_ron_mwh, 1629.32);
  assert.equal(parsed.summary.off_peak_ron_mwh, 1475.53);
  assert.equal(parsed.summary.total_volume_mwh, 40387.8);
  assert.equal(parsed.intervals.length, 8);
  assert.equal(parsed.intervals[0].ts, '2026-12-15T00:00:00');
  assert.equal(parsed.intervals[0].price_ron_mwh, 1742.56);
  assert.equal(parsed.intervals[4].ts, '2026-12-15T01:00:00');

  const hourly = aggregateHourlyFromPt15m(parsed.intervals);
  assert.equal(hourly.length, 2);
  assert.equal(hourly[0].price_ron_mwh, 1472.8);
  assert.equal(hourly[1].price_ron_mwh, 1107.83);
});

test('parseTranselectricaPayload extrage mixul SEN și fluxurile transfrontaliere', () => {
  const sen = parseTranselectricaPayload(SAMPLE_TRANSELECTRICA_JSON);
  assert.equal(sen.grid_timestamp, '2026-12-15 00:18:41');
  assert.equal(sen.consumption_mw, 6544);
  assert.equal(sen.production_mw, 6878);
  assert.equal(sen.balance_mw, -334);
  assert.equal(sen.nuclear_mw, 1335);
  assert.equal(sen.cross_border.Bulgaria, -991);
  assert.equal(sen.cross_border.Ungaria, 533);
  assert.equal(sen.cross_border.Moldova, -412);
  assert.equal(sen.cross_border.Serbia, -96);
  assert.equal(sen.cross_border.Ucraina, 656);
});

test('computeOfferEstimate separă explicit TVA 21%, distribuția și abonamentul', () => {
  const zone = {
    electricity_dist_no_vat: 0.279,
    electricity_transport_taxes_no_vat: 0.148,
    gas_dist_no_vat: 0.0595,
    gas_transport_no_vat: 0.0155,
  };

  const withVat = computeOfferEstimate({
    utilityType: 'electricitate',
    activeEnergyNoVat: 0.595,
    dailySubscriptionNoVat: 0,
    zone,
    monthlyKwh: 200,
    vatRate: 0.21,
    includeVat: true,
  });

  const withoutVat = computeOfferEstimate({
    utilityType: 'electricitate',
    activeEnergyNoVat: 0.595,
    dailySubscriptionNoVat: 0,
    zone,
    monthlyKwh: 200,
    vatRate: 0.21,
    includeVat: false,
  });

  assert.equal(withVat.components_ron_kwh_no_vat.total_fara_abonament, 1.022);
  assert.equal(withoutVat.estimated_monthly_bill_ron, 204.4);
  assert.equal(withVat.estimated_monthly_bill_ron, 247.32);

  // Gaze naturale casnic cu plafon legal OUG 12/2026
  const gasCapped = computeOfferEstimate({
    utilityType: 'gaze',
    activeEnergyNoVat: 0.345,
    dailySubscriptionNoVat: 0,
    zone,
    monthlyKwh: 1000,
    vatRate: 0.21,
    includeVat: true,
    gasProtectionCapWithVat: 0.31,
    clientType: 'casnic',
  });
  assert.equal(gasCapped.gas_cap_applied, true);
  assert.equal(gasCapped.estimated_monthly_bill_ron, 310);
  assert.ok(gasCapped.gas_cap_savings_ron > 150);
});

test('normalizeWaterOperator aplică TVA 11% pentru apă-canal', () => {
  const normalized = normalizeWaterOperator(
    {
      id: 'compania-apa-brasov',
      water_no_vat: 8.65,
      sewerage_no_vat: 6.69,
      history: [
        { effective_from: '2025-01-01', water_no_vat: 7.42, sewerage_no_vat: 5.88 },
        { effective_from: '2026-01-01', water_no_vat: 8.65, sewerage_no_vat: 6.69 },
      ],
    },
    0.11,
  );
  assert.equal(normalized.water_with_vat, 9.6);
  assert.equal(normalized.sewerage_with_vat, 7.43);
  assert.equal(normalized.total_no_vat, 15.34);
  assert.equal(normalized.total_with_vat, 17.03);
  assert.equal(normalized.yoy_change_pct, 15.3);
});
