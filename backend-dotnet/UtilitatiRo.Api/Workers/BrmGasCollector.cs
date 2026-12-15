using System.Diagnostics;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using UtilitatiRo.Api.Services;

namespace UtilitatiRo.Api.Workers;

public sealed record GasWholesalePoint(
    DateTimeOffset Ts,
    string DeliveryDate,
    string Market,
    double PriceRonMwh,
    double? PriceEurMwh,
    double? VolumeMwh,
    string Source);

/// <summary>
/// Collector live pentru piața angro de gaze naturale:
/// 1) BRM — Bursa Română de Mărfuri (Piața SPOT Day-Ahead & Within-Day, RON/MWh)
/// 2) TTF — European Gas Benchmark (EUR/MWh, convertit automat în RON/MWh la cursul live BCE)
/// </summary>
public sealed class BrmGasCollector(
    IHttpClientFactory httpFactory,
    DbRepository repo,
    RedisCacheService cache,
    ILogger<BrmGasCollector> logger)
{
    public const string BrmQuotesUrl =
        "https://dayaheadgas.brm.ro/gassstats/quotes/?pageIndex=1&pageSize=40&sortDirection=desc";

    public const string TtfYahooUrl =
        "https://query1.finance.yahoo.com/v8/finance/chart/TTF=F?interval=1d&range=14d";

    public static List<GasWholesalePoint> ParseBrmQuotesJson(string jsonText, double fxEurRon)
    {
        using var doc = JsonDocument.Parse(jsonText);
        if (doc.RootElement.ValueKind != JsonValueKind.Array) return [];

        var byKey = new Dictionary<string, GasWholesalePoint>(StringComparer.Ordinal);
        foreach (var el in doc.RootElement.EnumerateArray())
        {
            var name = el.TryGetProperty("nameRo", out var nProp) ? nProp.GetString() : null;
            if (string.IsNullOrWhiteSpace(name)) continue;

            // Format oficial BRM: BRMGAS_DA16_M12_2026 sau BRMGAS_WD15_M12_2026
            var m = Regex.Match(name, @"^BRMGAS_(DA|WD)(\d{1,2})_M(\d{1,2})_(\d{4})$");
            if (!m.Success) continue;

            var kind = m.Groups[1].Value;
            var day = int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture);
            var month = int.Parse(m.Groups[3].Value, CultureInfo.InvariantCulture);
            var year = int.Parse(m.Groups[4].Value, CultureInfo.InvariantCulture);
            if (!DateOnly.TryParse($"{year:D4}-{month:D2}-{day:D2}", CultureInfo.InvariantCulture, out var d))
                continue;

            if (!el.TryGetProperty("avgPrice", out var avgProp) || avgProp.ValueKind != JsonValueKind.Number)
                continue;
            var avgRon = NormalizerService.Round(avgProp.GetDouble(), 2);
            if (avgRon <= 10 || avgRon > 5000) continue;

            double? vol = el.TryGetProperty("qtyEn", out var qProp) && qProp.ValueKind == JsonValueKind.Number
                ? NormalizerService.Round(qProp.GetDouble(), 1)
                : null;

            var market = kind == "DA" ? "BRM_GAS_DA" : "BRM_GAS_WD";
            var iso = d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            var key = $"{market}:{iso}";
            if (byKey.ContainsKey(key)) continue;

            var tsUtc = new DateTimeOffset(d.ToDateTime(new TimeOnly(12, 0)), TimeSpan.Zero);
            byKey[key] = new GasWholesalePoint(
                tsUtc,
                iso,
                market,
                avgRon,
                NormalizerService.RonToEur(avgRon, fxEurRon),
                vol,
                "BRM Spot Gaze");
        }

        return byKey.Values.OrderBy(p => p.DeliveryDate).ToList();
    }

    public static List<GasWholesalePoint> ParseTtfYahooJson(string jsonText, double fxEurRon)
    {
        using var doc = JsonDocument.Parse(jsonText);
        if (!doc.RootElement.TryGetProperty("chart", out var chart) ||
            !chart.TryGetProperty("result", out var results) ||
            results.ValueKind != JsonValueKind.Array ||
            results.GetArrayLength() == 0)
        {
            return [];
        }

        var first = results[0];
        if (!first.TryGetProperty("timestamp", out var tsArr) ||
            !first.TryGetProperty("indicators", out var ind) ||
            !ind.TryGetProperty("quote", out var quotes) ||
            quotes.GetArrayLength() == 0 ||
            !quotes[0].TryGetProperty("close", out var closeArr))
        {
            return [];
        }

        var list = new List<GasWholesalePoint>();
        var seenDates = new HashSet<string>(StringComparer.Ordinal);
        var len = Math.Min(tsArr.GetArrayLength(), closeArr.GetArrayLength());

        for (var i = 0; i < len; i++)
        {
            if (closeArr[i].ValueKind != JsonValueKind.Number) continue;
            var eur = NormalizerService.Round(closeArr[i].GetDouble(), 2);
            if (eur <= 1 || eur > 1000) continue;

            var dtUtc = DateTimeOffset.FromUnixTimeSeconds(tsArr[i].GetInt64()).ToUniversalTime();
            var iso = dtUtc.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            if (!seenDates.Add(iso)) continue;

            var noonUtc = new DateTimeOffset(DateOnly.FromDateTime(dtUtc.UtcDateTime).ToDateTime(new TimeOnly(12, 0)), TimeSpan.Zero);
            list.Add(new GasWholesalePoint(
                noonUtc,
                iso,
                "TTF_GAS_EUR",
                NormalizerService.Round(eur * fxEurRon, 2),
                eur,
                null,
                "ICE TTF (EUR/MWh)"));
        }

        return list.OrderBy(p => p.DeliveryDate).ToList();
    }

    public async Task<(bool Ok, int Written)> RunAsync(CancellationToken ct)
    {
        var sw = Stopwatch.StartNew();
        var client = httpFactory.CreateClient("public");
        var fx = await repo.GetFxRateAsync(ct);
        var totalWritten = 0;
        string? latestHash = null;
        var errors = new List<string>();

        // 1. BRM România Spot Gaze
        try
        {
            using var resp = await client.GetAsync(BrmQuotesUrl, ct);
            resp.EnsureSuccessStatusCode();
            var json = await resp.Content.ReadAsStringAsync(ct);
            var points = ParseBrmQuotesJson(json, fx);

            if (points.Count > 0)
            {
                latestHash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(json)));
                await repo.SaveRawSnapshotAsync("brm-gas-spot", BrmQuotesUrl, latestHash, (int)resp.StatusCode, json, ct);

                var batch = points.Select((p, i) =>
                    (p.Ts, p.DeliveryDate, p.Market, i + 1, p.PriceRonMwh, p.PriceEurMwh, p.VolumeMwh, (double?)null, (double?)null, p.Source));
                await repo.UpsertMarketPricesAsync(batch, ct);
                totalWritten += points.Count;
            }
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            errors.Add($"BRM: {ex.Message}");
        }

        // 2. TTF European Benchmark
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, TtfYahooUrl);
            req.Headers.UserAgent.ParseAdd("Mozilla/5.0");
            using var resp = await client.SendAsync(req, ct);
            if (resp.IsSuccessStatusCode)
            {
                var json = await resp.Content.ReadAsStringAsync(ct);
                var points = ParseTtfYahooJson(json, fx);
                if (points.Count > 0)
                {
                    var ttfHash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(json)));
                    await repo.SaveRawSnapshotAsync("ttf-gas-eur", TtfYahooUrl, ttfHash, (int)resp.StatusCode, json, ct);
                    var batch = points.Select((p, i) =>
                        (p.Ts, p.DeliveryDate, p.Market, i + 1, p.PriceRonMwh, p.PriceEurMwh, p.VolumeMwh, (double?)null, (double?)null, p.Source));
                    await repo.UpsertMarketPricesAsync(batch, ct);
                    totalWritten += points.Count;
                    latestHash ??= ttfHash;
                }
            }
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            errors.Add($"TTF: {ex.Message}");
        }

        var status = totalWritten > 0 ? (errors.Count > 0 ? "degraded" : "ok") : "error";
        await repo.RecordCollectorRunAsync("brm-gas", status, (int)sw.ElapsedMilliseconds, totalWritten, latestHash,
            errors.Count > 0 ? string.Join("; ", errors) : null, ct);

        await cache.InvalidatePrefixAsync("gas:wholesale");
        logger.LogInformation("Gaze angro (BRM + TTF) colectate: {Count} puncte ({Status})", totalWritten, status);
        return (totalWritten > 0, totalWritten);
    }
}
