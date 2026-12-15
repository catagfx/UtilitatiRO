using System.Text.Json;
using Npgsql;
using NpgsqlTypes;
using UtilitatiRo.Api.Models;

namespace UtilitatiRo.Api.Services;

public sealed class DbRepository(NpgsqlDataSource dataSource)
{
    public bool IsTimescaleActive { get; private set; }

    /// <summary>
    /// Creează idempotent toate tabelele pe orice PostgreSQL gol (Render, Neon, Supabase, Fly.io)
    /// și activează automat hypertables dacă extensia timescaledb este disponibilă.
    /// </summary>
    public async Task EnsureSchemaAsync(ILogger logger, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);

        const string baseSchemaSql = """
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

            CREATE TABLE IF NOT EXISTS price_component (
                id                BIGSERIAL PRIMARY KEY,
                offer_id          TEXT NOT NULL REFERENCES offer(id) ON DELETE CASCADE,
                component_type    TEXT NOT NULL CHECK (
                                      component_type IN (
                                          'energie', 'distributie', 'transport_taxe',
                                          'abonament', 'apa_potabila', 'canalizare_epurare', 'tva'
                                      )
                                  ),
                value             DOUBLE PRECISION NOT NULL,
                unit              TEXT NOT NULL,
                distribution_zone TEXT,
                includes_vat      BOOLEAN NOT NULL DEFAULT FALSE
            );
            CREATE INDEX IF NOT EXISTS idx_price_component_offer ON price_component (offer_id);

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
            CREATE INDEX IF NOT EXISTS idx_market_price_lookup ON market_price (market, delivery_date, interval_index);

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
            CREATE INDEX IF NOT EXISTS idx_sen_telemetry_ts_desc ON sen_telemetry (ts DESC);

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

            CREATE TABLE IF NOT EXISTS collector_run (
                collector_name  TEXT PRIMARY KEY,
                last_run_at     TIMESTAMPTZ NOT NULL,
                status          TEXT NOT NULL CHECK (status IN ('ok', 'degraded', 'error')),
                latency_ms      INTEGER NOT NULL,
                records_written INTEGER NOT NULL DEFAULT 0,
                last_hash       TEXT,
                error_message   TEXT
            );

            CREATE TABLE IF NOT EXISTS app_meta (
                key         TEXT PRIMARY KEY,
                value       TEXT NOT NULL,
                updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );

            INSERT INTO alert_rule (id, name, metric, operator, threshold, channel, target, enabled)
            VALUES
                ('rule-pzu-low', 'PZU ieftin sub 800 lei/MWh (fereastră de consum)', 'pzu_ron_mwh', 'lt', 800, 'in_app', 'Dashboard Live', TRUE),
                ('rule-pzu-peak', 'Vârf PZU peste 1.600 lei/MWh', 'pzu_ron_mwh', 'gt', 1600, 'telegram', '@utilitati_ro_alerts', TRUE),
                ('rule-sen-export', 'România exportă net peste 250 MW în SEN', 'sen_balance_mw', 'lt', -250, 'email', 'alerte@utilitati-ro.local', TRUE)
            ON CONFLICT (id) DO NOTHING;
            """;

        await using (var cmd = new NpgsqlCommand(baseSchemaSql, conn))
        {
            await cmd.ExecuteNonQueryAsync(ct);
        }

        // Activăm TimescaleDB hypertables doar dacă extensia există (Podman/VPS); pe Render/Neon rulăm curat pe PostgreSQL standard
        try
        {
            const string tsSql = """
                CREATE EXTENSION IF NOT EXISTS timescaledb;
                SELECT create_hypertable('market_price', 'ts', if_not_exists => TRUE);
                SELECT create_hypertable('sen_telemetry', 'ts', if_not_exists => TRUE);
                """;
            await using var tsCmd = new NpgsqlCommand(tsSql, conn);
            await tsCmd.ExecuteNonQueryAsync(ct);
            IsTimescaleActive = true;
            logger.LogInformation("Schema PostgreSQL + TimescaleDB hypertables pregătită.");
        }
        catch (Exception ex)
        {
            IsTimescaleActive = false;
            logger.LogInformation("Extensia TimescaleDB nu este disponibilă ({Msg}); rulăm în modul PostgreSQL standard (compatibil Render/Neon).", ex.Message);
        }
    }

    public async Task<bool> SaveRawSnapshotAsync(
        string source,
        string sourceUrl,
        string contentHash,
        int httpStatus,
        string payload,
        CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);

        string? prevHash = null;
        await using (var q = new NpgsqlCommand(
            "SELECT content_hash FROM raw_snapshot WHERE source = $1 ORDER BY id DESC LIMIT 1", conn))
        {
            q.Parameters.AddWithValue(source);
            var obj = await q.ExecuteScalarAsync(ct);
            prevHash = obj as string;
        }

        var changed = prevHash is null || !string.Equals(prevHash, contentHash, StringComparison.Ordinal);
        if (!changed) return false;

        var trimmed = payload.Length > 180_000 ? payload[..180_000] : payload;
        var byteSize = System.Text.Encoding.UTF8.GetByteCount(payload);

        await using var ins = new NpgsqlCommand("""
            INSERT INTO raw_snapshot (source, source_url, fetched_at, content_hash, http_status, byte_size, changed, payload)
            VALUES ($1, $2, NOW(), $3, $4, $5, TRUE, $6)
            """, conn);
        ins.Parameters.AddWithValue(source);
        ins.Parameters.AddWithValue(sourceUrl);
        ins.Parameters.AddWithValue(contentHash);
        ins.Parameters.AddWithValue(httpStatus);
        ins.Parameters.AddWithValue(byteSize);
        ins.Parameters.AddWithValue(trimmed);
        await ins.ExecuteNonQueryAsync(ct);
        return true;
    }

    public async Task RecordCollectorRunAsync(
        string collectorName,
        string status,
        int latencyMs,
        int recordsWritten,
        string? lastHash,
        string? errorMessage,
        CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO collector_run (collector_name, last_run_at, status, latency_ms, records_written, last_hash, error_message)
            VALUES ($1, NOW(), $2, $3, $4, $5, $6)
            ON CONFLICT (collector_name) DO UPDATE SET
                last_run_at = NOW(),
                status = EXCLUDED.status,
                latency_ms = EXCLUDED.latency_ms,
                records_written = EXCLUDED.records_written,
                last_hash = COALESCE(EXCLUDED.last_hash, collector_run.last_hash),
                error_message = EXCLUDED.error_message
            """, conn);
        cmd.Parameters.AddWithValue(collectorName);
        cmd.Parameters.AddWithValue(status);
        cmd.Parameters.AddWithValue(latencyMs);
        cmd.Parameters.AddWithValue(recordsWritten);
        cmd.Parameters.AddWithValue((object?)lastHash ?? DBNull.Value);
        cmd.Parameters.AddWithValue((object?)errorMessage ?? DBNull.Value);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    public async Task<string?> GetMetaAsync(string key, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand("SELECT value FROM app_meta WHERE key = $1", conn);
        cmd.Parameters.AddWithValue(key);
        var val = await cmd.ExecuteScalarAsync(ct);
        return val as string;
    }

    public async Task SetMetaAsync(string key, string value, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO app_meta (key, value, updated_at) VALUES ($1, $2, NOW())
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
            """, conn);
        cmd.Parameters.AddWithValue(key);
        cmd.Parameters.AddWithValue(value);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    public async Task<double> GetFxRateAsync(CancellationToken ct)
    {
        var raw = await GetMetaAsync("fx_eur_ron", ct);
        return double.TryParse(raw, System.Globalization.CultureInfo.InvariantCulture, out var rate) && rate > 3
            ? rate
            : 5.3487;
    }

    public async Task<int> CountMarketPricesForDateAsync(string deliveryDate, string market, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand(
            "SELECT COUNT(*) FROM market_price WHERE delivery_date = $1 AND market = $2", conn);
        cmd.Parameters.AddWithValue(deliveryDate);
        cmd.Parameters.AddWithValue(market);
        return Convert.ToInt32(await cmd.ExecuteScalarAsync(ct));
    }

    public async Task UpsertMarketPricesAsync(
        IEnumerable<(DateTimeOffset Ts, string DeliveryDate, string Market, int IntervalIndex, double PriceRon, double? PriceEur, double? Vol, double? BuyVol, double? SellVol, string Source)> rows,
        CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);

        const string sql = """
            INSERT INTO market_price (ts, delivery_date, market, interval_index, price_ron_mwh, price_eur_mwh, volume_mw, buy_volume_mw, sell_volume_mw, source, fetched_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
            ON CONFLICT (ts, market) DO UPDATE SET
                price_ron_mwh = EXCLUDED.price_ron_mwh,
                price_eur_mwh = COALESCE(EXCLUDED.price_eur_mwh, market_price.price_eur_mwh),
                volume_mw = COALESCE(EXCLUDED.volume_mw, market_price.volume_mw),
                buy_volume_mw = COALESCE(EXCLUDED.buy_volume_mw, market_price.buy_volume_mw),
                sell_volume_mw = COALESCE(EXCLUDED.sell_volume_mw, market_price.sell_volume_mw),
                fetched_at = NOW()
            """;

        foreach (var r in rows)
        {
            await using var cmd = new NpgsqlCommand(sql, conn, tx);
            cmd.Parameters.AddWithValue(r.Ts.ToUniversalTime());
            cmd.Parameters.AddWithValue(r.DeliveryDate);
            cmd.Parameters.AddWithValue(r.Market);
            cmd.Parameters.AddWithValue(r.IntervalIndex);
            cmd.Parameters.AddWithValue(r.PriceRon);
            cmd.Parameters.AddWithValue((object?)r.PriceEur ?? DBNull.Value);
            cmd.Parameters.AddWithValue((object?)r.Vol ?? DBNull.Value);
            cmd.Parameters.AddWithValue((object?)r.BuyVol ?? DBNull.Value);
            cmd.Parameters.AddWithValue((object?)r.SellVol ?? DBNull.Value);
            cmd.Parameters.AddWithValue(r.Source);
            await cmd.ExecuteNonQueryAsync(ct);
        }

        await tx.CommitAsync(ct);
    }

    public async Task UpsertMarketSummaryAsync(
        string deliveryDate,
        string market,
        double baseRon,
        double peakRon,
        double offPeakRon,
        double totalVol,
        double? storageFirst2h,
        double? storageLast2h,
        string sourceUrl,
        CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO market_summary (delivery_date, market, base_ron_mwh, peak_ron_mwh, off_peak_ron_mwh, total_volume_mwh, storage_first2h_ron_mwh, storage_last2h_ron_mwh, source_url, fetched_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
            ON CONFLICT (delivery_date, market) DO UPDATE SET
                base_ron_mwh = EXCLUDED.base_ron_mwh,
                peak_ron_mwh = EXCLUDED.peak_ron_mwh,
                off_peak_ron_mwh = EXCLUDED.off_peak_ron_mwh,
                total_volume_mwh = EXCLUDED.total_volume_mwh,
                storage_first2h_ron_mwh = EXCLUDED.storage_first2h_ron_mwh,
                storage_last2h_ron_mwh = EXCLUDED.storage_last2h_ron_mwh,
                fetched_at = NOW()
            """, conn);
        cmd.Parameters.AddWithValue(deliveryDate);
        cmd.Parameters.AddWithValue(market);
        cmd.Parameters.AddWithValue(baseRon);
        cmd.Parameters.AddWithValue(peakRon);
        cmd.Parameters.AddWithValue(offPeakRon);
        cmd.Parameters.AddWithValue(totalVol);
        cmd.Parameters.AddWithValue((object?)storageFirst2h ?? DBNull.Value);
        cmd.Parameters.AddWithValue((object?)storageLast2h ?? DBNull.Value);
        cmd.Parameters.AddWithValue(sourceUrl);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    public async Task InsertSenTelemetryAsync(SenTelemetryRow row, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO sen_telemetry (
                ts, grid_timestamp, consumption_mw, production_mw, balance_mw,
                nuclear_mw, gas_mw, hydro_mw, wind_mw, coal_mw, solar_mw, biomass_mw, storage_mw,
                cross_border, fetched_at
            ) VALUES (NOW(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, NOW())
            """, conn);
        cmd.Parameters.AddWithValue(row.GridTimestamp);
        cmd.Parameters.AddWithValue(row.ConsumptionMw);
        cmd.Parameters.AddWithValue(row.ProductionMw);
        cmd.Parameters.AddWithValue(row.BalanceMw);
        cmd.Parameters.AddWithValue(row.NuclearMw);
        cmd.Parameters.AddWithValue(row.GasMw);
        cmd.Parameters.AddWithValue(row.HydroMw);
        cmd.Parameters.AddWithValue(row.WindMw);
        cmd.Parameters.AddWithValue(row.CoalMw);
        cmd.Parameters.AddWithValue(row.SolarMw);
        cmd.Parameters.AddWithValue(row.BiomassMw);
        cmd.Parameters.AddWithValue(row.StorageMw);
        cmd.Parameters.AddWithValue(JsonSerializer.Serialize(row.CrossBorder));
        await cmd.ExecuteNonQueryAsync(ct);
    }

    public async Task<(SenTelemetryRow? Latest, List<object> History)> GetSenPayloadAsync(CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        SenTelemetryRow? latest = null;

        await using (var cmd = new NpgsqlCommand("""
            SELECT ts, grid_timestamp, consumption_mw, production_mw, balance_mw,
                   nuclear_mw, gas_mw, hydro_mw, wind_mw, coal_mw, solar_mw, biomass_mw, storage_mw,
                   cross_border::text, fetched_at
            FROM sen_telemetry ORDER BY ts DESC LIMIT 1
            """, conn))
        await using (var rd = await cmd.ExecuteReaderAsync(ct))
        {
            if (await rd.ReadAsync(ct))
            {
                var cb = JsonSerializer.Deserialize<Dictionary<string, int>>(rd.GetString(13)) ?? [];
                latest = new SenTelemetryRow(
                    rd.GetFieldValue<DateTimeOffset>(0).ToString("O"),
                    rd.GetString(1),
                    rd.GetInt32(2), rd.GetInt32(3), rd.GetInt32(4),
                    rd.GetInt32(5), rd.GetInt32(6), rd.GetInt32(7),
                    rd.GetInt32(8), rd.GetInt32(9), rd.GetInt32(10),
                    rd.GetInt32(11), rd.GetInt32(12),
                    cb,
                    rd.GetFieldValue<DateTimeOffset>(14).ToString("O"));
            }
        }

        var history = new List<object>();
        await using (var cmd = new NpgsqlCommand("""
            SELECT ts, grid_timestamp, consumption_mw, production_mw, balance_mw
            FROM sen_telemetry ORDER BY ts DESC LIMIT 60
            """, conn))
        await using (var rd = await cmd.ExecuteReaderAsync(ct))
        {
            while (await rd.ReadAsync(ct))
            {
                history.Add(new
                {
                    ts = rd.GetFieldValue<DateTimeOffset>(0).ToString("O"),
                    grid_timestamp = rd.GetString(1),
                    consumption_mw = rd.GetInt32(2),
                    production_mw = rd.GetInt32(3),
                    balance_mw = rd.GetInt32(4),
                });
            }
        }
        history.Reverse();
        return (latest, history);
    }

    public async Task<List<string>> GetAvailablePzuDatesAsync(CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var dates = new List<string>();
        await using var cmd = new NpgsqlCommand("""
            SELECT DISTINCT delivery_date FROM market_price
            WHERE market = 'OPCOM_PZU_PT15M'
            ORDER BY delivery_date DESC LIMIT 14
            """, conn);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        while (await rd.ReadAsync(ct)) dates.Add(rd.GetString(0));
        return dates;
    }

    public async Task<List<MarketPriceRow>> GetMarketPricesAsync(string deliveryDate, string market, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var list = new List<MarketPriceRow>();
        var tz = TimeZoneInfo.FindSystemTimeZoneById("Europe/Bucharest");
        await using var cmd = new NpgsqlCommand("""
            SELECT ts, delivery_date, market, interval_index, price_ron_mwh, price_eur_mwh,
                   volume_mw, buy_volume_mw, sell_volume_mw, source, fetched_at
            FROM market_price
            WHERE delivery_date = $1 AND market = $2
            ORDER BY interval_index ASC
            """, conn);
        cmd.Parameters.AddWithValue(deliveryDate);
        cmd.Parameters.AddWithValue(market);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        while (await rd.ReadAsync(ct))
        {
            var localTs = TimeZoneInfo.ConvertTime(rd.GetFieldValue<DateTimeOffset>(0), tz);
            list.Add(new MarketPriceRow(
                localTs.ToString("yyyy-MM-ddTHH:mm:ss"),
                rd.GetString(1),
                rd.GetString(2),
                rd.GetInt32(3),
                rd.GetDouble(4),
                rd.IsDBNull(5) ? null : rd.GetDouble(5),
                rd.IsDBNull(6) ? null : rd.GetDouble(6),
                rd.IsDBNull(7) ? null : rd.GetDouble(7),
                rd.IsDBNull(8) ? null : rd.GetDouble(8),
                rd.GetString(9),
                rd.GetFieldValue<DateTimeOffset>(10).ToString("O")));
        }
        return list;
    }

    public async Task<List<MarketPriceRow>> GetRecentByMarketAsync(string market, int limit, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var list = new List<MarketPriceRow>();
        await using var cmd = new NpgsqlCommand("""
            SELECT ts, delivery_date, market, interval_index, price_ron_mwh, price_eur_mwh,
                   volume_mw, buy_volume_mw, sell_volume_mw, source, fetched_at
            FROM market_price
            WHERE market = $1
            ORDER BY delivery_date DESC, ts DESC
            LIMIT $2
            """, conn);
        cmd.Parameters.AddWithValue(market);
        cmd.Parameters.AddWithValue(limit);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        while (await rd.ReadAsync(ct))
        {
            list.Add(new MarketPriceRow(
                rd.GetFieldValue<DateTimeOffset>(0).ToString("O"),
                rd.GetString(1),
                rd.GetString(2),
                rd.GetInt32(3),
                rd.GetDouble(4),
                rd.IsDBNull(5) ? null : rd.GetDouble(5),
                rd.IsDBNull(6) ? null : rd.GetDouble(6),
                rd.IsDBNull(7) ? null : rd.GetDouble(7),
                rd.IsDBNull(8) ? null : rd.GetDouble(8),
                rd.GetString(9),
                rd.GetFieldValue<DateTimeOffset>(10).ToString("O")));
        }
        list.Reverse();
        return list;
    }

    public async Task<MarketSummaryRow?> GetMarketSummaryAsync(string deliveryDate, string market, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            SELECT delivery_date, market, base_ron_mwh, peak_ron_mwh, off_peak_ron_mwh,
                   total_volume_mwh, storage_first2h_ron_mwh, storage_last2h_ron_mwh, source_url, fetched_at
            FROM market_summary
            WHERE delivery_date = $1 AND market = $2
            """, conn);
        cmd.Parameters.AddWithValue(deliveryDate);
        cmd.Parameters.AddWithValue(market);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        if (!await rd.ReadAsync(ct)) return null;
        return new MarketSummaryRow(
            rd.GetString(0), rd.GetString(1), rd.GetDouble(2), rd.GetDouble(3),
            rd.GetDouble(4), rd.GetDouble(5),
            rd.IsDBNull(6) ? null : rd.GetDouble(6),
            rd.IsDBNull(7) ? null : rd.GetDouble(7),
            rd.GetString(8),
            rd.GetFieldValue<DateTimeOffset>(9).ToString("O"));
    }

    public async Task<List<MarketSummaryRow>> GetMarketSummaryHistoryAsync(int days, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var list = new List<MarketSummaryRow>();
        await using var cmd = new NpgsqlCommand("""
            SELECT delivery_date, market, base_ron_mwh, peak_ron_mwh, off_peak_ron_mwh,
                   total_volume_mwh, storage_first2h_ron_mwh, storage_last2h_ron_mwh, source_url, fetched_at
            FROM market_summary
            WHERE market = 'OPCOM_PZU'
            ORDER BY delivery_date DESC LIMIT $1
            """, conn);
        cmd.Parameters.AddWithValue(days);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        while (await rd.ReadAsync(ct))
        {
            list.Add(new MarketSummaryRow(
                rd.GetString(0), rd.GetString(1), rd.GetDouble(2), rd.GetDouble(3),
                rd.GetDouble(4), rd.GetDouble(5),
                rd.IsDBNull(6) ? null : rd.GetDouble(6),
                rd.IsDBNull(7) ? null : rd.GetDouble(7),
                rd.GetString(8),
                rd.GetFieldValue<DateTimeOffset>(9).ToString("O")));
        }
        list.Reverse();
        return list;
    }

    public async Task<double?> GetEntsoeDailyAvgEurAsync(string deliveryDate, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            SELECT AVG(price_eur_mwh) FROM market_price
            WHERE delivery_date = $1 AND market = 'ENTSOE_RO_EUR'
            """, conn);
        cmd.Parameters.AddWithValue(deliveryDate);
        var val = await cmd.ExecuteScalarAsync(ct);
        return val is DBNull or null ? null : NormalizerService.Round(Convert.ToDouble(val), 2);
    }

    public async Task UpsertProviderAsync(string id, string name, string utilityType, string region, string countiesJson, string websiteUrl, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO provider (id, name, utility_type, region, counties_json, website_url, is_active)
            VALUES ($1, $2, $3, $4, $5::jsonb, $6, TRUE)
            ON CONFLICT (id) DO UPDATE SET
                name = EXCLUDED.name,
                region = EXCLUDED.region,
                counties_json = EXCLUDED.counties_json,
                website_url = EXCLUDED.website_url
            """, conn);
        cmd.Parameters.AddWithValue(id);
        cmd.Parameters.AddWithValue(name);
        cmd.Parameters.AddWithValue(utilityType);
        cmd.Parameters.AddWithValue(region);
        cmd.Parameters.AddWithValue(countiesJson);
        cmd.Parameters.AddWithValue(websiteUrl);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    public async Task UpsertOfferWithComponentsAsync(
        string id, string providerId, string utilityType, string name, string clientType, string pricingType,
        int? contractMonths, string validFrom, string? validTo, string sourceUrl, string? approvalRef,
        string? notes, string historyJson, string contentHash, string scrapeStatus,
        List<(string Type, double Value, string Unit, string? Zone)> components,
        CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);

        await using (var cmd = new NpgsqlCommand("""
            INSERT INTO offer (
                id, provider_id, utility_type, name, client_type, pricing_type, contract_months,
                valid_from, valid_to, source_url, approval_ref, notes, history_json, scrape_status,
                content_hash, version_no, is_current, fetched_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15, 1, TRUE, NOW())
            ON CONFLICT (id) DO UPDATE SET
                name = EXCLUDED.name,
                pricing_type = EXCLUDED.pricing_type,
                valid_from = EXCLUDED.valid_from,
                valid_to = EXCLUDED.valid_to,
                source_url = EXCLUDED.source_url,
                approval_ref = EXCLUDED.approval_ref,
                notes = EXCLUDED.notes,
                history_json = EXCLUDED.history_json,
                scrape_status = CASE WHEN offer.scrape_status = 'live_scraped' AND EXCLUDED.scrape_status = 'curated' THEN 'live_scraped' ELSE EXCLUDED.scrape_status END,
                version_no = CASE WHEN offer.content_hash != EXCLUDED.content_hash THEN offer.version_no + 1 ELSE offer.version_no END,
                content_hash = EXCLUDED.content_hash,
                fetched_at = NOW()
            """, conn, tx))
        {
            cmd.Parameters.AddWithValue(id);
            cmd.Parameters.AddWithValue(providerId);
            cmd.Parameters.AddWithValue(utilityType);
            cmd.Parameters.AddWithValue(name);
            cmd.Parameters.AddWithValue(clientType);
            cmd.Parameters.AddWithValue(pricingType);
            cmd.Parameters.AddWithValue((object?)contractMonths ?? DBNull.Value);
            cmd.Parameters.AddWithValue(validFrom);
            cmd.Parameters.AddWithValue((object?)validTo ?? DBNull.Value);
            cmd.Parameters.AddWithValue(sourceUrl);
            cmd.Parameters.AddWithValue((object?)approvalRef ?? DBNull.Value);
            cmd.Parameters.AddWithValue((object?)notes ?? DBNull.Value);
            cmd.Parameters.AddWithValue(historyJson);
            cmd.Parameters.AddWithValue(scrapeStatus);
            cmd.Parameters.AddWithValue(contentHash);
            await cmd.ExecuteNonQueryAsync(ct);
        }

        await using (var del = new NpgsqlCommand("DELETE FROM price_component WHERE offer_id = $1", conn, tx))
        {
            del.Parameters.AddWithValue(id);
            await del.ExecuteNonQueryAsync(ct);
        }

        foreach (var comp in components)
        {
            await using var ins = new NpgsqlCommand("""
                INSERT INTO price_component (offer_id, component_type, value, unit, distribution_zone, includes_vat)
                VALUES ($1, $2, $3, $4, $5, FALSE)
                """, conn, tx);
            ins.Parameters.AddWithValue(id);
            ins.Parameters.AddWithValue(comp.Type);
            ins.Parameters.AddWithValue(comp.Value);
            ins.Parameters.AddWithValue(comp.Unit);
            ins.Parameters.AddWithValue((object?)comp.Zone ?? DBNull.Value);
            await ins.ExecuteNonQueryAsync(ct);
        }

        await tx.CommitAsync(ct);
    }

    public async Task UpdateScrapedOfferPriceAsync(
        string offerId,
        double activeEnergyNoVat,
        double? dailySubscriptionNoVat,
        string contentHash,
        CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);

        await using (var cmd = new NpgsqlCommand("""
            UPDATE offer SET
                scrape_status = 'live_scraped',
                version_no = CASE WHEN content_hash != $2 THEN version_no + 1 ELSE version_no END,
                content_hash = $2,
                fetched_at = NOW()
            WHERE id = $1
            """, conn, tx))
        {
            cmd.Parameters.AddWithValue(offerId);
            cmd.Parameters.AddWithValue(contentHash);
            var updated = await cmd.ExecuteNonQueryAsync(ct);
            if (updated == 0)
            {
                await tx.RollbackAsync(ct);
                return;
            }
        }

        await using (var updEnergy = new NpgsqlCommand("""
            UPDATE price_component SET value = $2
            WHERE offer_id = $1 AND component_type = 'energie'
            """, conn, tx))
        {
            updEnergy.Parameters.AddWithValue(offerId);
            updEnergy.Parameters.AddWithValue(activeEnergyNoVat);
            await updEnergy.ExecuteNonQueryAsync(ct);
        }

        if (dailySubscriptionNoVat.HasValue)
        {
            await using var delSub = new NpgsqlCommand(
                "DELETE FROM price_component WHERE offer_id = $1 AND component_type = 'abonament'", conn, tx);
            delSub.Parameters.AddWithValue(offerId);
            await delSub.ExecuteNonQueryAsync(ct);

            if (dailySubscriptionNoVat.Value > 0)
            {
                await using var insSub = new NpgsqlCommand("""
                    INSERT INTO price_component (offer_id, component_type, value, unit, includes_vat)
                    VALUES ($1, 'abonament', $2, 'RON/zi', FALSE)
                    """, conn, tx);
                insSub.Parameters.AddWithValue(offerId);
                insSub.Parameters.AddWithValue(dailySubscriptionNoVat.Value);
                await insSub.ExecuteNonQueryAsync(ct);
            }
        }

        await tx.CommitAsync(ct);
    }

    public async Task<List<Dictionary<string, object?>>> GetOffersRawAsync(string utility, string clientType, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var list = new List<Dictionary<string, object?>>();

        await using var cmd = new NpgsqlCommand("""
            SELECT o.id, o.provider_id, p.name AS provider_name, p.website_url, o.utility_type, o.name,
                   o.client_type, o.pricing_type, o.contract_months, o.valid_from, o.valid_to,
                   o.source_url, o.approval_ref, o.notes, o.history_json::text, o.scrape_status,
                   o.content_hash, o.version_no, o.fetched_at,
                   COALESCE((SELECT value FROM price_component WHERE offer_id = o.id AND component_type = 'energie' LIMIT 1), 0) AS active_energy,
                   COALESCE((SELECT value FROM price_component WHERE offer_id = o.id AND component_type = 'abonament' LIMIT 1), 0) AS daily_sub,
                   COALESCE((SELECT value FROM price_component WHERE offer_id = o.id AND component_type = 'tva' LIMIT 1), 0.21) AS vat_rate
            FROM offer o
            JOIN provider p ON p.id = o.provider_id
            WHERE o.utility_type = $1 AND o.client_type = $2 AND o.is_current = TRUE
            """, conn);
        cmd.Parameters.AddWithValue(utility);
        cmd.Parameters.AddWithValue(clientType);

        await using var rd = await cmd.ExecuteReaderAsync(ct);
        while (await rd.ReadAsync(ct))
        {
            list.Add(new Dictionary<string, object?>
            {
                ["id"] = rd.GetString(0),
                ["provider_id"] = rd.GetString(1),
                ["provider_name"] = rd.GetString(2),
                ["provider_website"] = rd.GetString(3),
                ["utility_type"] = rd.GetString(4),
                ["name"] = rd.GetString(5),
                ["client_type"] = rd.GetString(6),
                ["pricing_type"] = rd.GetString(7),
                ["contract_months"] = rd.IsDBNull(8) ? 12 : rd.GetInt32(8),
                ["valid_from"] = rd.GetString(9),
                ["valid_to"] = rd.IsDBNull(10) ? null : rd.GetString(10),
                ["source_url"] = rd.GetString(11),
                ["approval_ref"] = rd.IsDBNull(12) ? null : rd.GetString(12),
                ["notes"] = rd.IsDBNull(13) ? "" : rd.GetString(13),
                ["history_json"] = rd.GetString(14),
                ["scrape_status"] = rd.GetString(15),
                ["content_hash"] = rd.GetString(16),
                ["version_no"] = rd.GetInt32(17),
                ["fetched_at"] = rd.GetFieldValue<DateTimeOffset>(18).ToString("O"),
                ["active_energy"] = rd.GetDouble(19),
                ["daily_sub"] = rd.GetDouble(20),
                ["vat_rate"] = rd.GetDouble(21),
            });
        }

        return list;
    }

    public async Task<RawSnapshotSummaryRow?> GetLatestSnapshotForSourceAsync(string source, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            SELECT id, source, source_url, fetched_at, content_hash, COALESCE(http_status, 200), byte_size, changed
            FROM raw_snapshot WHERE source = $1 ORDER BY id DESC LIMIT 1
            """, conn);
        cmd.Parameters.AddWithValue(source);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        if (!await rd.ReadAsync(ct)) return null;
        return new RawSnapshotSummaryRow(
            rd.GetInt64(0), rd.GetString(1), rd.GetString(2),
            rd.GetFieldValue<DateTimeOffset>(3).ToString("O"),
            rd.GetString(4), rd.GetInt32(5), rd.GetInt32(6), rd.GetBoolean(7) ? 1 : 0);
    }

    public async Task<List<RawSnapshotSummaryRow>> GetSnapshotsAsync(int limit, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var list = new List<RawSnapshotSummaryRow>();
        await using var cmd = new NpgsqlCommand("""
            SELECT id, source, source_url, fetched_at, content_hash, COALESCE(http_status, 200), byte_size, changed
            FROM raw_snapshot ORDER BY id DESC LIMIT $1
            """, conn);
        cmd.Parameters.AddWithValue(limit);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        while (await rd.ReadAsync(ct))
        {
            list.Add(new RawSnapshotSummaryRow(
                rd.GetInt64(0), rd.GetString(1), rd.GetString(2),
                rd.GetFieldValue<DateTimeOffset>(3).ToString("O"),
                rd.GetString(4), rd.GetInt32(5), rd.GetInt32(6), rd.GetBoolean(7) ? 1 : 0));
        }
        return list;
    }

    public async Task<RawSnapshotDetailRow?> GetSnapshotByIdAsync(long id, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            SELECT id, source, source_url, fetched_at, content_hash, COALESCE(http_status, 200), byte_size, changed, payload
            FROM raw_snapshot WHERE id = $1
            """, conn);
        cmd.Parameters.AddWithValue(id);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        if (!await rd.ReadAsync(ct)) return null;
        return new RawSnapshotDetailRow(
            rd.GetInt64(0), rd.GetString(1), rd.GetString(2),
            rd.GetFieldValue<DateTimeOffset>(3).ToString("O"),
            rd.GetString(4), rd.GetInt32(5), rd.GetInt32(6), rd.GetBoolean(7) ? 1 : 0,
            rd.GetString(8));
    }

    public async Task<List<CollectorRunRow>> GetCollectorRunsAsync(CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var list = new List<CollectorRunRow>();
        await using var cmd = new NpgsqlCommand("""
            SELECT collector_name, last_run_at, status, latency_ms, records_written, last_hash, error_message
            FROM collector_run ORDER BY collector_name ASC
            """, conn);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        while (await rd.ReadAsync(ct))
        {
            list.Add(new CollectorRunRow(
                rd.GetString(0),
                rd.GetFieldValue<DateTimeOffset>(1).ToString("O"),
                rd.GetString(2),
                rd.GetInt32(3),
                rd.GetInt32(4),
                rd.IsDBNull(5) ? null : rd.GetString(5),
                rd.IsDBNull(6) ? null : rd.GetString(6)));
        }
        return list;
    }

    public async Task<Dictionary<string, long>> GetTableCountsAsync(CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            SELECT
                (SELECT COUNT(*) FROM provider),
                (SELECT COUNT(*) FROM offer),
                (SELECT COUNT(*) FROM price_component),
                (SELECT COUNT(*) FROM market_price),
                (SELECT COUNT(*) FROM sen_telemetry),
                (SELECT COUNT(*) FROM raw_snapshot),
                (SELECT COUNT(*) FROM alert_rule),
                (SELECT COUNT(*) FROM alert_event)
            """, conn);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        await rd.ReadAsync(ct);
        return new Dictionary<string, long>
        {
            ["providers"] = rd.GetInt64(0),
            ["offers"] = rd.GetInt64(1),
            ["price_components"] = rd.GetInt64(2),
            ["market_prices"] = rd.GetInt64(3),
            ["sen_telemetry"] = rd.GetInt64(4),
            ["raw_snapshots"] = rd.GetInt64(5),
            ["alert_rules"] = rd.GetInt64(6),
            ["alert_events"] = rd.GetInt64(7),
        };
    }

    public async Task<List<AlertRuleRow>> GetAlertRulesAsync(CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var list = new List<AlertRuleRow>();
        await using var cmd = new NpgsqlCommand(
            "SELECT id, name, metric, operator, threshold, channel, target, enabled, created_at FROM alert_rule ORDER BY created_at DESC", conn);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        while (await rd.ReadAsync(ct))
        {
            list.Add(new AlertRuleRow(
                rd.GetString(0), rd.GetString(1), rd.GetString(2), rd.GetString(3),
                rd.GetDouble(4), rd.GetString(5), rd.IsDBNull(6) ? null : rd.GetString(6),
                rd.GetBoolean(7) ? 1 : 0, rd.GetFieldValue<DateTimeOffset>(8).ToString("O")));
        }
        return list;
    }

    public async Task<List<AlertRuleRow>> GetEnabledAlertRulesAsync(CancellationToken ct) =>
        (await GetAlertRulesAsync(ct)).Where(r => r.Enabled == 1).ToList();

    public async Task<List<AlertEventRow>> GetAlertEventsAsync(int limit, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var list = new List<AlertEventRow>();
        await using var cmd = new NpgsqlCommand("""
            SELECT e.id, e.rule_id, r.name, r.channel, r.target, e.triggered_at, e.observed_value, e.message
            FROM alert_event e
            JOIN alert_rule r ON r.id = e.rule_id
            ORDER BY e.id DESC LIMIT $1
            """, conn);
        cmd.Parameters.AddWithValue(limit);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        while (await rd.ReadAsync(ct))
        {
            list.Add(new AlertEventRow(
                rd.GetInt64(0), rd.GetString(1), rd.GetString(2), rd.GetString(3),
                rd.IsDBNull(4) ? null : rd.GetString(4),
                rd.GetFieldValue<DateTimeOffset>(5).ToString("O"),
                rd.GetDouble(6), rd.GetString(7)));
        }
        return list;
    }

    public async Task<bool> HasRecentAlertEventAsync(string ruleId, int minutes, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand(
            "SELECT EXISTS(SELECT 1 FROM alert_event WHERE rule_id = $1 AND triggered_at >= NOW() - ($2 * INTERVAL '1 minute'))", conn);
        cmd.Parameters.AddWithValue(ruleId);
        cmd.Parameters.AddWithValue(minutes);
        return Convert.ToBoolean(await cmd.ExecuteScalarAsync(ct));
    }

    public async Task<AlertEventRow> InsertAlertEventAsync(AlertRuleRow rule, double observed, string message, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO alert_event (rule_id, triggered_at, observed_value, message)
            VALUES ($1, NOW(), $2, $3)
            RETURNING id, triggered_at
            """, conn);
        cmd.Parameters.AddWithValue(rule.Id);
        cmd.Parameters.AddWithValue(observed);
        cmd.Parameters.AddWithValue(message);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        await rd.ReadAsync(ct);
        return new AlertEventRow(
            rd.GetInt64(0), rule.Id, rule.Name, rule.Channel, rule.Target,
            rd.GetFieldValue<DateTimeOffset>(1).ToString("O"), observed, message);
    }

    public async Task<AlertRuleRow> CreateAlertRuleAsync(CreateAlertRequest req, CancellationToken ct)
    {
        var id = $"rule-{Guid.NewGuid():N}"[..13];
        var channel = string.IsNullOrWhiteSpace(req.Channel) ? "in_app" : req.Channel;
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO alert_rule (id, name, metric, operator, threshold, channel, target, enabled)
            VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
            RETURNING created_at
            """, conn);
        cmd.Parameters.AddWithValue(id);
        cmd.Parameters.AddWithValue(req.Name.Trim());
        cmd.Parameters.AddWithValue(req.Metric);
        cmd.Parameters.AddWithValue(req.Operator);
        cmd.Parameters.AddWithValue(req.Threshold);
        cmd.Parameters.AddWithValue(channel);
        cmd.Parameters.AddWithValue((object?)req.Target?.Trim() ?? "Dashboard Live");
        var created = (DateTimeOffset)(await cmd.ExecuteScalarAsync(ct))!;
        return new AlertRuleRow(id, req.Name.Trim(), req.Metric, req.Operator, req.Threshold, channel, req.Target?.Trim(), 1, created.ToString("O"));
    }

    public async Task<AlertRuleRow?> ToggleAlertRuleAsync(string id, bool enabled, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            UPDATE alert_rule SET enabled = $2 WHERE id = $1
            RETURNING id, name, metric, operator, threshold, channel, target, enabled, created_at
            """, conn);
        cmd.Parameters.AddWithValue(id);
        cmd.Parameters.AddWithValue(enabled);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        if (!await rd.ReadAsync(ct)) return null;
        return new AlertRuleRow(
            rd.GetString(0), rd.GetString(1), rd.GetString(2), rd.GetString(3),
            rd.GetDouble(4), rd.GetString(5), rd.IsDBNull(6) ? null : rd.GetString(6),
            rd.GetBoolean(7) ? 1 : 0, rd.GetFieldValue<DateTimeOffset>(8).ToString("O"));
    }

    public async Task DeleteAlertRuleAsync(string id, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand("DELETE FROM alert_rule WHERE id = $1", conn);
        cmd.Parameters.AddWithValue(id);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    public async Task<AlertRuleRow?> GetAlertRuleByIdAsync(string id, CancellationToken ct)
    {
        var all = await GetAlertRulesAsync(ct);
        return all.FirstOrDefault(r => r.Id == id);
    }
}
