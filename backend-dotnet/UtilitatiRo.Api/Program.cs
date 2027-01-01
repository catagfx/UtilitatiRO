using System.Globalization;
using System.Text.Json;
using Microsoft.Extensions.FileProviders;
using Npgsql;
using UtilitatiRo.Api.Models;
using UtilitatiRo.Api.Services;
using UtilitatiRo.Api.Workers;

var builder = WebApplication.CreateBuilder(args);

// Suport nativ Render / Railway / Fly.io (variabila PORT) când ASPNETCORE_URLS nu este setat explicit
if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("ASPNETCORE_URLS")))
{
    var port = Environment.GetEnvironmentVariable("PORT") ?? "8787";
    builder.WebHost.UseUrls($"http://0.0.0.0:{port}");
}

var connStr = builder.Configuration.GetConnectionString("TimescaleDb")
    ?? builder.Configuration["DATABASE_URL"]
    ?? "Host=localhost;Port=5432;Database=utilitati_ro;Username=utilitati;Password=utilitati_dev_pass";

builder.Services.AddSingleton(_ => NpgsqlDataSource.Create(NormalizePgConnectionString(connStr)));
builder.Services.AddSingleton<DbRepository>();
builder.Services.AddSingleton<RedisCacheService>();
builder.Services.AddSingleton<SseBroadcaster>();
builder.Services.AddSingleton<AlertEngineService>();
builder.Services.AddSingleton<CatalogSyncCollector>();
builder.Services.AddSingleton<FxRateCollector>();
builder.Services.AddSingleton<TranselectricaCollector>();
builder.Services.AddSingleton<OpcomPzuCollector>();
builder.Services.AddSingleton<EntsoeCollector>();
builder.Services.AddSingleton<BrmGasCollector>();
builder.Services.AddSingleton<SupplierScraperCollector>();
builder.Services.AddSingleton<CollectorSchedulerHostedService>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<CollectorSchedulerHostedService>());

builder.Services.AddHttpClient("public", c =>
{
    c.DefaultRequestHeaders.UserAgent.ParseAdd("UtilitatiRO-Observatory/1.0 (+public-data; robots-compliant)");
    c.Timeout = TimeSpan.FromSeconds(14);
});

// Client dedicat Transelectrica: upstream lent, timeout generos ca retry-ul
// din TranselectricaCollector să aibă o șansă reală.
builder.Services.AddHttpClient("sen", c =>
{
    c.DefaultRequestHeaders.UserAgent.ParseAdd("UtilitatiRO-Observatory/1.0 (+public-data; robots-compliant)");
    c.Timeout = TimeSpan.FromSeconds(45);
});

builder.Services.AddOpenApi();
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.AllowAnyOrigin().AllowAnyHeader().AllowAnyMethod()));

var app = builder.Build();
var startedAt = DateTimeOffset.UtcNow;

app.UseCors();
app.MapOpenApi("/api/openapi.json");

// Serve built React frontend static files
var staticDir = app.Configuration["FRONTEND_DIST"]
    ?? Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../frontend/dist"));
if (Directory.Exists(staticDir))
{
    var provider = new PhysicalFileProvider(staticDir);
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = provider });
    app.UseStaticFiles(new StaticFileOptions { FileProvider = provider });
}

// =============================================================================
// 1. HEALTH & SYSTEM TELEMETRY (PostgreSQL/TimescaleDB + Redis + Collectors)
// =============================================================================
app.MapMethods("/health", ["GET", "HEAD"], async (HttpContext httpCtx, DbRepository repo, RedisCacheService cache, SseBroadcaster sse, CancellationToken ct) =>
{
    if (HttpMethods.IsHead(httpCtx.Request.Method))
    {
        return Results.Ok();
    }

    try
    {
        var collectors = await repo.GetCollectorRunsAsync(ct);
        var counts = await repo.GetTableCountsAsync(ct);
        var fx = await repo.GetFxRateAsync(ct);
        var fxDate = await repo.GetMetaAsync("fx_eur_ron_date", ct);
        var entsoeMode = await repo.GetMetaAsync("entsoe_mode", ct);

        // "degraded" la nivel de colector înseamnă de obicei pană externă cu
        // fallback activ (ex. ENTSO-E), nu backend stricat: health-ul general
        // rămâne "ok" cât timp niciun colector nu e în "error". Detaliul pe
        // colector rămâne vizibil în lista de mai jos.
        var status = collectors.Any(c => c.Status == "error") ? "degraded" : "ok";

        return Results.Ok(new
        {
            status,
            runtime = "ASP.NET Core 9 (.NET 9.0)",
            uptime_seconds = (long)(DateTimeOffset.UtcNow - startedAt).TotalSeconds,
            sse_clients = sse.ClientCount,
            fx_eur_ron = fx,
            fx_date = fxDate,
            entsoe_mode = entsoeMode ?? "ENTSO-E BZN RO (via Energy-Charts)",
            database_engine = repo.IsTimescaleActive
                ? "PostgreSQL 16 + TimescaleDB (hypertables: market_price, sen_telemetry)"
                : "PostgreSQL 16 (cloud managed mode)",
            redis = new
            {
                connected = cache.IsConnected,
                hits = cache.Hits,
                misses = cache.Misses,
            },
            counts,
            collectors,
            timestamp = DateTimeOffset.UtcNow.ToString("O"),
        });
    }
    catch (Exception ex)
    {
        return Results.Ok(new
        {
            status = "starting",
            runtime = "ASP.NET Core 9 (.NET 9.0)",
            uptime_seconds = (long)(DateTimeOffset.UtcNow - startedAt).TotalSeconds,
            message = "Baza de date se inițializează...",
            detail = ex.Message,
            timestamp = DateTimeOffset.UtcNow.ToString("O"),
        });
    }
});

// =============================================================================
// 2. LIVE SERVER-SENT EVENTS STREAM (/api/stream)
// =============================================================================
app.MapGet("/api/stream", async (HttpContext ctx, SseBroadcaster sse, DbRepository repo, CancellationToken ct) =>
{
    ctx.Response.Headers.ContentType = "text/event-stream; charset=utf-8";
    ctx.Response.Headers.CacheControl = "no-cache, no-transform";
    ctx.Response.Headers.Connection = "keep-alive";

    var connectedJson = JsonSerializer.Serialize(new { connected_at = DateTimeOffset.UtcNow.ToString("O") });
    await ctx.Response.WriteAsync($"event: connected\ndata: {connectedJson}\n\n", ct);

    var (latestSen, historySen) = await repo.GetSenPayloadAsync(ct);
    if (latestSen is not null)
    {
        var senJson = JsonSerializer.Serialize(new { latest = latestSen, history = historySen });
        await ctx.Response.WriteAsync($"event: sen_update\ndata: {senJson}\n\n", ct);
    }
    await ctx.Response.Body.FlushAsync(ct);

    var (id, reader) = sse.Subscribe();
    try
    {
        await foreach (var frame in reader.ReadAllAsync(ct))
        {
            await ctx.Response.WriteAsync(frame, ct);
            await ctx.Response.Body.FlushAsync(ct);
        }
    }
    catch (OperationCanceledException) { }
    finally
    {
        sse.Unsubscribe(id);
    }
});

// =============================================================================
// 3. OPCOM PZU + ENTSO-E BZN RO CROSS-CHECK
// =============================================================================
app.MapGet("/api/market/pzu", async (
    string? date,
    string? resolution,
    DbRepository repo,
    RedisCacheService cache,
    CancellationToken ct) =>
{
    var resMode = resolution == "60m" ? "60m" : "15m";
    var roNow = TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, OpcomPzuCollector.BucharestTz);
    var todayIso = roNow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    var availableDates = await repo.GetAvailablePzuDatesAsync(ct);
    var targetDate = !string.IsNullOrWhiteSpace(date) && availableDates.Contains(date)
        ? date
        : availableDates.Contains(todayIso) ? todayIso : availableDates.FirstOrDefault() ?? todayIso;

    var cacheKey = $"pzu:{targetDate}:{resMode}";
    var cached = await cache.GetAsync<JsonElement?>(cacheKey);
    if (cached.HasValue && targetDate != todayIso)
    {
        return Results.Ok(cached.Value);
    }

    var marketCode = resMode == "60m" ? "OPCOM_PZU_PT60M" : "OPCOM_PZU_PT15M";
    var fx = await repo.GetFxRateAsync(ct);
    var fxDate = await repo.GetMetaAsync("fx_eur_ron_date", ct);
    var intervals = await repo.GetMarketPricesAsync(targetDate, marketCode, ct);

    var prevIdx = availableDates.IndexOf(targetDate) + 1;
    var prevDate = prevIdx > 0 && prevIdx < availableDates.Count ? availableDates[prevIdx] : null;
    var prevIntervals = prevDate is not null
        ? (await repo.GetMarketPricesAsync(prevDate, marketCode, ct))
            .Select(r => new { interval_index = r.IntervalIndex, price_ron_mwh = r.PriceRonMwh, price_eur_mwh = r.PriceEurMwh, volume_mw = r.VolumeMw })
            .ToList()
        : [];

    var summaryRow = await repo.GetMarketSummaryAsync(targetDate, "OPCOM_PZU", ct);
    var prevSummary = prevDate is not null ? await repo.GetMarketSummaryAsync(prevDate, "OPCOM_PZU", ct) : null;
    var entsoeAvgEur = await repo.GetEntsoeDailyAvgEurAsync(targetDate, ct);
    var entsoeMode = await repo.GetMetaAsync("entsoe_mode", ct);

    var isToday = targetDate == todayIso;
    var currentIdx = resMode == "60m" ? roNow.Hour + 1 : roNow.Hour * 4 + roNow.Minute / 15 + 1;
    var currentPt = isToday
        ? intervals.FirstOrDefault(r => r.IntervalIndex == currentIdx) ?? intervals.LastOrDefault()
        : intervals.FirstOrDefault();

    var baseAvg = summaryRow?.BaseRonMwh
        ?? (intervals.Count > 0 ? NormalizerService.Round(intervals.Average(i => i.PriceRonMwh), 2) : 0);
    var minPt = intervals.MinBy(r => r.PriceRonMwh);
    var maxPt = intervals.MaxBy(r => r.PriceRonMwh);

    var currentPrice = currentPt?.PriceRonMwh ?? baseAvg;
    var deltaAvgPct = baseAvg > 0 ? NormalizerService.Round(((currentPrice - baseAvg) / baseAvg) * 100.0, 1) : 0;
    double? vsYestPct = prevSummary is { BaseRonMwh: > 0 }
        ? NormalizerService.Round(((baseAvg - prevSummary.BaseRonMwh) / prevSummary.BaseRonMwh) * 100.0, 1)
        : null;

    var snap = await repo.GetLatestSnapshotForSourceAsync($"opcom-pzu-{targetDate}", ct);
    var fallbackUrl = DateOnly.TryParse(targetDate, out var dOnly) ? OpcomPzuCollector.BuildCsvUrl(dOnly) : "https://www.opcom.ro";

    var response = new
    {
        delivery_date = targetDate,
        yesterday_date = prevDate,
        available_dates = availableDates,
        resolution = resMode,
        is_today = isToday,
        current_interval_index = isToday ? currentIdx : (int?)null,
        bucharest_time = roNow.ToString("HH:mm", CultureInfo.InvariantCulture),
        fx_eur_ron = fx,
        fx_date = fxDate,
        summary = new
        {
            current_ron_mwh = currentPrice,
            current_eur_mwh = NormalizerService.RonToEur(currentPrice, fx),
            current_ron_kwh = NormalizerService.RonMwhToKwh(currentPrice),
            delta_vs_daily_avg_pct = deltaAvgPct,
            base_ron_mwh = baseAvg,
            base_eur_mwh = NormalizerService.RonToEur(baseAvg, fx),
            base_vs_yesterday_pct = vsYestPct,
            peak_ron_mwh = summaryRow?.PeakRonMwh,
            off_peak_ron_mwh = summaryRow?.OffPeakRonMwh,
            total_volume_mwh = summaryRow?.TotalVolumeMwh,
            entsoe_avg_eur_mwh = entsoeAvgEur,
            entsoe_mode = entsoeMode,
            min_interval = minPt is not null ? new { interval_index = minPt.IntervalIndex, ts = minPt.Ts, price_ron_mwh = minPt.PriceRonMwh } : null,
            max_interval = maxPt is not null ? new { interval_index = maxPt.IntervalIndex, ts = maxPt.Ts, price_ron_mwh = maxPt.PriceRonMwh } : null,
        },
        source = new
        {
            name = "OPCOM PZU (CSV oficial PT15M)",
            url = snap?.SourceUrl ?? fallbackUrl,
            snapshot_id = snap?.Id,
            content_hash = snap?.ContentHash,
            fetched_at = snap?.FetchedAt ?? intervals.FirstOrDefault()?.FetchedAt,
        },
        intervals,
        yesterday_intervals = prevIntervals,
    };

    await cache.SetAsync(cacheKey, response, TimeSpan.FromMinutes(3));
    return Results.Ok(response);
});

app.MapGet("/api/market/pzu/history", async (int? days, DbRepository repo, RedisCacheService cache, CancellationToken ct) =>
{
    var d = Math.Clamp(days ?? 7, 2, 30);
    var cacheKey = $"pzu:history:{d}";
    var cached = await cache.GetAsync<JsonElement?>(cacheKey);
    if (cached.HasValue) return Results.Ok(cached.Value);

    var items = await repo.GetMarketSummaryHistoryAsync(d, ct);
    var fx = await repo.GetFxRateAsync(ct);
    var payload = new { days = d, fx_eur_ron = fx, items };
    await cache.SetAsync(cacheKey, payload, TimeSpan.FromMinutes(10));
    return Results.Ok(payload);
});

// =============================================================================
// 3b. GAZE NATURALE ANGRO — BRM ROMÂNIA SPOT + REPER EUROPEAN TTF
// =============================================================================
app.MapGet("/api/market/gas", async (DbRepository repo, RedisCacheService cache, CancellationToken ct) =>
{
    var cached = await cache.GetAsync<JsonElement?>("gas:wholesale");
    if (cached.HasValue) return Results.Ok(cached.Value);

    var fx = await repo.GetFxRateAsync(ct);
    var brmDa = await repo.GetRecentByMarketAsync("BRM_GAS_DA", 14, ct);
    var brmWd = await repo.GetRecentByMarketAsync("BRM_GAS_WD", 7, ct);
    var ttf = await repo.GetRecentByMarketAsync("TTF_GAS_EUR", 14, ct);
    var snapBrm = await repo.GetLatestSnapshotForSourceAsync("brm-gas-spot", ct);

    var latestDa = brmDa.LastOrDefault();
    var prevDa = brmDa.Count >= 2 ? brmDa[^2] : null;
    double? deltaPct = latestDa is not null && prevDa is { PriceRonMwh: > 0 }
        ? NormalizerService.Round(((latestDa.PriceRonMwh - prevDa.PriceRonMwh) / prevDa.PriceRonMwh) * 100.0, 1)
        : null;

    var latestWd = brmWd.LastOrDefault();
    var latestTtf = ttf.LastOrDefault();

    var payload = new
    {
        fx_eur_ron = fx,
        oug_cap_ron_kwh_with_vat = 0.31,
        latest_brm_da = latestDa is null ? null : new
        {
            delivery_date = latestDa.DeliveryDate,
            price_ron_mwh = latestDa.PriceRonMwh,
            price_eur_mwh = latestDa.PriceEurMwh ?? NormalizerService.RonToEur(latestDa.PriceRonMwh, fx),
            price_ron_kwh = NormalizerService.RonMwhToKwh(latestDa.PriceRonMwh),
            volume_mwh = latestDa.VolumeMw,
            delta_vs_prev_pct = deltaPct,
        },
        latest_brm_wd = latestWd is null ? null : new
        {
            delivery_date = latestWd.DeliveryDate,
            price_ron_mwh = latestWd.PriceRonMwh,
            price_ron_kwh = NormalizerService.RonMwhToKwh(latestWd.PriceRonMwh),
            volume_mwh = latestWd.VolumeMw,
        },
        latest_ttf = latestTtf is null ? null : new
        {
            delivery_date = latestTtf.DeliveryDate,
            price_eur_mwh = latestTtf.PriceEurMwh,
            price_ron_mwh = latestTtf.PriceRonMwh,
            price_ron_kwh = NormalizerService.RonMwhToKwh(latestTtf.PriceRonMwh),
        },
        source = new
        {
            brm_name = "Bursa Română de Mărfuri (BRM — Piața SPOT Gaze)",
            brm_url = "https://brm.ro/piata-gaze-naturale/",
            ttf_name = "ICE Dutch TTF (Reper European Gaze)",
            content_hash = snapBrm?.ContentHash,
            fetched_at = snapBrm?.FetchedAt ?? latestDa?.FetchedAt,
        },
        history_brm = brmDa.Select(r => new
        {
            delivery_date = r.DeliveryDate,
            price_ron_mwh = r.PriceRonMwh,
            price_eur_mwh = r.PriceEurMwh,
            price_ron_kwh = NormalizerService.RonMwhToKwh(r.PriceRonMwh),
            volume_mwh = r.VolumeMw,
        }),
        history_ttf = ttf.Select(r => new
        {
            delivery_date = r.DeliveryDate,
            price_eur_mwh = r.PriceEurMwh,
            price_ron_mwh = r.PriceRonMwh,
            price_ron_kwh = NormalizerService.RonMwhToKwh(r.PriceRonMwh),
        }),
    };

    await cache.SetAsync("gas:wholesale", payload, TimeSpan.FromMinutes(10));
    return Results.Ok(payload);
});

// =============================================================================
// 4. TRANSELECTRICA SEN LIVE
// =============================================================================
app.MapGet("/api/grid/sen", async (DbRepository repo, RedisCacheService cache, CancellationToken ct) =>
{
    var cached = await cache.GetAsync<JsonElement?>("sen:latest");
    if (cached.HasValue) return Results.Ok(cached.Value);

    var (latest, history) = await repo.GetSenPayloadAsync(ct);
    var payload = new { latest, history };
    if (latest is not null) await cache.SetAsync("sen:latest", payload, TimeSpan.FromSeconds(15));
    return Results.Ok(payload);
});

// =============================================================================
// 5. COMPARATOR OFERTE ELECTRICITATE & GAZE (cu suport live-scraped!)
// =============================================================================
app.MapGet("/api/offers", async (
    string? utility,
    string? client_type,
    string? pricing_type,
    string? zone,
    double? consumption,
    bool? include_vat,
    CatalogSyncCollector catalog,
    DbRepository repo,
    CancellationToken ct) =>
{
    var doc = catalog.LoadEnergyDoc();
    var util = utility == "gaze" ? "gaze" : "electricitate";
    var cType = client_type == "noncasnic" ? "noncasnic" : "casnic";
    var pFilter = string.IsNullOrWhiteSpace(pricing_type) ? "all" : pricing_type;
    var incVat = include_vat ?? true;
    var kwh = Math.Clamp(consumption ?? (util == "gaze" ? 1200 : 250), 10, 50_000);
    var selectedZone = doc.DistributionZones.FirstOrDefault(z => z.Id == zone) ?? doc.DistributionZones[0];

    var rawOffers = await repo.GetOffersRawAsync(util, cType, ct);
    var computed = rawOffers
        .Where(r => pFilter == "all" || (string)r["pricing_type"]! == pFilter)
        .Select(r =>
        {
            var est = NormalizerService.ComputeOfferEstimate(
                util,
                (double)r["active_energy"]!,
                (double)r["daily_sub"]!,
                selectedZone,
                kwh,
                (double)r["vat_rate"]!,
                incVat,
                doc.GasProtectionCapRonKwhWithVat,
                cType);
            var hist = JsonSerializer.Deserialize<List<OfferHistoryPoint>>((string)r["history_json"]!) ?? [];
            return new
            {
                id = (string)r["id"]!,
                provider_id = (string)r["provider_id"]!,
                provider_name = (string)r["provider_name"]!,
                provider_website = (string)r["provider_website"]!,
                utility_type = (string)r["utility_type"]!,
                name = (string)r["name"]!,
                client_type = (string)r["client_type"]!,
                pricing_type = (string)r["pricing_type"]!,
                contract_months = (int)r["contract_months"]!,
                valid_from = (string)r["valid_from"]!,
                valid_to = (string?)r["valid_to"],
                source_url = (string)r["source_url"]!,
                approval_ref = (string?)r["approval_ref"],
                notes = (string)r["notes"]!,
                scrape_status = (string)r["scrape_status"]!,
                content_hash = (string)r["content_hash"]!,
                version_no = (int)r["version_no"]!,
                fetched_at = (string)r["fetched_at"]!,
                history = hist,
                estimate = est,
            };
        })
        .OrderBy(x => x.estimate.EstimatedMonthlyBillRon)
        .ToList();

    var cheapest = computed.FirstOrDefault()?.estimate.EstimatedMonthlyBillRon ?? 0;
    var ranked = computed.Select((x, i) => new
    {
        x.id, x.provider_id, x.provider_name, x.provider_website, x.utility_type, x.name,
        x.client_type, x.pricing_type, x.contract_months, x.valid_from, x.valid_to,
        x.source_url, x.approval_ref, x.notes, x.scrape_status, x.content_hash,
        x.version_no, x.fetched_at, x.history, x.estimate,
        rank = i + 1,
        diff_vs_cheapest_ron = NormalizerService.Round(x.estimate.EstimatedMonthlyBillRon - cheapest, 2),
    });

    return Results.Ok(new
    {
        utility = util,
        client_type = cType,
        pricing_type = pFilter,
        consumption_kwh = kwh,
        include_vat = incVat,
        vat_rate = doc.VatRate,
        gas_protection_ref = doc.GasProtectionRef,
        gas_protection_cap_ron_kwh_with_vat = doc.GasProtectionCapRonKwhWithVat,
        selected_zone = selectedZone,
        distribution_zones = doc.DistributionZones,
        last_curated_at = doc.LastCuratedAt,
        offers = ranked,
    });
});

// =============================================================================
// 6. APĂ & CANAL — 42/42 JUDEȚE + GEOJSON
// =============================================================================
var romaniaGeoJson = app.Services.GetRequiredService<CatalogSyncCollector>().LoadRomaniaGeoJson();

app.MapGet("/api/water", async (CatalogSyncCollector catalog, DbRepository repo, RedisCacheService cache, CancellationToken ct) =>
{
    var cached = await cache.GetAsync<JsonElement?>("water:all");
    if (cached.HasValue) return Results.Ok(cached.Value);

    var doc = catalog.LoadWaterDoc();
    var ops = doc.Operators
        .Select(o => NormalizerService.NormalizeWaterOperator(o, doc.VatRate))
        .OrderBy(o => o.TotalWithVat)
        .ToList();

    var byCounty = new Dictionary<string, NormalizedWaterOperatorDto>(StringComparer.Ordinal);
    foreach (var op in ops)
    {
        foreach (var county in op.Counties) byCounty[county] = op;
    }

    var snap = await repo.GetLatestSnapshotForSourceAsync("anrsc-water-tariffs", ct);
    var payload = new
    {
        vat_rate = doc.VatRate,
        last_curated_at = doc.LastCuratedAt,
        methodology = doc.Methodology,
        summary = new
        {
            operator_count = ops.Count,
            covered_counties = byCounty.Count,
            total_counties = 42,
            avg_total_with_vat = NormalizerService.Round(ops.Average(o => o.TotalWithVat), 2),
            avg_total_no_vat = NormalizerService.Round(ops.Average(o => o.TotalNoVat), 2),
            cheapest = ops.First(),
            most_expensive = ops.Last(),
        },
        snapshot = snap,
        operators = ops,
        by_county = byCounty,
    };

    await cache.SetAsync("water:all", payload, TimeSpan.FromMinutes(15));
    return Results.Ok(payload);
});

app.MapGet("/api/water/geojson", () => Results.Text(romaniaGeoJson, "application/geo+json; charset=utf-8"));

// =============================================================================
// 7. RAW SNAPSHOTS (AUDIT SHA-256)
// =============================================================================
app.MapGet("/api/snapshots", async (int? limit, DbRepository repo, CancellationToken ct) =>
{
    var lim = Math.Clamp(limit ?? 25, 1, 100);
    return Results.Ok(new { items = await repo.GetSnapshotsAsync(lim, ct) });
});

app.MapGet("/api/snapshots/{id:long}", async (long id, DbRepository repo, CancellationToken ct) =>
{
    var snap = await repo.GetSnapshotByIdAsync(id, ct);
    return snap is null ? Results.NotFound(new { error = "Snapshot inexistent" }) : Results.Ok(snap);
});

// =============================================================================
// 8. ALERTE LIVE
// =============================================================================
app.MapGet("/api/alerts", async (DbRepository repo, CancellationToken ct) =>
{
    var rules = await repo.GetAlertRulesAsync(ct);
    var events = await repo.GetAlertEventsAsync(40, ct);
    return Results.Ok(new { rules, events });
});

app.MapPost("/api/alerts", async (CreateAlertRequest req, DbRepository repo, CollectorSchedulerHostedService sched, CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(req.Name) || string.IsNullOrWhiteSpace(req.Metric) || string.IsNullOrWhiteSpace(req.Operator))
        return Results.BadRequest(new { error = "Câmpuri obligatorii lipsă" });
    var created = await repo.CreateAlertRuleAsync(req, ct);
    await sched.EvaluateLiveAlertsAsync(ct);
    return Results.Created($"/api/alerts/{created.Id}", created);
});

app.MapPatch("/api/alerts/{id}", async (string id, PatchAlertRequest req, DbRepository repo, CancellationToken ct) =>
{
    if (!req.Enabled.HasValue) return Results.BadRequest(new { error = "enabled lipsă" });
    var updated = await repo.ToggleAlertRuleAsync(id, req.Enabled.Value, ct);
    return updated is null ? Results.NotFound(new { error = "Regulă inexistentă" }) : Results.Ok(updated);
});

app.MapDelete("/api/alerts/{id}", async (string id, DbRepository repo, CancellationToken ct) =>
{
    await repo.DeleteAlertRuleAsync(id, ct);
    return Results.Ok(new { deleted = id });
});

app.MapPost("/api/alerts/{id}/test", async (string id, DbRepository repo, SseBroadcaster sse, CancellationToken ct) =>
{
    var rule = await repo.GetAlertRuleByIdAsync(id, ct);
    if (rule is null) return Results.NotFound(new { error = "Regulă inexistentă" });
    var msg = $"[TEST {rule.Channel.ToUpperInvariant()}] {rule.Name} — notificare simulată către {rule.Target ?? "canal intern"}.";
    var ev = await repo.InsertAlertEventAsync(rule, rule.Threshold, msg, ct);
    sse.Broadcast("alert_triggered", ev);
    return Results.Ok(ev);
});

// =============================================================================
// 9. DECLANȘARE MANUALĂ COLLECTORI
// =============================================================================
app.MapPost("/api/collectors/{name}/run", async (
    string name,
    OpcomPzuCollector opcom,
    EntsoeCollector entsoe,
    BrmGasCollector brmGas,
    TranselectricaCollector sen,
    SupplierScraperCollector scraper,
    FxRateCollector fx,
    CatalogSyncCollector catalog,
    CollectorSchedulerHostedService sched,
    CancellationToken ct) =>
{
    object result = name switch
    {
        "opcom-pzu" => await opcom.RunAsync(6, ct),
        "entsoe-ro" => await entsoe.RunAsync(ct),
        "brm-gas" => await brmGas.RunAsync(ct),
        "transelectrica-sen" => await sen.RunAsync(ct),
        "supplier-scraper" => await scraper.RunAsync(ct),
        "fx-eur-ron" => await fx.RunAsync(ct),
        "anre-offers-catalog" or "anrsc-water-tariffs" or "catalog" => await catalog.RunAsync(ct),
        _ => new { error = $"Collector necunoscut: {name}" },
    };

    await sched.EvaluateLiveAlertsAsync(ct);
    return Results.Ok(new { collector = name, result });
});

app.Run();

static string NormalizePgConnectionString(string raw)
{
    if (!raw.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase) &&
        !raw.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase))
    {
        return raw;
    }
    var uri = new Uri(raw);
    var userInfo = uri.UserInfo.Split(':', 2);
    var isLocal = uri.Host is "localhost" or "127.0.0.1" or "timescaledb";
    var b = new NpgsqlConnectionStringBuilder
    {
        Host = uri.Host,
        Port = uri.Port > 0 ? uri.Port : 5432,
        Database = uri.AbsolutePath.TrimStart('/'),
        Username = Uri.UnescapeDataString(userInfo[0]),
        Password = userInfo.Length > 1 ? Uri.UnescapeDataString(userInfo[1]) : "",
        SslMode = isLocal ? SslMode.Disable : SslMode.Prefer,
        Pooling = true,
    };

    if (!string.IsNullOrWhiteSpace(uri.Query))
    {
        foreach (var pair in uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var kv = pair.Split('=', 2);
            if (kv.Length == 2 && kv[0].Equals("sslmode", StringComparison.OrdinalIgnoreCase))
            {
                if (Enum.TryParse<SslMode>(kv[1], ignoreCase: true, out var parsedMode))
                    b.SslMode = parsedMode;
            }
        }
    }
    return b.ConnectionString;
}
