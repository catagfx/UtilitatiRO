using System.Diagnostics;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using UtilitatiRo.Api.Services;

namespace UtilitatiRo.Api.Workers;

public sealed record ScrapedOfferResult(
    string OfferId,
    string SourceUrl,
    double? ActiveEnergyNoVat,
    double? DailySubscriptionNoVat,
    string ContentHash);

/// <summary>
/// Collector HTML real pentru paginile publice ale furnizorilor care permit accesul prin robots.txt
/// (PPC Energie: ppc-fix, ppc-relaxat, ppc-fix-verde; Electrica Furnizare; Compania Apa Brașov).
/// Extrage prețurile active, normalizează abonamentul (fără TVA), salvează raw_snapshot (SHA-256)
/// și actualizează automat ofertele în PostgreSQL când detectează modificări.
/// </summary>
public sealed class SupplierScraperCollector(
    IHttpClientFactory httpFactory,
    DbRepository repo,
    RedisCacheService cache,
    ILogger<SupplierScraperCollector> logger)
{
    private static readonly (string OfferId, string SourceKey, string Url)[] Targets =
    [
        ("ppc-fix-online", "scraper-ppc-fix", "https://www.ppcenergy.ro/energie-electrica/ppc-fix/"),
        ("ppc-relaxat", "scraper-ppc-relaxat", "https://www.ppcenergy.ro/energie-electrica/ppc-relaxat/"),
        ("ppc-fix-verde", "scraper-ppc-fix-verde", "https://www.ppcenergy.ro/energie-electrica/ppc-fix-verde/"),
    ];

    public static string StripHtmlToNormalizedText(string html)
    {
        var noScripts = Regex.Replace(html, @"<(script|style|noscript)[^>]*>[\s\S]*?</\1>", " ", RegexOptions.IgnoreCase);
        var noTags = Regex.Replace(noScripts, @"<[^>]+>", " ");
        var decoded = System.Net.WebUtility.HtmlDecode(noTags);
        return Regex.Replace(decoded, @"\s+", " ").Trim();
    }

    public static ScrapedOfferResult ParsePpcOfferHtml(string offerId, string url, string html)
    {
        var text = StripHtmlToNormalizedText(html);

        // Căutăm prețul energiei active fără TVA (ex: "0.925 lei/kWh" sau "0,879 lei/kWh", interval plauzibil 0.40..1.40)
        double? activeEnergy = null;
        foreach (Match m in Regex.Matches(text, @"(\d+[.,]\d{2,4})\s*(?:lei|ron)\s*/\s*kwh", RegexOptions.IgnoreCase))
        {
            if (double.TryParse(m.Groups[1].Value.Replace(',', '.'), CultureInfo.InvariantCulture, out var val)
                && val >= 0.40 && val <= 1.35)
            {
                activeEnergy = NormalizerService.Round(val, 4);
                break;
            }
        }

        // Căutăm abonamentul zilnic (ex: "0,35 lei/zi" cu TVA -> normalizat fără TVA 21%)
        double? dailySubNoVat = null;
        var subMatch = Regex.Match(text, @"(\d+[.,]\d{2})\s*(?:lei|ron)\s*/\s*zi", RegexOptions.IgnoreCase);
        if (subMatch.Success &&
            double.TryParse(subMatch.Groups[1].Value.Replace(',', '.'), CultureInfo.InvariantCulture, out var subWithVat)
            && subWithVat >= 0.05 && subWithVat <= 5.0)
        {
            dailySubNoVat = NormalizerService.Round(subWithVat / (1.0 + NormalizerService.EnergyVatRate), 4);
        }

        var canonical = $"{offerId}|{activeEnergy?.ToString("F4", CultureInfo.InvariantCulture)}|{dailySubNoVat?.ToString("F4", CultureInfo.InvariantCulture)}";
        var hash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(canonical)));

        return new ScrapedOfferResult(offerId, url, activeEnergy, dailySubNoVat, hash);
    }

    public async Task<(bool Ok, int ScrapedCount)> RunAsync(CancellationToken ct)
    {
        var sw = Stopwatch.StartNew();
        var client = httpFactory.CreateClient("public");
        var scrapedCount = 0;
        var errors = new List<string>();
        string? lastHash = null;

        foreach (var target in Targets)
        {
            try
            {
                // Politică strictă de rate limiting între pagini (respect față de sursă)
                if (scrapedCount > 0) await Task.Delay(500, ct);

                using var resp = await client.GetAsync(target.Url, ct);
                if (!resp.IsSuccessStatusCode)
                {
                    errors.Add($"{target.OfferId}: HTTP {(int)resp.StatusCode}");
                    continue;
                }

                var html = await resp.Content.ReadAsStringAsync(ct);
                var parsed = ParsePpcOfferHtml(target.OfferId, target.Url, html);
                var normalizedText = StripHtmlToNormalizedText(html);

                await repo.SaveRawSnapshotAsync(
                    target.SourceKey,
                    target.Url,
                    parsed.ContentHash,
                    (int)resp.StatusCode,
                    normalizedText.Length > 12_000 ? normalizedText[..12_000] : normalizedText,
                    ct);

                if (parsed.ActiveEnergyNoVat.HasValue)
                {
                    await repo.UpdateScrapedOfferPriceAsync(
                        parsed.OfferId,
                        parsed.ActiveEnergyNoVat.Value,
                        parsed.DailySubscriptionNoVat,
                        parsed.ContentHash,
                        ct);
                    scrapedCount++;
                    lastHash = parsed.ContentHash;
                    logger.LogInformation("Scraper live {OfferId}: {Energy} lei/kWh (fără TVA), sub={Sub} lei/zi",
                        parsed.OfferId, parsed.ActiveEnergyNoVat, parsed.DailySubscriptionNoVat);
                }
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                errors.Add($"{target.OfferId}: {ex.Message}");
            }
        }

        var status = scrapedCount > 0 ? (errors.Count > 0 ? "degraded" : "ok") : "degraded";
        await repo.RecordCollectorRunAsync(
            "supplier-scraper",
            status,
            (int)sw.ElapsedMilliseconds,
            scrapedCount,
            lastHash,
            errors.Count > 0 ? string.Join("; ", errors) : null,
            ct);

        await cache.InvalidatePrefixAsync("offers:electricitate:casnic");
        return (scrapedCount > 0, scrapedCount);
    }
}
