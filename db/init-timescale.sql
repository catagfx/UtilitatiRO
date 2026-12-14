-- =============================================================================
-- UtilitățiRO — Schema PostgreSQL 16 + TimescaleDB (Producție)
-- Model de date nucleu: provider, offer, price_component, market_price (hypertable),
-- raw_snapshot + market_summary, sen_telemetry (hypertable), alert_rule, alert_event,
-- collector_run, app_meta.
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
    utility_type        TEXT NOT NULL CHECK (utility_type IN ('electricitate', 'gaze', 'apa')),
    name                TEXT NOT NULL,
    client_type         TEXT NOT NULL CHECK (client_type IN ('casnic', 'noncasnic')),
    pricing_type        TEXT NOT NULL CHECK (pricing_type IN ('fix', 'variabil', 'reglementat')),
    contract_months     INTEGER,
    valid_from          TEXT NOT NULL,
    valid_to            TEXT,
    source_url          TEXT NOT NULL,
    approval_ref        TEXT,
    notes               TEXT,
    history_json        JSONB NOT NULL DEFAULT '[]'::jsonb,
    scrape_status       TEXT NOT NULL DEFAULT 'curated',
    content_hash        TEXT NOT NULL,
    version_no          INTEGER NOT NULL DEFAULT 1,
    is_current          BOOLEAN NOT NULL DEFAULT TRUE,
    fetched_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_offer_provider_current ON offer (provider_id, is_current);
CREATE INDEX IF NOT EXISTS idx_offer_utility_client ON offer (utility_type, client_type, is_current);

-- 3. Componente de preț normalizate
CREATE TABLE IF NOT EXISTS price_component (
    id                BIGSERIAL PRIMARY KEY,
    offer_id          TEXT NOT NULL REFERENCES offer(id) ON DELETE CASCADE,
    component_type    TEXT NOT NULL CHECK (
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
    value             DOUBLE PRECISION NOT NULL,
    unit              TEXT NOT NULL,
    distribution_zone TEXT,
    includes_vat      BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_price_component_offer ON price_component (offer_id);

-- 4. Prețuri piață angro (OPCOM PZU PT15M/PT60M, ENTSO-E BZN RO) -> Hypertable TimescaleDB
CREATE TABLE IF NOT EXISTS market_price (
    ts              TIMESTAMPTZ NOT NULL,
    delivery_date   TEXT NOT NULL,
    market          TEXT NOT NULL,
    interval_index  INTEGER NOT NULL,
    price_ron_mwh   DOUBLE PRECISION NOT NULL,
    price_eur_mwh   DOUBLE PRECISION,
    volume_mw       DOUBLE PRECISION,
    buy_volume_mw   DOUBLE PRECISION,
    sell_volume_mw  DOUBLE PRECISION,
    source          TEXT NOT NULL,
    fetched_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (ts, market)
);

SELECT create_hypertable('market_price', 'ts', if_not_exists => TRUE);
CREATE INDEX IF NOT EXISTS idx_market_price_lookup ON market_price (market, delivery_date, interval_index);

-- 4b. Indici zilnici ROPEX_DAM (Base / Peak / Off-Peak)
CREATE TABLE IF NOT EXISTS market_summary (
    delivery_date           TEXT NOT NULL,
    market                  TEXT NOT NULL,
    base_ron_mwh            DOUBLE PRECISION NOT NULL,
    peak_ron_mwh            DOUBLE PRECISION NOT NULL,
    off_peak_ron_mwh        DOUBLE PRECISION NOT NULL,
    total_volume_mwh        DOUBLE PRECISION NOT NULL,
    storage_first2h_ron_mwh DOUBLE PRECISION,
    storage_last2h_ron_mwh  DOUBLE PRECISION,
    source_url              TEXT NOT NULL,
    fetched_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (delivery_date, market)
);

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

CREATE INDEX IF NOT EXISTS idx_raw_snapshot_source_id ON raw_snapshot (source, id DESC);

-- 6. Telemetrie live Transelectrica SEN -> Hypertable TimescaleDB
CREATE TABLE IF NOT EXISTS sen_telemetry (
    ts              TIMESTAMPTZ NOT NULL PRIMARY KEY,
    grid_timestamp  TEXT NOT NULL,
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
    threshold       DOUBLE PRECISION NOT NULL,
    channel         TEXT NOT NULL CHECK (channel IN ('in_app', 'email', 'telegram')),
    target          TEXT,
    enabled         BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS alert_event (
    id              BIGSERIAL PRIMARY KEY,
    rule_id         TEXT NOT NULL REFERENCES alert_rule(id) ON DELETE CASCADE,
    triggered_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    observed_value  DOUBLE PRECISION NOT NULL,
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

-- 9. Metadate globale (curs FX, chei configurare)
CREATE TABLE IF NOT EXISTS app_meta (
    key         TEXT PRIMARY KEY,
    value       TEXT NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Reguli implicite de alertă
INSERT INTO alert_rule (id, name, metric, operator, threshold, channel, target, enabled)
VALUES
    ('rule-pzu-low', 'PZU ieftin sub 800 lei/MWh (fereastră de consum)', 'pzu_ron_mwh', 'lt', 800, 'in_app', 'Dashboard Live', TRUE),
    ('rule-pzu-peak', 'Vârf PZU peste 1.600 lei/MWh', 'pzu_ron_mwh', 'gt', 1600, 'telegram', '@utilitati_ro_alerts', TRUE),
    ('rule-sen-export', 'România exportă net peste 250 MW în SEN', 'sen_balance_mw', 'lt', -250, 'email', 'alerte@utilitati-ro.local', TRUE)
ON CONFLICT (id) DO NOTHING;
