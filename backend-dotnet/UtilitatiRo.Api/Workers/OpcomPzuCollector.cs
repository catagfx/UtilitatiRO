using System.Diagnostics;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using UtilitatiRo.Api.Services;

namespace UtilitatiRo.Api.Workers;

public sealed record OpcomIntervalParsed(
    DateTimeOffset Ts,
    string DeliveryDate,
    int IntervalIndex,
    double PriceRonMwh,
    double? VolumeMw,
    double? BuyVolumeMw,
    double? SellVolumeMw,
    string Resolution);

public sealed record OpcomDayParsed(
    string DeliveryDate,
    double? BaseRonMwh,
    double? PeakRonMwh,
    double? OffPeakRonMwh,
    double? TotalVolumeMwh,
    double? StorageFirst2h,
    double? StorageLast2h,
    List<OpcomIntervalParsed> Intervals);

public sealed class OpcomPzuCollector(
    IHttpClientFactory httpFactory,
    DbRepository repo,
    RedisCacheService cache,
    ILogger<OpcomPzuCollector> logger)
{
    public static readonly TimeZoneInfo BucharestTz =
        TimeZoneInfo.FindSystemTimeZoneById("Europe/Bucharest");

    public static string BuildCsvUrl(DateOnly date) =>
        $"https://www.opcom.ro/rapoarte-pzu-raportPIP-export-csv/{date.Day}/{date.Month}/{date.Year}/ro";

    public static DateOnly GetBucharestDate(int offsetDays = 0)
    {
        var roNow = TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, BucharestTz);
        return DateOnly.FromDateTime(roNow.DateTime).AddDays(offsetDays);
    }

    public static OpcomDayParsed ParseCsv(string csvText, string fallbackIsoDate)
    {
        var lines = csvText.Replace("\r\n", "\n").Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        var deliveryDate = fallbackIsoDate;

        if (lines.Length > 0)
        {
            var m = Regex.Match(lines[0], @"(\d{1,2})/(\d{1,2})/(\d{4})");
            if (m.Success)
            {
                deliveryDate = $"{m.Groups[3].Value}-{m.Groups[2].Value.PadLeft(2, '0')}-{m.Groups[1].Value.PadLeft(2, '0')}";
            }
        }

        double? basePrice = null, peakPrice = null, offPeakPrice = null, totalVol = null, stor1 = null, stor2 = null;
        var intervals = new List<OpcomIntervalParsed>();
        var parsedDate = DateOnly.Parse(deliveryDate, CultureInfo.InvariantCulture);

        foreach (var line in lines)
        {
            var cols = SplitCsv(line);
            if (cols.Count < 3) continue;

            if (cols[0].StartsWith("ROPEX_DAM_Base", StringComparison.Ordinal))
            {
                basePrice = TryNum(cols[1]);
                totalVol = TryNum(cols[2]);
            }
            else if (cols[0].StartsWith("ROPEX_DAM_Peak", StringComparison.Ordinal))
            {
                peakPrice = TryNum(cols[1]);
            }
            else if (cols[0].StartsWith("ROPEX_DAM_Off_Peak", StringComparison.Ordinal))
            {
                offPeakPrice = TryNum(cols[1]);
            }
            else if (cols[0].StartsWith("ROPEX_DAM_Storage", StringComparison.Ordinal) && cols.Count >= 5)
            {
                stor1 = TryNum(cols[3]);
                stor2 = TryNum(cols[4]);
            }
            else if (cols[0] == "Romania" && int.TryParse(cols[1], out var idx))
            {
                var price = TryNum(cols[2]);
                if (!price.HasValue) continue;
                var resolution = cols.Count > 6 && !string.IsNullOrWhiteSpace(cols[6]) ? cols[6] : "PT15M";
                var offsetMin = resolution == "PT15M" ? (idx - 1) * 15 : (idx - 1) * 60;
                var localDt = parsedDate.ToDateTime(TimeOnly.MinValue).AddMinutes(offsetMin);
                var ts = new DateTimeOffset(localDt, BucharestTz.GetUtcOffset(localDt));

                intervals.Add(new OpcomIntervalParsed(
                    ts,
                    deliveryDate,
                    idx,
                    NormalizerService.Round(price.Value, 2),
                    TryNum(cols.ElementAtOrDefault(3)),
                    TryNum(cols.ElementAtOrDefault(4)),
                    TryNum(cols.ElementAtOrDefault(5)),
                    resolution));
            }
        }

        if (intervals.Count > 0 && !basePrice.HasValue)
        {
            basePrice = NormalizerService.Round(intervals.Average(i => i.PriceRonMwh), 2);
        }

        return new OpcomDayParsed(deliveryDate, basePrice, peakPrice, offPeakPrice, totalVol, stor1, stor2, intervals);
    }

    public static List<OpcomIntervalParsed> AggregateHourly(List<OpcomIntervalParsed> pt15m)
    {
        return pt15m
            .GroupBy(r => (r.IntervalIndex - 1) / 4 + 1)
            .OrderBy(g => g.Key)
            .Select(g =>
            {
                var first = g.First();
                var d = DateOnly.Parse(first.DeliveryDate, CultureInfo.InvariantCulture);
                var localDt = d.ToDateTime(TimeOnly.MinValue).AddHours(g.Key - 1);
                var ts = new DateTimeOffset(localDt, BucharestTz.GetUtcOffset(localDt));
                return new OpcomIntervalParsed(
                    ts,
                    first.DeliveryDate,
                    g.Key,
                    NormalizerService.Round(g.Average(x => x.PriceRonMwh), 2),
                    NormalizerService.Round(g.Average(x => x.VolumeMw ?? 0), 2),
                    NormalizerService.Round(g.Average(x => x.BuyVolumeMw ?? 0), 2),
                    NormalizerService.Round(g.Average(x => x.SellVolumeMw ?? 0), 2),
                    "PT60M");
            })
            .ToList();
    }

    public async Task<(bool Ok, int Written, string? Hash)> RunAsync(int backfillDays, CancellationToken ct)
    {
        var sw = Stopwatch.StartNew();
        var client = httpFactory.CreateClient("public");
        var fx = await repo.GetFxRateAsync(ct);
        var totalWritten = 0;
        string? latestHash = null;
        var errors = new List<string>();

        var offsets = new List<int> { 0, 1 };
        for (var i = 1; i <= backfillDays; i++) offsets.Add(-i);

        foreach (var offset in offsets)
        {
            var date = GetBucharestDate(offset);
            var iso = date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            if (offset < -1)
            {
                var existing = await repo.CountMarketPricesForDateAsync(iso, "OPCOM_PZU_PT15M", ct);
                if (existing >= 92) continue;
            }

            try
            {
                if (totalWritten > 0) await Task.Delay(450, ct);
                var url = BuildCsvUrl(date);
                using var resp = await client.GetAsync(url, ct);
                if (!resp.IsSuccessStatusCode)
                {
                    if (offset == 0) errors.Add($"{iso}: HTTP {(int)resp.StatusCode}");
                    continue;
                }

                var csv = await resp.Content.ReadAsStringAsync(ct);
                var parsed = ParseCsv(csv, iso);
                if (parsed.Intervals.Count == 0) continue;

                var hash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(csv)));
                if (offset >= -1)
                {
                    await repo.SaveRawSnapshotAsync($"opcom-pzu-{parsed.DeliveryDate}", url, hash, (int)resp.StatusCode, csv, ct);
                }
                if (offset == 0) latestHash = hash;

                var pt15 = parsed.Intervals.Where(x => x.Resolution == "PT15M").ToList();
                var pt60 = pt15.Count >= 24 ? AggregateHourly(pt15) : parsed.Intervals;

                var batch = new List<(DateTimeOffset, string, string, int, double, double?, double?, double?, double?, string)>();
                foreach (var r in pt15)
                {
                    batch.Add((r.Ts, r.DeliveryDate, "OPCOM_PZU_PT15M", r.IntervalIndex, r.PriceRonMwh,
                        NormalizerService.RonToEur(r.PriceRonMwh, fx), r.VolumeMw, r.BuyVolumeMw, r.SellVolumeMw, "OPCOM"));
                }
                foreach (var r in pt60)
                {
                    batch.Add((r.Ts, r.DeliveryDate, "OPCOM_PZU_PT60M", r.IntervalIndex, r.PriceRonMwh,
                        NormalizerService.RonToEur(r.PriceRonMwh, fx), r.VolumeMw, r.BuyVolumeMw, r.SellVolumeMw, "OPCOM"));
                }

                await repo.UpsertMarketPricesAsync(batch, ct);
                totalWritten += batch.Count;

                if (parsed.BaseRonMwh.HasValue)
                {
                    await repo.UpsertMarketSummaryAsync(
                        parsed.DeliveryDate,
                        "OPCOM_PZU",
                        parsed.BaseRonMwh.Value,
                        parsed.PeakRonMwh ?? parsed.BaseRonMwh.Value,
                        parsed.OffPeakRonMwh ?? parsed.BaseRonMwh.Value,
                        parsed.TotalVolumeMwh ?? 0,
                        parsed.StorageFirst2h,
                        parsed.StorageLast2h,
                        url,
                        ct);
                }
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                if (offset <= 0) errors.Add($"{iso}: {ex.Message}");
            }
        }

        var todayIso = GetBucharestDate(0).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var hasToday = await repo.CountMarketPricesForDateAsync(todayIso, "OPCOM_PZU_PT15M", ct) > 0;
        var status = hasToday ? (errors.Count > 0 ? "degraded" : "ok") : "error";

        await repo.RecordCollectorRunAsync("opcom-pzu", status, (int)sw.ElapsedMilliseconds, totalWritten, latestHash,
            errors.Count > 0 ? string.Join("; ", errors) : null, ct);

        await cache.InvalidatePrefixAsync($"pzu:{todayIso}:15m", $"pzu:{todayIso}:60m", "pzu:history:7");
        logger.LogInformation("OPCOM PZU colectat: {Count} rânduri ({Status})", totalWritten, status);
        return (hasToday, totalWritten, latestHash);
    }

    private static List<string> SplitCsv(string line)
    {
        var result = new List<string>();
        var sb = new StringBuilder();
        var inQuotes = false;
        for (var i = 0; i < line.Length; i++)
        {
            var c = line[i];
            if (c == '"')
            {
                if (inQuotes && i + 1 < line.Length && line[i + 1] == '"') { sb.Append('"'); i++; }
                else inQuotes = !inQuotes;
            }
            else if (c == ',' && !inQuotes)
            {
                result.Add(sb.ToString().Trim());
                sb.Clear();
            }
            else sb.Append(c);
        }
        result.Add(sb.ToString().Trim());
        return result;
    }

    private static double? TryNum(string? s) =>
        double.TryParse(s, CultureInfo.InvariantCulture, out var v) && double.IsFinite(v) ? v : null;
}
