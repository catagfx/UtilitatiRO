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


    // Reîncearcă de 3 ori cu backoff (2s, 5s) la erori tranzitorii de rețea
    // sau HTTP 429/5xx. Energy-Charts pică periodic cu 503; o singură încercare
    // transforma fiecare pană scurtă într-un colector "error" pentru o oră.
    private async Task<string> FetchWithRetryAsync(HttpClient client, string url, CancellationToken ct)
    {
        var delays = new[] { TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(5) };
        for (var attempt = 0; ; attempt++)
        {
            try
            {
                return await client.GetStringAsync(url, ct);
            }
            catch (HttpRequestException ex) when (!ct.IsCancellationRequested
                && attempt < delays.Length
                && (ex.StatusCode is null
                    || (int)ex.StatusCode.Value == 429
                    || (int)ex.StatusCode.Value >= 500))
            {
                logger.LogWarning("ENTSO-E încercarea {Attempt} a eșuat ({Msg}), reîncerc în {Delay}s",
                    attempt + 1, ex.Message, delays[attempt].TotalSeconds);
                await Task.Delay(delays[attempt], ct);
            }
        }
    }

    // Fallback când upstream-ul ENTSO-E/Energy-Charts e indisponibil după retry:
    // derivăm seria EUR din prețurile OPCOM PZU deja colectate (PT60M, RON -> EUR
    // la cursul BNR), etichetată explicit ca fallback. Cross-check-ul rămâne
    // populat și onest, în loc de gol + colector "error".
    private async Task<int> FallbackFromOpcomAsync(double fx, CancellationToken ct)
    {
        var tz = OpcomPzuCollector.BucharestTz;
        var batch = new List<(DateTimeOffset, string, string, int, double, double?, double?, double?, double?, string)>();
        for (var offset = -2; offset <= 1; offset++)
        {
            var date = OpcomPzuCollector.GetBucharestDate(offset);
            var iso = date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            var rows = await repo.GetMarketPricesAsync(iso, "OPCOM_PZU_PT60M", ct);
            foreach (var r in rows)
            {
                var local = date.ToDateTime(TimeOnly.MinValue).AddHours(r.IntervalIndex - 1);
                var ts = new DateTimeOffset(local, tz.GetUtcOffset(local));
                var eur = r.PriceEurMwh ?? NormalizerService.RonToEur(r.PriceRonMwh, fx);
                batch.Add((ts, iso, "ENTSOE_RO_EUR", r.IntervalIndex, r.PriceRonMwh,
                    eur, null, null, null, "OPCOM PZU (fallback, ENTSO-E indisponibil)"));
            }
        }
        if (batch.Count > 0)
        {
            await repo.UpsertMarketPricesAsync(batch, ct);
            await repo.SetMetaAsync("entsoe_mode", "OPCOM PZU (fallback, ENTSO-E indisponibil)", ct);
        }
        return batch.Count;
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
                rawPayload = await FetchWithRetryAsync(client, sourceUrl, ct);
                points = ParseEntsoeA44Xml(rawPayload);
                sourceTag = "ENTSO-E Official API (A44)";
            }
            else
            {
                var startIso = OpcomPzuCollector.GetBucharestDate(-2).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                var endIso = OpcomPzuCollector.GetBucharestDate(1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                sourceUrl = $"{EnergyChartsRoUrl}&start={startIso}&end={endIso}";
                rawPayload = await FetchWithRetryAsync(client, sourceUrl, ct);
                points = ParseEnergyChartsJson(rawPayload);
                sourceTag = "ENTSO-E BZN RO (via Energy-Charts)";
            }

            if (points.Count == 0)
            {
                var written = await FallbackFromOpcomAsync(fx, ct);
                await repo.RecordCollectorRunAsync("entsoe-ro", "degraded", (int)sw.ElapsedMilliseconds, written, null,
                    $"Fără puncte returnate pentru BZN RO; fallback OPCOM ({written} intervale)", ct);
                return (written > 0, written, "OPCOM PZU (fallback, ENTSO-E indisponibil)");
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
            // Upstream indisponibil după retry: nu e o eroare a aplicației.
            // Populăm din OPCOM și marcăm colectorul "degraded", ca health-ul
            // să reflecte pana externă fără să pară că backend-ul e stricat.
            try
            {
                var written = await FallbackFromOpcomAsync(fx, ct);
                await repo.RecordCollectorRunAsync("entsoe-ro", "degraded", (int)sw.ElapsedMilliseconds, written, null,
                    $"{ex.Message} Fallback OPCOM ({written} intervale).", ct);
                return (written > 0, written, "OPCOM PZU (fallback, ENTSO-E indisponibil)");
            }
            catch (Exception fallbackEx) when (!ct.IsCancellationRequested)
            {
                await repo.RecordCollectorRunAsync("entsoe-ro", "error", (int)sw.ElapsedMilliseconds, 0, null,
                    $"{ex.Message} Fallback OPCOM eșuat: {fallbackEx.Message}", ct);
                return (false, 0, "error");
            }
        }
    }
}
