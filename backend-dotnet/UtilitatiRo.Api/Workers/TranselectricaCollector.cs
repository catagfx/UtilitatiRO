using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using UtilitatiRo.Api.Models;
using UtilitatiRo.Api.Services;

namespace UtilitatiRo.Api.Workers;

public sealed class TranselectricaCollector(
    IHttpClientFactory httpFactory,
    DbRepository repo,
    RedisCacheService cache,
    SseBroadcaster sse,
    ILogger<TranselectricaCollector> logger)
{
    public const string SenFilterUrl = "https://www.transelectrica.ro/sen-filter";

    private static readonly Dictionary<string, string[]> CrossBorderMnemonics = new()
    {
        ["Bulgaria"] = ["VARN", "DOBR", "KOZL1", "KOZL2", "BALT", "UCRS"],
        ["Ungaria"] = ["SAND", "BEKE1", "BEKE2"],
        ["Moldova"] = ["VULC", "COSE", "UNGE", "CIOA", "GOTE"],
        ["Serbia"] = ["DJER", "PANCEVO21", "PANCEVO22", "KUSJ", "SIP_", "KIKI"],
        ["Ucraina"] = ["MUKA", "Cod1"],
    };

    public static SenTelemetryRow ParsePayload(string rawJson)
    {
        using var doc = JsonDocument.Parse(rawJson);
        if (doc.RootElement.ValueKind != JsonValueKind.Array)
            throw new InvalidOperationException("Payload Transelectrica invalid");

        var map = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var el in doc.RootElement.EnumerateArray())
        {
            if (el.ValueKind != JsonValueKind.Object) continue;
            foreach (var prop in el.EnumerateObject())
            {
                map[prop.Name] = prop.Value.ValueKind == JsonValueKind.String
                    ? prop.Value.GetString() ?? ""
                    : prop.Value.ToString();
            }
        }

        int Num(string key) =>
            map.TryGetValue(key, out var raw) && double.TryParse(raw, System.Globalization.CultureInfo.InvariantCulture, out var d)
                ? (int)Math.Round(d)
                : 0;

        var rawClock = map.GetValueOrDefault("row1_HARTASEN_DATA", "").Replace("\\/", "/").Trim();
        var gridTs = rawClock;
        var m = Regex.Match(rawClock, @"^(\d{2})/(\d{1,2})/(\d{1,2})\s+(\d{1,2}):(\d{1,2}):(\d{1,2})$");
        if (m.Success)
        {
            gridTs = $"20{m.Groups[1].Value}-{m.Groups[2].Value.PadLeft(2, '0')}-{m.Groups[3].Value.PadLeft(2, '0')} " +
                     $"{m.Groups[4].Value.PadLeft(2, '0')}:{m.Groups[5].Value.PadLeft(2, '0')}:{m.Groups[6].Value.PadLeft(2, '0')}";
        }

        var crossBorder = new Dictionary<string, int>();
        foreach (var (country, keys) in CrossBorderMnemonics)
        {
            crossBorder[country] = keys.Sum(Num);
        }

        var nowIso = DateTimeOffset.UtcNow.ToString("O");
        return new SenTelemetryRow(
            nowIso, gridTs,
            Num("CONS"), Num("PROD"), Num("SOLD"),
            Num("NUCL"), Num("GAZE"), Num("APE"), Num("EOLIAN"),
            Num("CARB"), Num("FOTO"), Num("BMASA"), Num("ISPOZ"),
            crossBorder, nowIso);
    }

    public async Task<(bool Ok, SenTelemetryRow? Data)> RunAsync(CancellationToken ct)
    {
        var sw = Stopwatch.StartNew();
        try
        {
            var client = httpFactory.CreateClient("public");
            using var resp = await client.GetAsync(SenFilterUrl, ct);
            resp.EnsureSuccessStatusCode();
            var raw = await resp.Content.ReadAsStringAsync(ct);

            var parsed = ParsePayload(raw);
            var hash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(raw)));

            await repo.SaveRawSnapshotAsync("transelectrica-sen", SenFilterUrl, hash, (int)resp.StatusCode, raw, ct);
            await repo.InsertSenTelemetryAsync(parsed, ct);

            await repo.RecordCollectorRunAsync("transelectrica-sen", "ok", (int)sw.ElapsedMilliseconds, 1, hash, null, ct);

            var payload = await repo.GetSenPayloadAsync(ct);
            var dto = new { latest = payload.Latest, history = payload.History };
            await cache.SetAsync("sen:latest", dto, TimeSpan.FromSeconds(25));
            sse.Broadcast("sen_update", dto);

            return (true, parsed);
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning(ex, "Eroare Transelectrica SEN");
            await repo.RecordCollectorRunAsync("transelectrica-sen", "error", (int)sw.ElapsedMilliseconds, 0, null, ex.Message, ct);
            return (false, null);
        }
    }
}
