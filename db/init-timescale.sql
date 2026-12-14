-- =============================================================================
-- UtilitățiRO — Schema PostgreSQL + TimescaleDB (Producție)
-- Implementează modelul de date nucleu: provider, offer, price_component,
-- market_price (hypertable), raw_snapshot + telemetrie SEN și alerte.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS timescaledb;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Furnizori și operatori regionali (electricitate / gaze / apă)
CREATE TABLE IF NOT EXISTS provider (
    id              TEXT PRIMARY KEY,
    name            TEXT NOT NULL,
    utility_type    TEXT NOT NULL CHECK (utility_type IN ('electricitate', 'gaze', 'apa')),
    region          TEXT NOT NULL,
    counties_json   JSONB NOT NULL DEFAULT '[]'::jsonb,
    website_url     TEXT NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Oferte comerciale și tarife reglementate/curatoriate (versionate prin content_hash)
CREATE TABLE IF NOT EXISTS offer (
    id                  TEXT PRIMARY KEY,
    provider_id         TEXT NOT NULL REFERENCES provider(id) ON DELETE CASCADE,
    name                TEXT NOT NULL,
    client_type         TEXT NOT NULL CHECK (client_type IN ('casnic', 'noncasnic')),
    pricing_type        TEXT NOT NULL CHECK (pricing_type IN ('fix', 'variabil', 'reglementat')),
    contract_months     INTEGER,
    valid_from          DATE NOT NULL,
    valid_to            DATE,
    source_url          TEXT NOT NULL,
    approval_ref        TEXT,
    notes               TEXT,
    content_hash        TEXT NOT NULL,
    version_no          INTEGER NOT NULL DEFAULT 1,
    is_current          BOOLEAN NOT NULL DEFAULT TRUE,
    fetched_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_offer_provider_current ON offer (provider_id, is_current);
CREATE INDEX IF NOT EXISTS idx_offer_hash ON offer (content_hash);

-- 3. Componente de preț normalizate (energie / distribuție / transport_taxe / abonament / apa / canalizare / tva)
CREATE TABLE IF NOT EXISTS price_component (
    id              BIGSERIAL PRIMARY KEY,
    offer_id        TEXT NOT NULL REFERENCES offer(id) ON DELETE CASCADE,
    component_type  TEXT NOT NULL CHECK (
                        component_type IN (
                            'energie',
                            'distributie',
                            'transport_taxe',
                            'abonament',
                            'apa_potabila',
                            'canalizare_epurare',
                            'tva'
                        )
                    ),
    value           NUMERIC(14, 6) NOT NULL,
    unit            TEXT NOT NULL,
    distribution_zone TEXT,
    includes_vat    BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_price_component_offer ON price_component (offer_id);

-- 4. Prețuri piață angro (OPCOM PZU, ENTSO-E BZN RO, BRM/TTF) -> Hypertable TimescaleDB
CREATE TABLE IF NOT EXISTS market_price (
    ts              TIMESTAMPTZ NOT NULL,
    market          TEXT NOT NULL,             -- ex: 'OPCOM_PZU_PT15M', 'OPCOM_PZU_PT60M', 'ENTSOE_RO_EUR'
    interval_index  INTEGER,
    price_ron_mwh   NUMERIC(12, 4) NOT NULL,
    price_eur_mwh   NUMERIC(12, 4),
    volume_mw       NUMERIC(12, 3),
    buy_volume_mw   NUMERIC(12, 3),
    sell_volume_mw  NUMERIC(12, 3),
    source          TEXT NOT NULL,
    fetched_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (ts, market)
);

SELECT create_hypertable('market_price', 'ts', if_not_exists => TRUE);
CREATE INDEX IF NOT EXISTS idx_market_price_market_ts ON market_price (market, ts DESC);

-- 5. Snapshot-uri brute pentru auditabilitate, re-parsare și detectare schimbări (SHA-256)
CREATE TABLE IF NOT EXISTS raw_snapshot (
    id              BIGSERIAL PRIMARY KEY,
    source          TEXT NOT NULL,
    source_url      TEXT NOT NULL,
    fetched_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    content_hash    TEXT NOT NULL,
    http_status     INTEGER,
    byte_size       INTEGER NOT NULL,
    changed         BOOLEAN NOT NULL DEFAULT FALSE,
    payload         TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_raw_snapshot_source_time ON raw_snapshot (source, fetched_at DESC);

-- 6. Telemetrie live Transelectrica SEN -> Hypertable TimescaleDB
CREATE TABLE IF NOT EXISTS sen_telemetry (
    ts              TIMESTAMPTZ NOT NULL PRIMARY KEY,
    consumption_mw  INTEGER NOT NULL,
    production_mw   INTEGER NOT NULL,
    balance_mw      INTEGER NOT NULL,
    nuclear_mw      INTEGER NOT NULL,
    gas_mw          INTEGER NOT NULL,
    hydro_mw        INTEGER NOT NULL,
    wind_mw         INTEGER NOT NULL,
    coal_mw         INTEGER NOT NULL,
    solar_mw        INTEGER NOT NULL,
    biomass_mw      INTEGER NOT NULL,
    storage_mw      INTEGER NOT NULL,
    cross_border    JSONB NOT NULL DEFAULT '{}'::jsonb,
    fetched_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

SELECT create_hypertable('sen_telemetry', 'ts', if_not_exists => TRUE);

-- 7. Reguli de alertă și evenimente declanșate
CREATE TABLE IF NOT EXISTS alert_rule (
    id              TEXT PRIMARY KEY,
    name            TEXT NOT NULL,
    metric          TEXT NOT NULL CHECK (metric IN ('pzu_ron_mwh', 'pzu_eur_mwh', 'elec_offer_ron_kwh', 'gas_offer_ron_kwh', 'sen_balance_mw')),
    operator        TEXT NOT NULL CHECK (operator IN ('lt', 'lte', 'gt', 'gte')),
    threshold       NUMERIC(12, 4) NOT NULL,
    channel         TEXT NOT NULL CHECK (channel IN ('in_app', 'email', 'telegram')),
    target          TEXT,
    enabled         BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS alert_event (
    id              BIGSERIAL PRIMARY KEY,
    rule_id         TEXT NOT NULL REFERENCES alert_rule(id) ON DELETE CASCADE,
    triggered_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    observed_value  NUMERIC(12, 4) NOT NULL,
    message         TEXT NOT NULL,
    acknowledged    BOOLEAN NOT NULL DEFAULT FALSE
);

-- 8. Stare collectori pentru /health și monitorizare operațională
CREATE TABLE IF NOT EXISTS collector_run (
    collector_name  TEXT PRIMARY KEY,
    last_run_at     TIMESTAMPTZ NOT NULL,
    status          TEXT NOT NULL CHECK (status IN ('ok', 'degraded', 'error')),
    latency_ms      INTEGER NOT NULL,
    records_written INTEGER NOT NULL DEFAULT 0,
    last_hash       TEXT,
    error_message   TEXT
);
