using System.Text.Json.Serialization;
using UtilitatiRo.Api.Models;

namespace UtilitatiRo.Api.Services;

public sealed record OfferEstimateDto(
    [property: JsonPropertyName("monthly_kwh")] double MonthlyKwh,
    [property: JsonPropertyName("vat_rate")] double VatRate,
    [property: JsonPropertyName("include_vat")] bool IncludeVat,
    [property: JsonPropertyName("components_ron_kwh_no_vat")] ComponentsUnitDto ComponentsRonKwhNoVat,
    [property: JsonPropertyName("components_monthly_ron")] ComponentsMonthlyDto ComponentsMonthlyRon,
    [property: JsonPropertyName("daily_subscription_no_vat")] double DailySubscriptionNoVat,
    [property: JsonPropertyName("daily_subscription_with_vat")] double DailySubscriptionWithVat,
    [property: JsonPropertyName("unit_with_vat_no_sub")] double UnitWithVatNoSub,
    [property: JsonPropertyName("effective_price_per_kwh")] double EffectivePricePerKwh,
    [property: JsonPropertyName("contractual_price_per_kwh")] double ContractualPricePerKwh,
    [property: JsonPropertyName("estimated_monthly_bill_ron")] double EstimatedMonthlyBillRon,
    [property: JsonPropertyName("contractual_monthly_bill_ron")] double ContractualMonthlyBillRon,
    [property: JsonPropertyName("gas_cap_applied")] bool GasCapApplied,
    [property: JsonPropertyName("gas_cap_savings_ron")] double GasCapSavingsRon);

public sealed record ComponentsUnitDto(
    [property: JsonPropertyName("energie")] double Energie,
    [property: JsonPropertyName("distributie")] double Distributie,
    [property: JsonPropertyName("transport_taxe")] double TransportTaxe,
    [property: JsonPropertyName("total_fara_abonament")] double TotalFaraAbonament);

public sealed record ComponentsMonthlyDto(
    [property: JsonPropertyName("energie")] double Energie,
    [property: JsonPropertyName("distributie")] double Distributie,
    [property: JsonPropertyName("transport_taxe")] double TransportTaxe,
    [property: JsonPropertyName("abonament")] double Abonament,
    [property: JsonPropertyName("subtotal_fara_tva")] double SubtotalFaraTva,
    [property: JsonPropertyName("tva")] double Tva);

public sealed record NormalizedWaterOperatorDto(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("city")] string City,
    [property: JsonPropertyName("region")] string Region,
    [property: JsonPropertyName("counties")] List<string> Counties,
    [property: JsonPropertyName("water_no_vat")] double WaterNoVat,
    [property: JsonPropertyName("sewerage_no_vat")] double SewerageNoVat,
    [property: JsonPropertyName("water_with_vat")] double WaterWithVat,
    [property: JsonPropertyName("sewerage_with_vat")] double SewerageWithVat,
    [property: JsonPropertyName("total_no_vat")] double TotalNoVat,
    [property: JsonPropertyName("total_with_vat")] double TotalWithVat,
    [property: JsonPropertyName("vat_rate")] double VatRate,
    [property: JsonPropertyName("yoy_change_pct")] double? YoyChangePct,
    [property: JsonPropertyName("effective_from")] string EffectiveFrom,
    [property: JsonPropertyName("approval_ref")] string ApprovalRef,
    [property: JsonPropertyName("source_url")] string SourceUrl,
    [property: JsonPropertyName("history")] List<WaterHistoryPoint> History);

public static class NormalizerService
{
    public const double EnergyVatRate = 0.21;
    public const double WaterVatRate = 0.11;

    public static double Round(double value, int decimals = 4) =>
        Math.Round(value, decimals, MidpointRounding.AwayFromZero);

    public static double RonMwhToKwh(double ronMwh) => Round(ronMwh / 1000.0, 4);

    public static double? RonToEur(double ron, double fxEurRon) =>
        fxEurRon > 0 ? Round(ron / fxEurRon, 2) : null;

    public static OfferEstimateDto ComputeOfferEstimate(
        string utilityType,
        double activeEnergyNoVat,
        double dailySubscriptionNoVat,
        DistributionZoneDto zone,
        double monthlyKwh,
        double vatRate = EnergyVatRate,
        bool includeVat = true,
        double gasProtectionCapWithVat = 0.31,
        string clientType = "casnic",
        int daysInMonth = 30)
    {
        var kwh = Math.Max(1.0, monthlyKwh);
        var distNoVat = utilityType == "electricitate" ? zone.ElectricityDistNoVat : zone.GasDistNoVat;
        var transportNoVat = utilityType == "electricitate" ? zone.ElectricityTransportTaxesNoVat : zone.GasTransportNoVat;

        var unitNoVat = activeEnergyNoVat + distNoVat + transportNoVat;
        var unitWithVat = unitNoVat * (1.0 + vatRate);

        var subMonthlyNoVat = dailySubscriptionNoVat * daysInMonth;
        var energyCostNoVat = activeEnergyNoVat * kwh;
        var distCostNoVat = distNoVat * kwh;
        var transportCostNoVat = transportNoVat * kwh;

        var contractualSubNoVat = energyCostNoVat + distCostNoVat + transportCostNoVat + subMonthlyNoVat;
        var contractualVat = contractualSubNoVat * vatRate;
        var contractualTotalWithVat = contractualSubNoVat + contractualVat;

        var gasCapApplied = false;
        var finalTotalWithVat = contractualTotalWithVat;
        var finalSubNoVat = contractualSubNoVat;
        var finalVat = contractualVat;

        if (utilityType == "gaze" && clientType == "casnic" && gasProtectionCapWithVat > 0)
        {
            var cappedTotalWithVat = gasProtectionCapWithVat * kwh;
            if (cappedTotalWithVat < contractualTotalWithVat)
            {
                gasCapApplied = true;
                finalTotalWithVat = cappedTotalWithVat;
                finalSubNoVat = cappedTotalWithVat / (1.0 + vatRate);
                finalVat = finalTotalWithVat - finalSubNoVat;
            }
        }

        var displayedTotal = includeVat ? finalTotalWithVat : finalSubNoVat;
        var contractualDisplayed = includeVat ? contractualTotalWithVat : contractualSubNoVat;

        return new OfferEstimateDto(
            MonthlyKwh: kwh,
            VatRate: vatRate,
            IncludeVat: includeVat,
            ComponentsRonKwhNoVat: new ComponentsUnitDto(
                Round(activeEnergyNoVat, 4),
                Round(distNoVat, 4),
                Round(transportNoVat, 4),
                Round(unitNoVat, 4)),
            ComponentsMonthlyRon: new ComponentsMonthlyDto(
                Round(energyCostNoVat, 2),
                Round(distCostNoVat, 2),
                Round(transportCostNoVat, 2),
                Round(subMonthlyNoVat, 2),
                Round(finalSubNoVat, 2),
                Round(finalVat, 2)),
            DailySubscriptionNoVat: Round(dailySubscriptionNoVat, 4),
            DailySubscriptionWithVat: Round(dailySubscriptionNoVat * (1.0 + vatRate), 4),
            UnitWithVatNoSub: Round(unitWithVat, 4),
            EffectivePricePerKwh: Round(displayedTotal / kwh, 4),
            ContractualPricePerKwh: Round(contractualDisplayed / kwh, 4),
            EstimatedMonthlyBillRon: Round(displayedTotal, 2),
            ContractualMonthlyBillRon: Round(contractualDisplayed, 2),
            GasCapApplied: gasCapApplied,
            GasCapSavingsRon: gasCapApplied ? Round(contractualDisplayed - displayedTotal, 2) : 0.0);
    }

    public static NormalizedWaterOperatorDto NormalizeWaterOperator(
        WaterOperatorSeedDto op,
        double vatRate = WaterVatRate)
    {
        var waterWithVat = Round(op.WaterNoVat * (1.0 + vatRate), 2);
        var sewerageWithVat = Round(op.SewerageNoVat * (1.0 + vatRate), 2);
        var totalNoVat = Round(op.WaterNoVat + op.SewerageNoVat, 2);
        var totalWithVat = Round(totalNoVat * (1.0 + vatRate), 2);

        double? yoyPct = null;
        if (op.History.Count >= 2)
        {
            var prev = op.History[^2];
            var prevTotal = prev.WaterNoVat + prev.SewerageNoVat;
            if (prevTotal > 0)
            {
                yoyPct = Round(((totalNoVat - prevTotal) / prevTotal) * 100.0, 1);
            }
        }

        return new NormalizedWaterOperatorDto(
            op.Id,
            op.Name,
            op.City,
            op.Region,
            op.Counties,
            op.WaterNoVat,
            op.SewerageNoVat,
            waterWithVat,
            sewerageWithVat,
            totalNoVat,
            totalWithVat,
            vatRate,
            yoyPct,
            op.EffectiveFrom,
            op.ApprovalRef,
            op.SourceUrl,
            op.History);
    }
}
