/**
 * Bază de date locală SQLite (node:sqlite) care oglindește exact modelul de date
 * nucleu pentru TimescaleDB (db/init-timescale.sql):
 *   provider, offer, price_component, market_price, raw_snapshot
 *   + sen_telemetry, alert_rule, alert_event, collector_run, app_meta
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_DIR = path.resolve(__dirname, '../.data');
const DB_PATH = process.env.SQLITE_PATH || path.join(DB_DIR, 'utilitati_ro.sqlite');

export function createDatabase(dbPath = DB_PATH) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS provider (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      utility_type TEXT NOT NULL CHECK (utility_type IN ('electricitate', 'gaze', 'apa')),
      region TEXT NOT NULL,
      counties_json TEXT NOT NULL DEFAULT '[]',
      website_url TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS offer (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL REFERENCES provider(id) ON DELETE CASCADE,
      utility_type TEXT NOT NULL CHECK (utility_type IN ('electricitate', 'gaze', 'apa')),
      name TEXT NOT NULL,
      client_type TEXT NOT NULL CHECK (client_type IN ('casnic', 'noncasnic')),
      pricing_type TEXT NOT NULL CHECK (pricing_type IN ('fix', 'variabil', 'reglementat')),
      contract_months INTEGER,
      valid_from TEXT NOT NULL,
      valid_to TEXT,
      source_url TEXT NOT NULL,
      approval_ref TEXT,
      notes TEXT,
      history_json TEXT NOT NULL DEFAULT '[]',
      content_hash TEXT NOT NULL,
      version_no INTEGER NOT NULL DEFAULT 1,
      is_current INTEGER NOT NULL DEFAULT 1,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS price_component (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      offer_id TEXT NOT NULL REFERENCES offer(id) ON DELETE CASCADE,
      component_type TEXT NOT NULL CHECK (
        component_type IN ('energie', 'distributie', 'transport_taxe', 'abonament', 'apa_potabila', 'canalizare_epurare', 'tva')
      ),
      value REAL NOT NULL,
      unit TEXT NOT NULL,
      distribution_zone TEXT,
      includes_vat INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_price_component_offer ON price_component(offer_id);

    CREATE TABLE IF NOT EXISTS market_price (
      ts TEXT NOT NULL,
      delivery_date TEXT NOT NULL,
      market TEXT NOT NULL,
      interval_index INTEGER NOT NULL,
      price_ron_mwh REAL NOT NULL,
      price_eur_mwh REAL,
      volume_mw REAL,
      buy_volume_mw REAL,
      sell_volume_mw REAL,
      source TEXT NOT NULL,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (ts, market)
    );

    CREATE INDEX IF NOT EXISTS idx_market_price_date ON market_price(market, delivery_date, interval_index);

    CREATE TABLE IF NOT EXISTS market_summary (
      delivery_date TEXT NOT NULL,
      market TEXT NOT NULL,
      base_ron_mwh REAL NOT NULL,
      peak_ron_mwh REAL NOT NULL,
      off_peak_ron_mwh REAL NOT NULL,
      total_volume_mwh REAL NOT NULL,
      storage_first2h_ron_mwh REAL,
      storage_last2h_ron_mwh REAL,
      source_url TEXT NOT NULL,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (delivery_date, market)
    );

    CREATE TABLE IF NOT EXISTS raw_snapshot (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source TEXT NOT NULL,
      source_url TEXT NOT NULL,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
      content_hash TEXT NOT NULL,
      http_status INTEGER,
      byte_size INTEGER NOT NULL,
      changed INTEGER NOT NULL DEFAULT 0,
      payload TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_raw_snapshot_source ON raw_snapshot(source, id DESC);

    CREATE TABLE IF NOT EXISTS sen_telemetry (
      ts TEXT PRIMARY KEY,
      grid_timestamp TEXT NOT NULL,
      consumption_mw INTEGER NOT NULL,
      production_mw INTEGER NOT NULL,
      balance_mw INTEGER NOT NULL,
      nuclear_mw INTEGER NOT NULL,
      gas_mw INTEGER NOT NULL,
      hydro_mw INTEGER NOT NULL,
      wind_mw INTEGER NOT NULL,
      coal_mw INTEGER NOT NULL,
      solar_mw INTEGER NOT NULL,
      biomass_mw INTEGER NOT NULL,
      storage_mw INTEGER NOT NULL,
      cross_border_json TEXT NOT NULL,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS alert_rule (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      metric TEXT NOT NULL CHECK (metric IN ('pzu_ron_mwh', 'pzu_eur_mwh', 'elec_offer_ron_kwh', 'gas_offer_ron_kwh', 'sen_balance_mw')),
      operator TEXT NOT NULL CHECK (operator IN ('lt', 'lte', 'gt', 'gte')),
      threshold REAL NOT NULL,
      channel TEXT NOT NULL CHECK (channel IN ('in_app', 'email', 'telegram')),
      target TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS alert_event (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rule_id TEXT NOT NULL REFERENCES alert_rule(id) ON DELETE CASCADE,
      triggered_at TEXT NOT NULL DEFAULT (datetime('now')),
      observed_value REAL NOT NULL,
      message TEXT NOT NULL,
      acknowledged INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS collector_run (
      collector_name TEXT PRIMARY KEY,
      last_run_at TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('ok', 'degraded', 'error')),
      latency_ms INTEGER NOT NULL,
      records_written INTEGER NOT NULL DEFAULT 0,
      last_hash TEXT,
      error_message TEXT
    );

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  seedDefaultAlerts(db);
  return db;
}

function seedDefaultAlerts(db) {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM alert_rule').get();
  if (existing.cnt > 0) return;

  const insert = db.prepare(`
    INSERT INTO alert_rule (id, name, metric, operator, threshold, channel, target, enabled)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `);
  insert.run(
    'rule-pzu-low',
    'PZU ieftin sub 800 lei/MWh (fereastră de consum)',
    'pzu_ron_mwh',
    'lt',
    800,
    'in_app',
    'Dashboard Live',
  );
  insert.run(
    'rule-pzu-peak',
    'Vârf PZU peste 1.600 lei/MWh',
    'pzu_ron_mwh',
    'gt',
    1600,
    'telegram',
    '@utilitati_ro_alerts',
  );
  insert.run(
    'rule-sen-export',
    'România exportă net peste 250 MW în SEN',
    'sen_balance_mw',
    'lt',
    -250,
    'email',
    'alerte@utilitati-ro.local',
  );
}

export function saveRawSnapshot(db, { source, sourceUrl, contentHash, httpStatus, payload }) {
  const prev = db
    .prepare('SELECT content_hash FROM raw_snapshot WHERE source = ? ORDER BY id DESC LIMIT 1')
    .get(source);
  const changed = !prev || prev.content_hash !== contentHash ? 1 : 0;

  // Salvăm doar dacă s-a schimbat conținutul sau dacă e prima captură, pentru a evita umflarea inutilă a bazei.
  if (changed) {
    const truncated = payload.length > 180_000 ? payload.slice(0, 180_000) : payload;
    db.prepare(`
      INSERT INTO raw_snapshot (source, source_url, fetched_at, content_hash, http_status, byte_size, changed, payload)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?)
    `).run(source, sourceUrl, new Date().toISOString(), contentHash, httpStatus ?? 200, Buffer.byteLength(payload, 'utf8'), truncated);
  }
  return Boolean(changed);
}

export function recordCollectorRun(db, { collectorName, status, latencyMs, recordsWritten, lastHash, errorMessage = null }) {
  db.prepare(`
    INSERT INTO collector_run (collector_name, last_run_at, status, latency_ms, records_written, last_hash, error_message)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(collector_name) DO UPDATE SET
      last_run_at = excluded.last_run_at,
      status = excluded.status,
      latency_ms = excluded.latency_ms,
      records_written = excluded.records_written,
      last_hash = COALESCE(excluded.last_hash, collector_run.last_hash),
      error_message = excluded.error_message
  `).run(collectorName, new Date().toISOString(), status, Math.round(latencyMs), recordsWritten, lastHash ?? null, errorMessage);
}

export function getMeta(db, key, fallback = null) {
  const row = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function setMeta(db, key, value) {
  db.prepare(`
    INSERT INTO app_meta (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, String(value), new Date().toISOString());
}
