using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using UtilitatiRo.Api.Models;
using UtilitatiRo.Api.Services;

namespace UtilitatiRo.Api.Workers;

public sealed class CatalogSyncCollector(
    IConfiguration config,
    DbRepository repo,
    RedisCacheService cache,
    ILogger<CatalogSyncCollector> logger)
{
    public string DataDir => config["DATA_DIR"] ?? Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../data"));

    public EnergyOffersDocument LoadEnergyDoc() =>
        JsonSerializer.Deserialize<EnergyOffersDocument>(File.ReadAllText(Path.Combine(DataDir, "energy-offers.json")))!;

    public WaterTariffsDocument LoadWaterDoc() =>
        JsonSerializer.Deserialize<WaterTariffsDocument>(File.ReadAllText(Path.Combine(DataDir, "water-tariffs.json")))!;

    public string LoadRomaniaGeoJson() =>
        File.ReadAllText(Path.Combine(DataDir, "romania-counties.geojson"));

    public async Task<(bool Ok, int Written)> RunAsync(CancellationToken ct)
    {
        var sw = Stopwatch.StartNew();
        try
        {
            var energyRaw = await File.ReadAllTextAsync(Path.Combine(DataDir, "energy-offers.json"), ct);
            var waterRaw = await File.ReadAllTextAsync(Path.Combine(DataDir, "water-tariffs.json"), ct);

            var energyDoc = JsonSerializer.Deserialize<EnergyOffersDocument>(energyRaw)!;
            var waterDoc = JsonSerializer.Deserialize<WaterTariffsDocument>(waterRaw)!;

            var energyHash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(energyRaw)));
            var waterHash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(waterRaw)));

            await repo.SaveRawSnapshotAsync("anre-offers-catalog", "https://posf.ro/comparator", energyHash, 200, energyRaw, ct);
            await repo.SaveRawSnapshotAsync("anrsc-water-tariffs", "https://www.anrsc.ro/tarife/", waterHash, 200, waterRaw, ct);

            var written = 0;

            foreach (var p in energyDoc.Providers)
            {
                await repo.UpsertProviderAsync(p.Id, p.Name, p.UtilityType, p.Region, "[]", p.WebsiteUrl, ct);
                written++;
            }

            foreach (var o in energyDoc.Offers)
            {
                var offerHash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(o))));
                var comps = new List<(string, double, string, string?)>
                {
                    ("energie", o.ActiveEnergyNoVat, "RON/kWh", null),
                    ("tva", energyDoc.VatRate, "ratio", null),
                };
                if (o.DailySubscriptionNoVat > 0)
                {
                    comps.Add(("abonament", o.DailySubscriptionNoVat, "RON/zi", null));
                }

                await repo.UpsertOfferWithComponentsAsync(
                    o.Id, o.ProviderId, o.UtilityType, o.Name, o.ClientType, o.PricingType,
                    o.ContractMonths, o.ValidFrom, o.ValidTo, o.SourceUrl,
                    o.UtilityType == "gaze" ? energyDoc.GasProtectionRef : "Comparator ANRE / POSF",
                    o.Notes, JsonSerializer.Serialize(o.History), offerHash, "curated", comps, ct);
                written++;
            }

            foreach (var w in waterDoc.Operators)
            {
                await repo.UpsertProviderAsync(w.Id, w.Name, "apa", w.Region, JsonSerializer.Serialize(w.Counties), w.SourceUrl, ct);
                var wHash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(w))));
                var comps = new List<(string, double, string, string?)>
                {
                    ("apa_potabila", w.WaterNoVat, "RON/m3", w.Region),
                    ("canalizare_epurare", w.SewerageNoVat, "RON/m3", w.Region),
                    ("tva", waterDoc.VatRate, "ratio", w.Region),
                };
                await repo.UpsertOfferWithComponentsAsync(
                    $"water-{w.Id}", w.Id, "apa", $"Tarif reglementat apă-canal ({w.City})",
                    "casnic", "reglementat", null, w.EffectiveFrom, null, w.SourceUrl,
                    w.ApprovalRef, $"Aria deservită: {string.Join(", ", w.Counties)}",
                    JsonSerializer.Serialize(w.History), wHash, "curated", comps, ct);
                written++;
            }

            var ms = (int)sw.ElapsedMilliseconds;
            await repo.RecordCollectorRunAsync("anre-offers-catalog", "ok", ms, energyDoc.Offers.Count, energyHash, null, ct);
            await repo.RecordCollectorRunAsync("anrsc-water-tariffs", "ok", ms, waterDoc.Operators.Count, waterHash, null, ct);
            await cache.InvalidatePrefixAsync("water:all");

            logger.LogInformation("Catalog sincronizat: {Offers} oferte energie/gaze, {Water} operatori apă (42 județe)",
                energyDoc.Offers.Count, waterDoc.Operators.Count);
            return (true, written);
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            logger.LogError(ex, "Eroare sincronizare catalog");
            await repo.RecordCollectorRunAsync("anre-offers-catalog", "error", (int)sw.ElapsedMilliseconds, 0, null, ex.Message, ct);
            return (false, 0);
        }
    }
}
