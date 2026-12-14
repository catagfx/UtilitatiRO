using System.Diagnostics;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Xml.Linq;
using UtilitatiRo.Api.Services;

namespace UtilitatiRo.Api.Workers;

/// <summary>
/// Collector ENTSO-E Transparency Platform (BZN RO — 10YRO-TEL------P, DocumentType A44).
/// Dacă variabila de mediu ENTSOE_API_TOKEN este configurată, interoghează direct API-ul oficial XML ENTSO-E;
/// în absența token-ului, efectuează cross-check automat pe feed-ul public Energy-Charts BZN RO (EUR/MWh).
/// </summary>
public sealed class EntsoeCollector(
    IHttpClientFactory httpFactory,
    IConfiguration config,
    DbRepository repo,
    ILogger<EntsoeCollector> logger)
{
    public const string RomaniaEicCode = "10YRO-TEL------P";
    public const string EnergyChartsRoUrl = "https://api.energy-charts.info/price?bzn=RO";

    public static List<(DateTimeOffset Ts, double EurMwh)> ParseEntsoeA44Xml(string xmlText)
    {
        var doc = XDocument.Parse(xmlText);
        var points = new List<(DateTimeOffset, double)>();

        foreach (var period in doc.Descendants().Where(e => e.Name.LocalName == "Period"))
        {
            var startStr = period.Descendants().FirstOrDefault(e => e.Name.LocalName == "start")?.Value;
            var resStr = period.Elements().FirstOrDefault(e => e.Name.LocalName == "resolution")?.Value ?? "PT60M";
            if (!DateTimeOffset.TryParse(startStr, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var start))
                continue;

            var stepMin = resStr == "PT15M" ? 15 : 60;
            foreach (var pt in period.Elements().Where(e => e.Name.LocalName == "Point"))
            {
                var posStr = pt.Elements().FirstOrDefault(e => e.Name.LocalName == "position")?.Value;
                var priceStr = pt.Elements().FirstOrDefault(e => e.Name.LocalName == "price.amount")?.Value;
                if (int.TryParse(posStr, out var pos) &&
                    double.TryParse(priceStr, CultureInfo.InvariantCulture, out var eur))
                {
                    points.Add((start.AddMinutes((pos - 1) * stepMin), NormalizerService.Round(eur, 2)));
                }
            }
        }
        return points;
    }

    public static List<(DateTimeOffset Ts, double EurMwh)> ParseEnergyChartsJson(string jsonText)
    {
        using var doc = JsonDocument.Parse(jsonText);
        var root = doc.RootElement;
        if (!root.TryGetProperty("unix_seconds", out var tsArr) || !root.TryGetProperty("price", out var prArr))
            return [];

        var list = new List<(DateTimeOffset, double)>();
        var len = Math.Min(tsArr.GetArrayLength(), prArr.GetArrayLength());
        for (var i = 0; i < len; i++)
        {
            if (prArr[i].ValueKind != JsonValueKind.Number) continue;
            var ts = DateTimeOffset.FromUnixTimeSeconds(tsArr[i].GetInt64());
            var eur = NormalizerService.Round(prArr[i].GetDouble(), 2);
            list.Add((ts, eur));
        }
        return list;
    }

    public async Task<(bool Ok, int Written, string Mode)> RunAsync(CancellationToken ct)
    {
        var sw = Stopwatch.StartNew();
        var token = config["ENTSOE_API_TOKEN"] ?? Environment.GetEnvironmentVariable("ENTSOE_API_TOKEN");
        var client = httpFactory.CreateClient("public");
        var fx = await repo.GetFxRateAsync(ct);

        try
        {
            string sourceUrl;
            string rawPayload;
            string sourceTag;
            List<(DateTimeOffset Ts, double EurMwh)> points;

            if (!string.IsNullOrWhiteSpace(token))
            {
                var todayUtc = DateTimeOffset.UtcNow.Date;
                var pStart = todayUtc.AddDays(-1).ToString("yyyyMMddHHmm", CultureInfo.InvariantCulture);
                var pEnd = todayUtc.AddDays(2).ToString("yyyyMMddHHmm", CultureInfo.InvariantCulture);
                sourceUrl = $"https://web-api.tp.entsoe.eu/api?documentType=A44&in_Domain={RomaniaEicCode}&out_Domain={RomaniaEicCode}&periodStart={pStart}&periodEnd={pEnd}&securityToken={Uri.EscapeDataString(token)}";
                rawPayload = await client.GetStringAsync(sourceUrl, ct);
                points = ParseEntsoeA44Xml(rawPayload);
                sourceTag = "ENTSO-E Official API (A44)";
            }
            else
            {
                var startIso = OpcomPzuCollector.GetBucharestDate(-2).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                var endIso = OpcomPzuCollector.GetBucharestDate(1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                sourceUrl = $"{EnergyChartsRoUrl}&start={startIso}&end={endIso}";
                rawPayload = await client.GetStringAsync(sourceUrl, ct);
                points = ParseEnergyChartsJson(rawPayload);
                sourceTag = "ENTSO-E BZN RO (via Energy-Charts)";
            }

            if (points.Count == 0)
            {
                await repo.RecordCollectorRunAsync("entsoe-ro", "degraded", (int)sw.ElapsedMilliseconds, 0, null,
                    "Fără puncte returnate pentru BZN RO", ct);
                return (false, 0, sourceTag);
            }

            var hash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(rawPayload)));
            var safeUrl = sourceUrl.Contains("securityToken=", StringComparison.Ordinal)
                ? sourceUrl[..sourceUrl.IndexOf("securityToken=", StringComparison.Ordinal)] + "securityToken=***"
                : sourceUrl;

            await repo.SaveRawSnapshotAsync("entsoe-ro", safeUrl, hash, 200, rawPayload, ct);

            var tz = OpcomPzuCollector.BucharestTz;
            var batch = new List<(DateTimeOffset, string, string, int, double, double?, double?, double?, double?, string)>();
            var grouped = points.GroupBy(p => TimeZoneInfo.ConvertTime(p.Ts, tz).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture));
            foreach (var g in grouped)
            {
                var idx = 1;
                foreach (var p in g.OrderBy(x => x.Ts))
                {
                    batch.Add((p.Ts, g.Key, "ENTSOE_RO_EUR", idx++, NormalizerService.Round(p.EurMwh * fx, 2),
                        p.EurMwh, null, null, null, sourceTag));
                }
            }

            await repo.UpsertMarketPricesAsync(batch, ct);
            await repo.SetMetaAsync("entsoe_mode", sourceTag, ct);

            await repo.RecordCollectorRunAsync("entsoe-ro", "ok", (int)sw.ElapsedMilliseconds, batch.Count, hash, null, ct);
            logger.LogInformation("ENTSO-E BZN RO colectat ({Mode}): {Count} intervale", sourceTag, batch.Count);
            return (true, batch.Count, sourceTag);
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            await repo.RecordCollectorRunAsync("entsoe-ro", "error", (int)sw.ElapsedMilliseconds, 0, null, ex.Message, ct);
            return (false, 0, "error");
        }
    }
}
