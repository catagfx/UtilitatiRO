/**
 * UtilitățiRO — API REST + SSE Live Stream + Scheduler Collectori.
 * Rulează cu zero dependențe externe (Node.js native HTTP + node:sqlite + fetch).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase, getMeta } from './db.mjs';
import { runCatalogSyncCollector } from './collectors/catalogSyncCollector.mjs';
import { runFxRateCollector } from './collectors/fxRateCollector.mjs';
import { getBucharestIsoDate, runOpcomPzuCollector } from './collectors/opcomPzuCollector.mjs';
import { runTranselectricaCollector } from './collectors/transelectricaCollector.mjs';
import { evaluateAlerts } from './services/alertEngine.mjs';
import { computeOfferEstimate, normalizeWaterOperator, ronPerMwhToRonPerKwh, ronToEur, round } from './services/normalizer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../../data');
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const STARTED_AT = Date.now();

const db = createDatabase();
const sseClients = new Set();

function loadJsonData(filename) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, filename), 'utf8'));
}

const romaniaGeoJsonText = fs.readFileSync(path.join(DATA_DIR, 'romania-counties.geojson'), 'utf8');

function getBucharestNowParts() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Bucharest',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t)?.value;
  const hour = Number(get('hour')) % 24;
  const minute = Number(get('minute'));
  return {
    isoDate: `${get('year')}-${get('month')}-${get('day')}`,
    hour,
    minute,
    interval15: hour * 4 + Math.floor(minute / 15) + 1,
    interval60: hour + 1,
  };
}

function broadcastSse(eventName, data) {
  const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function getLatestSenPayload() {
  const latest = db.prepare('SELECT * FROM sen_telemetry ORDER BY ts DESC LIMIT 1').get();
  const recent = db
    .prepare('SELECT ts, grid_timestamp, consumption_mw, production_mw, balance_mw, wind_mw, solar_mw, hydro_mw, nuclear_mw, gas_mw, coal_mw FROM sen_telemetry ORDER BY ts DESC LIMIT 60')
    .all()
    .reverse();

  if (!latest) return { latest: null, history: [] };
  return {
    latest: {
      ...latest,
      cross_border: JSON.parse(latest.cross_border_json || '{}'),
    },
    history: recent,
  };
}

function getPzuPayload(requestedDate, resolution = '15m') {
  const now = getBucharestNowParts();
  const availableDates = db
    .prepare("SELECT DISTINCT delivery_date FROM market_price WHERE market = 'OPCOM_PZU_PT15M' ORDER BY delivery_date DESC LIMIT 14")
    .all()
    .map((r) => r.delivery_date);

  const date = requestedDate && availableDates.includes(requestedDate)
    ? requestedDate
    : availableDates.includes(now.isoDate)
      ? now.isoDate
      : availableDates[0] || now.isoDate;

  const marketCode = resolution === '60m' ? 'OPCOM_PZU_PT60M' : 'OPCOM_PZU_PT15M';
  const fxEurRon = Number(getMeta(db, 'fx_eur_ron', '5.3487'));
  const fxDate = getMeta(db, 'fx_eur_ron_date', now.isoDate);

  const intervals = db
    .prepare('SELECT * FROM market_price WHERE delivery_date = ? AND market = ? ORDER BY interval_index ASC')
    .all(date, marketCode);

  const prevDateIdx = availableDates.indexOf(date) + 1;
  const prevDate = prevDateIdx > 0 && prevDateIdx < availableDates.length ? availableDates[prevDateIdx] : null;
  const prevIntervals = prevDate
    ? db
        .prepare('SELECT interval_index, price_ron_mwh, price_eur_mwh, volume_mw FROM market_price WHERE delivery_date = ? AND market = ? ORDER BY interval_index ASC')
        .all(prevDate, marketCode)
    : [];

  const summaryRow = db
    .prepare("SELECT * FROM market_summary WHERE delivery_date = ? AND market = 'OPCOM_PZU'")
    .get(date);
  const prevSummaryRow = prevDate
    ? db.prepare("SELECT * FROM market_summary WHERE delivery_date = ? AND market = 'OPCOM_PZU'").get(prevDate)
    : null;

  const currentIdx = resolution === '60m' ? now.interval60 : now.interval15;
  const isToday = date === now.isoDate;
  const currentPoint = isToday
    ? intervals.find((r) => r.interval_index === currentIdx) || intervals[intervals.length - 1] || null
    : intervals[0] || null;

  const prices = intervals.map((r) => r.price_ron_mwh);
  const baseAvg =
    summaryRow?.base_ron_mwh ??
    (prices.length ? round(prices.reduce((a, b) => a + b, 0) / prices.length, 2) : 0);
  const minPoint = intervals.reduce((best, cur) => (!best || cur.price_ron_mwh < best.price_ron_mwh ? cur : best), null);
  const maxPoint = intervals.reduce((best, cur) => (!best || cur.price_ron_mwh > best.price_ron_mwh ? cur : best), null);

  const currentPriceRonMwh = currentPoint?.price_ron_mwh ?? baseAvg;
  const deltaVsAvgPct = baseAvg > 0 ? round(((currentPriceRonMwh - baseAvg) / baseAvg) * 100, 1) : 0;
  const baseVsYesterdayPct =
    prevSummaryRow?.base_ron_mwh > 0
      ? round(((baseAvg - prevSummaryRow.base_ron_mwh) / prevSummaryRow.base_ron_mwh) * 100, 1)
      : null;

  const snapshot = db
    .prepare('SELECT id, content_hash, fetched_at, source_url FROM raw_snapshot WHERE source = ? ORDER BY id DESC LIMIT 1')
    .get(`opcom-pzu-${date}`);

  return {
    delivery_date: date,
    yesterday_date: prevDate,
    available_dates: availableDates,
    resolution: resolution === '60m' ? '60m' : '15m',
    is_today: isToday,
    current_interval_index: isToday ? currentIdx : null,
    bucharest_time: `${String(now.hour).padStart(2, '0')}:${String(now.minute).padStart(2, '0')}`,
    fx_eur_ron: fxEurRon,
    fx_date: fxDate,
    summary: {
      current_ron_mwh: currentPriceRonMwh,
      current_eur_mwh: ronToEur(currentPriceRonMwh, fxEurRon),
      current_ron_kwh: ronPerMwhToRonPerKwh(currentPriceRonMwh),
      delta_vs_daily_avg_pct: deltaVsAvgPct,
      base_ron_mwh: baseAvg,
      base_eur_mwh: ronToEur(baseAvg, fxEurRon),
      base_vs_yesterday_pct: baseVsYesterdayPct,
      peak_ron_mwh: summaryRow?.peak_ron_mwh ?? null,
      off_peak_ron_mwh: summaryRow?.off_peak_ron_mwh ?? null,
      total_volume_mwh: summaryRow?.total_volume_mwh ?? null,
      min_interval: minPoint
        ? { interval_index: minPoint.interval_index, ts: minPoint.ts, price_ron_mwh: minPoint.price_ron_mwh }
        : null,
      max_interval: maxPoint
        ? { interval_index: maxPoint.interval_index, ts: maxPoint.ts, price_ron_mwh: maxPoint.price_ron_mwh }
        : null,
    },
    source: {
      name: 'OPCOM PZU (CSV oficial PT15M)',
      url: snapshot?.source_url || `https://www.opcom.ro/rapoarte-pzu-raportPIP-export-csv/${Number(date.slice(8))}/${Number(date.slice(5, 7))}/${date.slice(0, 4)}/ro`,
      snapshot_id: snapshot?.id ?? null,
      content_hash: snapshot?.content_hash ?? null,
      fetched_at: snapshot?.fetched_at ?? intervals[0]?.fetched_at ?? null,
    },
    intervals,
    yesterday_intervals: prevIntervals,
  };
}

function getOffersPayload(params) {
  const doc = loadJsonData('energy-offers.json');
  const utility = params.get('utility') === 'gaze' ? 'gaze' : 'electricitate';
  const clientType = params.get('client_type') === 'noncasnic' ? 'noncasnic' : 'casnic';
  const pricingFilter = params.get('pricing_type') || 'all';
  const zoneId = params.get('zone') || 'deer-ts';
  const includeVat = params.get('include_vat') !== 'false';
  const defaultConsumption = utility === 'gaze' ? 1200 : 250;
  const consumption = Math.max(10, Math.min(50_000, Number(params.get('consumption')) || defaultConsumption));

  const zone = doc.distribution_zones.find((z) => z.id === zoneId) || doc.distribution_zones[0];

  const rows = db
    .prepare(`
      SELECT o.*, p.name AS provider_name, p.website_url AS provider_website
      FROM offer o
      JOIN provider p ON p.id = o.provider_id
      WHERE o.utility_type = ? AND o.client_type = ? AND o.is_current = 1
    `)
    .all(utility, clientType);

  const compStmt = db.prepare('SELECT * FROM price_component WHERE offer_id = ?');

  const computed = rows
    .filter((r) => pricingFilter === 'all' || r.pricing_type === pricingFilter)
    .map((r) => {
      const comps = compStmt.all(r.id);
      const activeEnergy = comps.find((c) => c.component_type === 'energie')?.value ?? 0;
      const dailySub = comps.find((c) => c.component_type === 'abonament')?.value ?? 0;
      const vatRate = comps.find((c) => c.component_type === 'tva')?.value ?? doc.vat_rate;

      const estimate = computeOfferEstimate({
        utilityType: utility,
        activeEnergyNoVat: activeEnergy,
        dailySubscriptionNoVat: dailySub,
        zone,
        monthlyKwh: consumption,
        vatRate,
        includeVat,
        gasProtectionCapWithVat: doc.gas_protection_cap_ron_kwh_with_vat,
        clientType,
      });

      const history = JSON.parse(r.history_json || '[]');

      return {
        id: r.id,
        provider_id: r.provider_id,
        provider_name: r.provider_name,
        provider_website: r.provider_website,
        utility_type: r.utility_type,
        name: r.name,
        client_type: r.client_type,
        pricing_type: r.pricing_type,
        contract_months: r.contract_months,
        valid_from: r.valid_from,
        valid_to: r.valid_to,
        source_url: r.source_url,
        approval_ref: r.approval_ref,
        notes: r.notes,
        content_hash: r.content_hash,
        version_no: r.version_no,
        fetched_at: r.fetched_at,
        history,
        estimate,
      };
    })
    .sort((a, b) => a.estimate.estimated_monthly_bill_ron - b.estimate.estimated_monthly_bill_ron);

  const cheapest = computed[0]?.estimate.estimated_monthly_bill_ron ?? 0;
  const offersWithDiff = computed.map((item, idx) => ({
    ...item,
    rank: idx + 1,
    diff_vs_cheapest_ron: round(item.estimate.estimated_monthly_bill_ron - cheapest, 2),
  }));

  return {
    utility,
    client_type: clientType,
    pricing_type: pricingFilter,
    consumption_kwh: consumption,
    include_vat: includeVat,
    vat_rate: doc.vat_rate,
    gas_protection_ref: doc.gas_protection_ref,
    gas_protection_cap_ron_kwh_with_vat: doc.gas_protection_cap_ron_kwh_with_vat,
    selected_zone: zone,
    distribution_zones: doc.distribution_zones,
    last_curated_at: doc.last_curated_at,
    offers: offersWithDiff,
  };
}

function getWaterPayload() {
  const doc = loadJsonData('water-tariffs.json');
  const operators = doc.operators
    .map((op) => normalizeWaterOperator(op, doc.vat_rate))
    .sort((a, b) => a.total_with_vat - b.total_with_vat);

  const byCounty = {};
  for (const op of operators) {
    for (const c of op.counties) {
      byCounty[c] = op;
    }
  }

  const avgTotalWithVat = round(
    operators.reduce((acc, o) => acc + o.total_with_vat, 0) / operators.length,
    2,
  );
  const avgTotalNoVat = round(
    operators.reduce((acc, o) => acc + o.total_no_vat, 0) / operators.length,
    2,
  );

  const snap = db
    .prepare("SELECT id, content_hash, fetched_at FROM raw_snapshot WHERE source = 'anrsc-water-tariffs' ORDER BY id DESC LIMIT 1")
    .get();

  return {
    vat_rate: doc.vat_rate,
    last_curated_at: doc.last_curated_at,
    methodology: doc.methodology,
    summary: {
      operator_count: operators.length,
      covered_counties: Object.keys(byCounty).length,
      total_counties: 42,
      avg_total_with_vat: avgTotalWithVat,
      avg_total_no_vat: avgTotalNoVat,
      cheapest: operators[0],
      most_expensive: operators[operators.length - 1],
    },
    snapshot: snap ?? null,
    operators,
    by_county: byCounty,
  };
}

function evaluateCurrentMetrics() {
  const pzu = getPzuPayload(null, '15m');
  const sen = getLatestSenPayload().latest;
  const metrics = {
    pzu_ron_mwh: pzu.summary.current_ron_mwh,
    pzu_eur_mwh: pzu.summary.current_eur_mwh,
    sen_balance_mw: sen?.balance_mw ?? null,
  };
  evaluateAlerts(db, metrics, (event) => {
    broadcastSse('alert_triggered', event);
  });
}

function getHealthPayload() {
  const collectors = db.prepare('SELECT * FROM collector_run ORDER BY collector_name ASC').all();
  const counts = {
    providers: db.prepare('SELECT COUNT(*) AS c FROM provider').get().c,
    offers: db.prepare('SELECT COUNT(*) AS c FROM offer').get().c,
    price_components: db.prepare('SELECT COUNT(*) AS c FROM price_component').get().c,
    market_prices: db.prepare('SELECT COUNT(*) AS c FROM market_price').get().c,
    sen_telemetry: db.prepare('SELECT COUNT(*) AS c FROM sen_telemetry').get().c,
    raw_snapshots: db.prepare('SELECT COUNT(*) AS c FROM raw_snapshot').get().c,
    alert_rules: db.prepare('SELECT COUNT(*) AS c FROM alert_rule').get().c,
    alert_events: db.prepare('SELECT COUNT(*) AS c FROM alert_event').get().c,
  };
  const hasError = collectors.some((c) => c.status === 'error');
  const hasDegraded = collectors.some((c) => c.status === 'degraded');

  return {
    status: hasError ? 'degraded' : hasDegraded ? 'degraded' : 'ok',
    uptime_seconds: Math.floor((Date.now() - STARTED_AT) / 1000),
    sse_clients: sseClients.size,
    fx_eur_ron: Number(getMeta(db, 'fx_eur_ron', '5.3487')),
    fx_date: getMeta(db, 'fx_eur_ron_date', null),
    database_engine: 'SQLite (prototip local, schema oglindă PostgreSQL+TimescaleDB)',
    counts,
    collectors,
    timestamp: new Date().toISOString(),
  };
}

function getOpenApiSpec() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'UtilitățiRO Public API',
      version: '0.1.0',
      description:
        'API REST + SSE pentru monitorizarea real-time a pieței angro de energie din România (OPCOM PZU, Transelectrica SEN), a ofertelor de electricitate/gaze și a tarifelor regionale ANRSC de apă-canal.',
    },
    servers: [{ url: `http://${HOST}:${PORT}` }],
    paths: {
      '/health': { get: { summary: 'Starea sistemului și a collectorilor' } },
      '/api/stream': { get: { summary: 'Flux live Server-Sent Events (SEN, PZU, alerte)' } },
      '/api/market/pzu': { get: { summary: 'Prețuri OPCOM PZU (PT15M / PT60M) și indicator acum vs. media zilei' } },
      '/api/market/pzu/history': { get: { summary: 'Istoric zilnic ROPEX_DAM Base / Peak / Off-Peak' } },
      '/api/grid/sen': { get: { summary: 'Telemetrie live Transelectrica SEN (mix + schimburi transfrontaliere)' } },
      '/api/offers': { get: { summary: 'Comparator normalizat oferte electricitate și gaze naturale' } },
      '/api/water': { get: { summary: 'Tarife curatoriate ANRSC apă potabilă și canalizare-epurare' } },
      '/api/water/geojson': { get: { summary: 'Poligoanele oficiale ale celor 42 județe (GeoJSON) pentru MapLibre' } },
      '/api/snapshots': { get: { summary: 'Jurnal audit raw_snapshot (SHA-256) și detectare schimbări' } },
      '/api/alerts': { get: { summary: 'Listare și creare reguli de alertă' }, post: { summary: 'Creează o regulă de alertă' } },
      '/api/collectors/{name}/run': { post: { summary: 'Declanșează manual un collector (opcom-pzu, transelectrica-sen, fx-eur-ron, catalog)' } },
    },
  };
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-cache',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 100_000) reject(new Error('Payload prea mare'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('JSON invalid'));
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`);
  const pathname = url.pathname;

  try {
    if (pathname === '/health' && req.method === 'GET') {
      return sendJson(res, 200, getHealthPayload());
    }

    if (pathname === '/api/openapi.json' && req.method === 'GET') {
      return sendJson(res, 200, getOpenApiSpec());
    }

    if (pathname === '/api/stream' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      });
      res.write(`event: connected\ndata: ${JSON.stringify({ connected_at: new Date().toISOString() })}\n\n`);
      const sen = getLatestSenPayload();
      if (sen.latest) {
        res.write(`event: sen_update\ndata: ${JSON.stringify(sen)}\n\n`);
      }
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    if (pathname === '/api/market/pzu' && req.method === 'GET') {
      const date = url.searchParams.get('date');
      const resolution = url.searchParams.get('resolution') || '15m';
      return sendJson(res, 200, getPzuPayload(date, resolution));
    }

    if (pathname === '/api/market/pzu/history' && req.method === 'GET') {
      const days = Math.min(30, Math.max(2, Number(url.searchParams.get('days')) || 7));
      const rows = db
        .prepare("SELECT * FROM market_summary WHERE market = 'OPCOM_PZU' ORDER BY delivery_date DESC LIMIT ?")
        .all(days)
        .reverse();
      return sendJson(res, 200, { days, fx_eur_ron: Number(getMeta(db, 'fx_eur_ron', '5.3487')), items: rows });
    }

    if (pathname === '/api/grid/sen' && req.method === 'GET') {
      return sendJson(res, 200, getLatestSenPayload());
    }

    if (pathname === '/api/offers' && req.method === 'GET') {
      return sendJson(res, 200, getOffersPayload(url.searchParams));
    }

    if (pathname === '/api/water' && req.method === 'GET') {
      return sendJson(res, 200, getWaterPayload());
    }

    if (pathname === '/api/water/geojson' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'application/geo+json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=3600',
      });
      res.end(romaniaGeoJsonText);
      return;
    }

    if (pathname === '/api/snapshots' && req.method === 'GET') {
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 25));
      const rows = db
        .prepare('SELECT id, source, source_url, fetched_at, content_hash, http_status, byte_size, changed FROM raw_snapshot ORDER BY id DESC LIMIT ?')
        .all(limit);
      return sendJson(res, 200, { items: rows });
    }

    const snapMatch = pathname.match(/^\/api\/snapshots\/(\d+)$/);
    if (snapMatch && req.method === 'GET') {
      const row = db.prepare('SELECT * FROM raw_snapshot WHERE id = ?').get(Number(snapMatch[1]));
      if (!row) return sendJson(res, 404, { error: 'Snapshot inexistent' });
      return sendJson(res, 200, row);
    }

    if (pathname === '/api/alerts' && req.method === 'GET') {
      const rules = db.prepare('SELECT * FROM alert_rule ORDER BY created_at DESC').all();
      const events = db
        .prepare(`
          SELECT e.*, r.name AS rule_name, r.channel, r.target
          FROM alert_event e
          JOIN alert_rule r ON r.id = e.rule_id
          ORDER BY e.id DESC LIMIT 40
        `)
        .all();
      return sendJson(res, 200, { rules, events });
    }

    if (pathname === '/api/alerts' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const { name, metric, operator, threshold, channel = 'in_app', target = 'Dashboard Live' } = body;
      if (!name || !metric || !operator || !Number.isFinite(Number(threshold))) {
        return sendJson(res, 400, { error: 'Câmpuri obligatorii lipsă: name, metric, operator, threshold' });
      }
      const id = `rule-${crypto.randomBytes(4).toString('hex')}`;
      db.prepare(`
        INSERT INTO alert_rule (id, name, metric, operator, threshold, channel, target, enabled)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1)
      `).run(id, String(name).trim(), metric, operator, Number(threshold), channel, String(target || '').trim());
      evaluateCurrentMetrics();
      const created = db.prepare('SELECT * FROM alert_rule WHERE id = ?').get(id);
      return sendJson(res, 201, created);
    }

    const alertToggleMatch = pathname.match(/^\/api\/alerts\/([^/]+)$/);
    if (alertToggleMatch && req.method === 'PATCH') {
      const id = decodeURIComponent(alertToggleMatch[1]);
      const body = await readJsonBody(req);
      if (typeof body.enabled === 'boolean') {
        db.prepare('UPDATE alert_rule SET enabled = ? WHERE id = ?').run(body.enabled ? 1 : 0, id);
      }
      const updated = db.prepare('SELECT * FROM alert_rule WHERE id = ?').get(id);
      if (!updated) return sendJson(res, 404, { error: 'Regulă inexistentă' });
      return sendJson(res, 200, updated);
    }

    if (alertToggleMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(alertToggleMatch[1]);
      db.prepare('DELETE FROM alert_rule WHERE id = ?').run(id);
      return sendJson(res, 200, { deleted: id });
    }

    const alertTestMatch = pathname.match(/^\/api\/alerts\/([^/]+)\/test$/);
    if (alertTestMatch && req.method === 'POST') {
      const id = decodeURIComponent(alertTestMatch[1]);
      const rule = db.prepare('SELECT * FROM alert_rule WHERE id = ?').get(id);
      if (!rule) return sendJson(res, 404, { error: 'Regulă inexistentă' });
      const msg = `[TEST ${rule.channel.toUpperCase()}] ${rule.name} — notificare simulată către ${rule.target || 'canal intern'}.`;
      const resInsert = db
        .prepare('INSERT INTO alert_event (rule_id, triggered_at, observed_value, message) VALUES (?, ?, ?, ?)')
        .run(rule.id, new Date().toISOString(), rule.threshold, msg);
      const event = {
        id: Number(resInsert.lastInsertRowid),
        rule_id: rule.id,
        rule_name: rule.name,
        channel: rule.channel,
        target: rule.target,
        triggered_at: new Date().toISOString(),
        observed_value: rule.threshold,
        message: msg,
      };
      broadcastSse('alert_triggered', event);
      return sendJson(res, 200, event);
    }

    const collectorMatch = pathname.match(/^\/api\/collectors\/([^/]+)\/run$/);
    if (collectorMatch && req.method === 'POST') {
      const name = decodeURIComponent(collectorMatch[1]);
      let result;
      if (name === 'opcom-pzu') {
        result = await runOpcomPzuCollector(db, { backfillDays: 6 });
        broadcastSse('pzu_update', getPzuPayload(null, '15m'));
      } else if (name === 'transelectrica-sen') {
        result = await runTranselectricaCollector(db);
        broadcastSse('sen_update', getLatestSenPayload());
      } else if (name === 'fx-eur-ron') {
        result = await runFxRateCollector(db);
      } else if (name === 'anre-offers-catalog' || name === 'anrsc-water-tariffs' || name === 'catalog') {
        result = runCatalogSyncCollector(db);
      } else {
        return sendJson(res, 404, { error: `Collector necunoscut: ${name}` });
      }
      evaluateCurrentMetrics();
      return sendJson(res, 200, { collector: name, result, health: getHealthPayload() });
    }

    // Serve built frontend static files in production mode (if frontend/dist exists)
    const distDir = path.resolve(__dirname, '../../frontend/dist');
    if (fs.existsSync(distDir) && req.method === 'GET' && !pathname.startsWith('/api/')) {
      const safeRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      let filePath = path.join(distDir, safeRel);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      const mimeTypes = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.png': 'image/png',
        '.json': 'application/json',
        '.geojson': 'application/geo+json',
      };
      res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    sendJson(res, 404, { error: 'Ruta nu a fost găsită', path: pathname });
  } catch (err) {
    console.error('[API ERROR]', pathname, err);
    sendJson(res, 500, { error: err.message || 'Eroare internă de server' });
  }
});

async function bootstrapCollectors() {
  console.log('[UtilitățiRO] Sincronizare catalog oferte & tarife apă...');
  runCatalogSyncCollector(db);

  console.log('[UtilitățiRO] Colectare curs oficial EUR/RON...');
  await runFxRateCollector(db);

  console.log('[UtilitățiRO] Colectare telemetrie live Transelectrica SEN...');
  const senRes = await runTranselectricaCollector(db);
  if (senRes.ok) {
    console.log(
      `  ✓ SEN live (${senRes.data.grid_timestamp}): Prod ${senRes.data.production_mw} MW | Consum ${senRes.data.consumption_mw} MW | Sold ${senRes.data.balance_mw} MW`,
    );
  }

  console.log('[UtilitățiRO] Colectare OPCOM PZU (azi + istoric 7 zile)...');
  const pzuRes = await runOpcomPzuCollector(db, { backfillDays: 6 });
  console.log(`  ✓ OPCOM PZU (${getBucharestIsoDate(0)}): ${pzuRes.written} intervale scrise`);

  evaluateCurrentMetrics();

  // Scheduler live:
  // 1) Transelectrica SEN la 20 secunde -> SSE push
  setInterval(async () => {
    const res = await runTranselectricaCollector(db);
    if (res.ok) {
      broadcastSse('sen_update', getLatestSenPayload());
      evaluateCurrentMetrics();
    }
  }, 20_000);

  // 2) OPCOM PZU la 15 minute -> SSE push
  setInterval(async () => {
    const res = await runOpcomPzuCollector(db, { backfillDays: 2 });
    if (res.ok) {
      broadcastSse('pzu_update', getPzuPayload(null, '15m'));
      evaluateCurrentMetrics();
    }
  }, 15 * 60_000);

  // 3) Curs EUR/RON la 6 ore
  setInterval(() => runFxRateCollector(db), 6 * 60 * 60_000);

  // 4) SSE heartbeat la 25s
  setInterval(() => {
    broadcastSse('heartbeat', { ts: new Date().toISOString(), sse_clients: sseClients.size });
  }, 25_000);
}

server.listen(PORT, HOST, () => {
  console.log(`⚡ UtilitățiRO API pornit pe http://${HOST}:${PORT}`);
  bootstrapCollectors().catch((err) => console.error('[Bootstrap Error]', err));
});
