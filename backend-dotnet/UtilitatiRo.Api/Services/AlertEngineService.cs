using UtilitatiRo.Api.Models;

namespace UtilitatiRo.Api.Services;

public sealed class AlertEngineService(DbRepository repo, SseBroadcaster sse)
{
    private static readonly Dictionary<string, string> OpSymbols = new()
    {
        ["lt"] = "<",
        ["lte"] = "≤",
        ["gt"] = ">",
        ["gte"] = "≥",
    };

    private static readonly Dictionary<string, (string Label, string Unit)> MetricLabels = new()
    {
        ["pzu_ron_mwh"] = ("Preț PZU curent", "lei/MWh"),
        ["pzu_eur_mwh"] = ("Preț PZU curent (EUR)", "EUR/MWh"),
        ["elec_offer_ron_kwh"] = ("Cea mai ieftină ofertă electricitate", "lei/kWh"),
        ["gas_offer_ron_kwh"] = ("Cea mai ieftină ofertă gaze", "lei/kWh"),
        ["sen_balance_mw"] = ("Sold SEN ((-) export / (+) import)", "MW"),
    };

    public static bool Matches(double observed, string op, double threshold) => op switch
    {
        "lt" => observed < threshold,
        "lte" => observed <= threshold,
        "gt" => observed > threshold,
        "gte" => observed >= threshold,
        _ => false,
    };

    public async Task<List<AlertEventRow>> EvaluateAsync(Dictionary<string, double?> metrics, CancellationToken ct)
    {
        var rules = await repo.GetEnabledAlertRulesAsync(ct);
        var triggered = new List<AlertEventRow>();

        foreach (var rule in rules)
        {
            if (!metrics.TryGetValue(rule.Metric, out var obs) || !obs.HasValue) continue;
            if (!Matches(obs.Value, rule.Operator, rule.Threshold)) continue;
            if (await repo.HasRecentAlertEventAsync(rule.Id, 30, ct)) continue;

            var meta = MetricLabels.TryGetValue(rule.Metric, out var m) ? m : (rule.Metric, "");
            var sym = OpSymbols.GetValueOrDefault(rule.Operator, rule.Operator);
            var msg = $"{rule.Name}: {meta.Item1} a atins {obs.Value:F2} {meta.Item2} (prag {sym} {rule.Threshold:F2} {meta.Item2}).";

            var ev = await repo.InsertAlertEventAsync(rule, obs.Value, msg, ct);
            triggered.Add(ev);
            sse.Broadcast("alert_triggered", ev);
        }

        return triggered;
    }
}
