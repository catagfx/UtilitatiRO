using UtilitatiRo.Api.Services;

namespace UtilitatiRo.Api.Workers;

public sealed class CollectorSchedulerHostedService(
    CatalogSyncCollector catalog,
    FxRateCollector fx,
    TranselectricaCollector sen,
    OpcomPzuCollector opcom,
    EntsoeCollector entsoe,
    BrmGasCollector brmGas,
    SupplierScraperCollector scraper,
    DbRepository repo,
    AlertEngineService alertEngine,
    SseBroadcaster sse,
    IConfiguration config,
    ILogger<CollectorSchedulerHostedService> logger) : BackgroundService
{
    // Intervalul colectorului SEN. Implicit 15 minute: fiecare rulare scrie de
    // mai multe ori în baza de date, iar un interval sub pragul de scale-to-zero
    // al Neon (5 minute) ține compute-ul treaz non-stop și consumă cota gratuită
    // de CU-ore. Pentru dezvoltare locală se poate seta
    // SEN_COLLECT_INTERVAL_SECONDS=20 pentru telemetrie aproape live.
    private TimeSpan SenInterval
    {
        get
        {
            var raw = config["SEN_COLLECT_INTERVAL_SECONDS"]
                      ?? Environment.GetEnvironmentVariable("SEN_COLLECT_INTERVAL_SECONDS");
            return int.TryParse(raw, out var seconds) && seconds >= 5
                ? TimeSpan.FromSeconds(seconds)
                : TimeSpan.FromMinutes(15);
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Așteptăm până PostgreSQL/TimescaleDB este gata și asigurăm schema (compatibil Render/Neon gol)
        for (var attempt = 1; attempt <= 15 && !stoppingToken.IsCancellationRequested; attempt++)
        {
            try
            {
                await repo.EnsureSchemaAsync(logger, stoppingToken);
                break;
            }
            catch (Exception ex)
            {
                logger.LogInformation("Aștept conexiunea PostgreSQL (încercarea {Attempt}/15): {Msg}", attempt, ex.Message);
                await Task.Delay(2000, stoppingToken);
            }
        }

        // 1. Bootstrap inițial: catalog -> FX -> SEN -> OPCOM (7 zile) -> ENTSO-E -> Scraper furnizori
        await catalog.RunAsync(stoppingToken);
        await fx.RunAsync(stoppingToken);
        await sen.RunAsync(stoppingToken);
        await opcom.RunAsync(backfillDays: 6, stoppingToken);
        await entsoe.RunAsync(stoppingToken);
        await brmGas.RunAsync(stoppingToken);
        await scraper.RunAsync(stoppingToken);
        await EvaluateLiveAlertsAsync(stoppingToken);

        // 2. Bucle paralele de colectare
        var senLoop = RunPeriodicAsync(SenInterval, async ct =>
        {
            var res = await sen.RunAsync(ct);
            if (res.Ok) await EvaluateLiveAlertsAsync(ct);
        }, stoppingToken);

        var opcomLoop = RunPeriodicAsync(TimeSpan.FromMinutes(15), async ct =>
        {
            await opcom.RunAsync(backfillDays: 2, ct);
            await EvaluateLiveAlertsAsync(ct);
        }, stoppingToken);

        var entsoeLoop = RunPeriodicAsync(TimeSpan.FromHours(1), async ct =>
        {
            await entsoe.RunAsync(ct);
            await brmGas.RunAsync(ct);
        }, stoppingToken);

        var scraperLoop = RunPeriodicAsync(TimeSpan.FromHours(6), async ct =>
        {
            await fx.RunAsync(ct);
            await scraper.RunAsync(ct);
        }, stoppingToken);

        var heartbeatLoop = RunPeriodicAsync(TimeSpan.FromSeconds(25), ct =>
        {
            sse.Broadcast("heartbeat", new { ts = DateTimeOffset.UtcNow.ToString("O"), sse_clients = sse.ClientCount });
            return Task.CompletedTask;
        }, stoppingToken);

        await Task.WhenAll(senLoop, opcomLoop, entsoeLoop, scraperLoop, heartbeatLoop);
    }

    public async Task EvaluateLiveAlertsAsync(CancellationToken ct)
    {
        try
        {
            var today = OpcomPzuCollector.GetBucharestDate(0).ToString("yyyy-MM-dd");
            var prices = await repo.GetMarketPricesAsync(today, "OPCOM_PZU_PT15M", ct);
            var roNow = TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, OpcomPzuCollector.BucharestTz);
            var interval15 = roNow.Hour * 4 + roNow.Minute / 15 + 1;
            var current = prices.FirstOrDefault(p => p.IntervalIndex == interval15) ?? prices.LastOrDefault();
            var (latestSen, _) = await repo.GetSenPayloadAsync(ct);

            var metrics = new Dictionary<string, double?>
            {
                ["pzu_ron_mwh"] = current?.PriceRonMwh,
                ["pzu_eur_mwh"] = current?.PriceEurMwh,
                ["sen_balance_mw"] = latestSen?.BalanceMw,
            };

            await alertEngine.EvaluateAsync(metrics, ct);
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning(ex, "Eroare evaluare alerte");
        }
    }

    private async Task RunPeriodicAsync(TimeSpan interval, Func<CancellationToken, Task> action, CancellationToken ct)
    {
        using var timer = new PeriodicTimer(interval);
        while (!ct.IsCancellationRequested && await timer.WaitForNextTickAsync(ct))
        {
            try
            {
                await action(ct);
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                logger.LogWarning(ex, "Eroare ciclu scheduler ({Interval})", interval);
            }
        }
    }
}
