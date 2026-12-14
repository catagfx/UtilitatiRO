using System.Diagnostics;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using UtilitatiRo.Api.Services;

namespace UtilitatiRo.Api.Workers;

public sealed class FxRateCollector(
    IHttpClientFactory httpFactory,
    DbRepository repo,
    ILogger<FxRateCollector> logger)
{
    private const string FxUrl = "https://api.frankfurter.dev/v1/latest?base=EUR&symbols=RON";

    public async Task<(bool Ok, double Rate)> RunAsync(CancellationToken ct)
    {
        var sw = Stopwatch.StartNew();
        try
        {
            var client = httpFactory.CreateClient("public");
            using var resp = await client.GetAsync(FxUrl, ct);
            resp.EnsureSuccessStatusCode();
            var raw = await resp.Content.ReadAsStringAsync(ct);

            using var doc = JsonDocument.Parse(raw);
            var rate = doc.RootElement.GetProperty("rates").GetProperty("RON").GetDouble();
            var date = doc.RootElement.TryGetProperty("date", out var dProp) ? dProp.GetString() : DateTime.UtcNow.ToString("yyyy-MM-dd");

            if (rate < 3 || rate > 8) throw new InvalidOperationException($"Curs EUR/RON invalid: {rate}");

            var hash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(raw)));
            await repo.SaveRawSnapshotAsync("fx-eur-ron", FxUrl, hash, (int)resp.StatusCode, raw, ct);
            await repo.SetMetaAsync("fx_eur_ron", rate.ToString("F4", CultureInfo.InvariantCulture), ct);
            await repo.SetMetaAsync("fx_eur_ron_date", date ?? "", ct);

            await repo.RecordCollectorRunAsync("fx-eur-ron", "ok", (int)sw.ElapsedMilliseconds, 1, hash, null, ct);
            logger.LogInformation("Curs EUR/RON actualizat: {Rate}", rate);
            return (true, rate);
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            var fallback = await repo.GetFxRateAsync(ct);
            await repo.RecordCollectorRunAsync("fx-eur-ron", "degraded", (int)sw.ElapsedMilliseconds, 0, null, ex.Message, ct);
            return (false, fallback);
        }
    }
}
