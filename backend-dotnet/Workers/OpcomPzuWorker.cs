using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Npgsql;
using UtilitatiRo.Api.Models;

namespace UtilitatiRo.Api.Workers;

/// <summary>
/// Worker Service C# care colectează periodic prețurile oficiale OPCOM PZU (PT15M)
/// și le scrie în hipertabela TimescaleDB `market_price` împreună cu `raw_snapshot`.
/// </summary>
public sealed class OpcomPzuWorker(
    IHttpClientFactory httpClientFactory,
    IConfiguration configuration,
    ILogger<OpcomPzuWorker> logger) : BackgroundService
{
    private static readonly TimeZoneInfo BucharestTz =
        TimeZoneInfo.FindSystemTimeZoneById("Europe/Bucharest");

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(15));
        do
        {
            try
            {
                await CollectTodayAsync(stoppingToken);
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogError(ex, "Eroare în collectorul OPCOM PZU");
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    public async Task CollectTodayAsync(CancellationToken ct)
    {
        var nowRo = TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, BucharestTz);
        var url = $"https://www.opcom.ro/rapoarte-pzu-raportPIP-export-csv/{nowRo.Day}/{nowRo.Month}/{nowRo.Year}/ro";

        var client = httpClientFactory.CreateClient("opcom");
        var csv = await client.GetStringAsync(url, ct);
        var hash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(csv)));
        var points = ParseOpcomCsv(csv, DateOnly.FromDateTime(nowRo.DateTime));

        var connStr = configuration.GetConnectionString("TimescaleDb");
        if (string.IsNullOrWhiteSpace(connStr))
        {
            logger.LogInformation("OPCOM PZU colectat ({Count} intervale, hash {Hash}); fără conexiune PostgreSQL configurată.", points.Count, hash[..8]);
            return;
        }

        await using var conn = new NpgsqlConnection(connStr);
        await conn.OpenAsync(ct);

        await using (var snapCmd = new NpgsqlCommand("""
            INSERT INTO raw_snapshot (source, source_url, content_hash, http_status, byte_size, changed, payload)
            VALUES ($1, $2, $3, 200, $4, TRUE, $5)
            """, conn))
        {
            snapCmd.Parameters.AddWithValue($"opcom-pzu-{nowRo:yyyy-MM-dd}");
            snapCmd.Parameters.AddWithValue(url);
            snapCmd.Parameters.AddWithValue(hash);
            snapCmd.Parameters.AddWithValue(Encoding.UTF8.GetByteCount(csv));
            snapCmd.Parameters.AddWithValue(csv);
            await snapCmd.ExecuteNonQueryAsync(ct);
        }

        foreach (var pt in points)
        {
            await using var cmd = new NpgsqlCommand("""
                INSERT INTO market_price (ts, market, interval_index, price_ron_mwh, volume_mw, source, fetched_at)
                VALUES ($1, $2, $3, $4, $5, $6, NOW())
                ON CONFLICT (ts, market) DO UPDATE SET
                    price_ron_mwh = EXCLUDED.price_ron_mwh,
                    volume_mw = EXCLUDED.volume_mw,
                    fetched_at = NOW()
                """, conn);
            cmd.Parameters.AddWithValue(pt.Ts);
            cmd.Parameters.AddWithValue(pt.Market);
            cmd.Parameters.AddWithValue(pt.IntervalIndex);
            cmd.Parameters.AddWithValue(pt.PriceRonMwh);
            cmd.Parameters.AddWithValue((object?)pt.VolumeMw ?? DBNull.Value);
            cmd.Parameters.AddWithValue(pt.Source);
            await cmd.ExecuteNonQueryAsync(ct);
        }

        logger.LogInformation("Scris {Count} intervale OPCOM PZU în TimescaleDB (hash {Hash}).", points.Count, hash[..8]);
    }

    public static List<MarketPricePoint> ParseOpcomCsv(string csv, DateOnly deliveryDate)
    {
        var list = new List<MarketPricePoint>();
        foreach (var rawLine in csv.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            if (!rawLine.StartsWith("\"Romania\"", StringComparison.Ordinal)) continue;
            var cols = rawLine.Split(',').Select(c => c.Trim().Trim('"')).ToArray();
            if (cols.Length < 7) continue;
            if (!int.TryParse(cols[1], out var idx)) continue;
            if (!decimal.TryParse(cols[2], CultureInfo.InvariantCulture, out var price)) continue;
            decimal? vol = decimal.TryParse(cols[3], CultureInfo.InvariantCulture, out var v) ? v : null;

            var offsetMinutes = (idx - 1) * 15;
            var localDt = deliveryDate.ToDateTime(TimeOnly.MinValue).AddMinutes(offsetMinutes);
            var ts = new DateTimeOffset(localDt, BucharestTz.GetUtcOffset(localDt));
            list.Add(new MarketPricePoint(ts, "OPCOM_PZU_PT15M", idx, price, null, vol, "OPCOM"));
        }
        return list;
    }
}
