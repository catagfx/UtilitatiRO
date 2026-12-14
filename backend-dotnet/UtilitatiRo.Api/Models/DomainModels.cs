using System.Text.Json.Serialization;

namespace UtilitatiRo.Api.Models;

public sealed record DistributionZoneDto(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("region")] string Region,
    [property: JsonPropertyName("electricity_dist_no_vat")] double ElectricityDistNoVat,
    [property: JsonPropertyName("electricity_transport_taxes_no_vat")] double ElectricityTransportTaxesNoVat,
    [property: JsonPropertyName("gas_dist_no_vat")] double GasDistNoVat,
    [property: JsonPropertyName("gas_transport_no_vat")] double GasTransportNoVat);

public sealed record ProviderSeedDto(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("utility_type")] string UtilityType,
    [property: JsonPropertyName("region")] string Region,
    [property: JsonPropertyName("website_url")] string WebsiteUrl);

public sealed record OfferHistoryPoint(
    [property: JsonPropertyName("date")] string Date,
    [property: JsonPropertyName("active_energy_no_vat")] double ActiveEnergyNoVat,
    [property: JsonPropertyName("daily_subscription_no_vat")] double DailySubscriptionNoVat);

public sealed record OfferSeedDto(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("provider_id")] string ProviderId,
    [property: JsonPropertyName("utility_type")] string UtilityType,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("client_type")] string ClientType,
    [property: JsonPropertyName("pricing_type")] string PricingType,
    [property: JsonPropertyName("contract_months")] int ContractMonths,
    [property: JsonPropertyName("valid_from")] string ValidFrom,
    [property: JsonPropertyName("valid_to")] string? ValidTo,
    [property: JsonPropertyName("source_url")] string SourceUrl,
    [property: JsonPropertyName("active_energy_no_vat")] double ActiveEnergyNoVat,
    [property: JsonPropertyName("daily_subscription_no_vat")] double DailySubscriptionNoVat,
    [property: JsonPropertyName("notes")] string Notes,
    [property: JsonPropertyName("history")] List<OfferHistoryPoint> History);

public sealed record EnergyOffersDocument(
    [property: JsonPropertyName("schema_version")] string SchemaVersion,
    [property: JsonPropertyName("vat_rate")] double VatRate,
    [property: JsonPropertyName("last_curated_at")] string LastCuratedAt,
    [property: JsonPropertyName("gas_protection_cap_ron_kwh_with_vat")] double GasProtectionCapRonKwhWithVat,
    [property: JsonPropertyName("gas_protection_ref")] string GasProtectionRef,
    [property: JsonPropertyName("distribution_zones")] List<DistributionZoneDto> DistributionZones,
    [property: JsonPropertyName("providers")] List<ProviderSeedDto> Providers,
    [property: JsonPropertyName("offers")] List<OfferSeedDto> Offers);

public sealed record WaterHistoryPoint(
    [property: JsonPropertyName("effective_from")] string EffectiveFrom,
    [property: JsonPropertyName("water_no_vat")] double WaterNoVat,
    [property: JsonPropertyName("sewerage_no_vat")] double SewerageNoVat,
    [property: JsonPropertyName("approval_ref")] string ApprovalRef);

public sealed record WaterOperatorSeedDto(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("city")] string City,
    [property: JsonPropertyName("region")] string Region,
    [property: JsonPropertyName("counties")] List<string> Counties,
    [property: JsonPropertyName("water_no_vat")] double WaterNoVat,
    [property: JsonPropertyName("sewerage_no_vat")] double SewerageNoVat,
    [property: JsonPropertyName("effective_from")] string EffectiveFrom,
    [property: JsonPropertyName("approval_ref")] string ApprovalRef,
    [property: JsonPropertyName("source_url")] string SourceUrl,
    [property: JsonPropertyName("history")] List<WaterHistoryPoint> History);

public sealed record WaterTariffsDocument(
    [property: JsonPropertyName("schema_version")] string SchemaVersion,
    [property: JsonPropertyName("vat_rate")] double VatRate,
    [property: JsonPropertyName("currency")] string Currency,
    [property: JsonPropertyName("unit")] string Unit,
    [property: JsonPropertyName("last_curated_at")] string LastCuratedAt,
    [property: JsonPropertyName("methodology")] string Methodology,
    [property: JsonPropertyName("operators")] List<WaterOperatorSeedDto> Operators);

public sealed record MarketPriceRow(
    [property: JsonPropertyName("ts")] string Ts,
    [property: JsonPropertyName("delivery_date")] string DeliveryDate,
    [property: JsonPropertyName("market")] string Market,
    [property: JsonPropertyName("interval_index")] int IntervalIndex,
    [property: JsonPropertyName("price_ron_mwh")] double PriceRonMwh,
    [property: JsonPropertyName("price_eur_mwh")] double? PriceEurMwh,
    [property: JsonPropertyName("volume_mw")] double? VolumeMw,
    [property: JsonPropertyName("buy_volume_mw")] double? BuyVolumeMw,
    [property: JsonPropertyName("sell_volume_mw")] double? SellVolumeMw,
    [property: JsonPropertyName("source")] string Source,
    [property: JsonPropertyName("fetched_at")] string FetchedAt);

public sealed record MarketSummaryRow(
    [property: JsonPropertyName("delivery_date")] string DeliveryDate,
    [property: JsonPropertyName("market")] string Market,
    [property: JsonPropertyName("base_ron_mwh")] double BaseRonMwh,
    [property: JsonPropertyName("peak_ron_mwh")] double PeakRonMwh,
    [property: JsonPropertyName("off_peak_ron_mwh")] double OffPeakRonMwh,
    [property: JsonPropertyName("total_volume_mwh")] double TotalVolumeMwh,
    [property: JsonPropertyName("storage_first2h_ron_mwh")] double? StorageFirst2hRonMwh,
    [property: JsonPropertyName("storage_last2h_ron_mwh")] double? StorageLast2hRonMwh,
    [property: JsonPropertyName("source_url")] string SourceUrl,
    [property: JsonPropertyName("fetched_at")] string FetchedAt);

public sealed record SenTelemetryRow(
    [property: JsonPropertyName("ts")] string Ts,
    [property: JsonPropertyName("grid_timestamp")] string GridTimestamp,
    [property: JsonPropertyName("consumption_mw")] int ConsumptionMw,
    [property: JsonPropertyName("production_mw")] int ProductionMw,
    [property: JsonPropertyName("balance_mw")] int BalanceMw,
    [property: JsonPropertyName("nuclear_mw")] int NuclearMw,
    [property: JsonPropertyName("gas_mw")] int GasMw,
    [property: JsonPropertyName("hydro_mw")] int HydroMw,
    [property: JsonPropertyName("wind_mw")] int WindMw,
    [property: JsonPropertyName("coal_mw")] int CoalMw,
    [property: JsonPropertyName("solar_mw")] int SolarMw,
    [property: JsonPropertyName("biomass_mw")] int BiomassMw,
    [property: JsonPropertyName("storage_mw")] int StorageMw,
    [property: JsonPropertyName("cross_border")] Dictionary<string, int> CrossBorder,
    [property: JsonPropertyName("fetched_at")] string FetchedAt);

public sealed record CollectorRunRow(
    [property: JsonPropertyName("collector_name")] string CollectorName,
    [property: JsonPropertyName("last_run_at")] string LastRunAt,
    [property: JsonPropertyName("status")] string Status,
    [property: JsonPropertyName("latency_ms")] int LatencyMs,
    [property: JsonPropertyName("records_written")] int RecordsWritten,
    [property: JsonPropertyName("last_hash")] string? LastHash,
    [property: JsonPropertyName("error_message")] string? ErrorMessage);

public sealed record RawSnapshotSummaryRow(
    [property: JsonPropertyName("id")] long Id,
    [property: JsonPropertyName("source")] string Source,
    [property: JsonPropertyName("source_url")] string SourceUrl,
    [property: JsonPropertyName("fetched_at")] string FetchedAt,
    [property: JsonPropertyName("content_hash")] string ContentHash,
    [property: JsonPropertyName("http_status")] int HttpStatus,
    [property: JsonPropertyName("byte_size")] int ByteSize,
    [property: JsonPropertyName("changed")] int Changed);

public sealed record RawSnapshotDetailRow(
    [property: JsonPropertyName("id")] long Id,
    [property: JsonPropertyName("source")] string Source,
    [property: JsonPropertyName("source_url")] string SourceUrl,
    [property: JsonPropertyName("fetched_at")] string FetchedAt,
    [property: JsonPropertyName("content_hash")] string ContentHash,
    [property: JsonPropertyName("http_status")] int HttpStatus,
    [property: JsonPropertyName("byte_size")] int ByteSize,
    [property: JsonPropertyName("changed")] int Changed,
    [property: JsonPropertyName("payload")] string Payload);

public sealed record AlertRuleRow(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("metric")] string Metric,
    [property: JsonPropertyName("operator")] string Operator,
    [property: JsonPropertyName("threshold")] double Threshold,
    [property: JsonPropertyName("channel")] string Channel,
    [property: JsonPropertyName("target")] string? Target,
    [property: JsonPropertyName("enabled")] int Enabled,
    [property: JsonPropertyName("created_at")] string CreatedAt);

public sealed record AlertEventRow(
    [property: JsonPropertyName("id")] long Id,
    [property: JsonPropertyName("rule_id")] string RuleId,
    [property: JsonPropertyName("rule_name")] string RuleName,
    [property: JsonPropertyName("channel")] string Channel,
    [property: JsonPropertyName("target")] string? Target,
    [property: JsonPropertyName("triggered_at")] string TriggeredAt,
    [property: JsonPropertyName("observed_value")] double ObservedValue,
    [property: JsonPropertyName("message")] string Message);

public sealed record CreateAlertRequest(
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("metric")] string Metric,
    [property: JsonPropertyName("operator")] string Operator,
    [property: JsonPropertyName("threshold")] double Threshold,
    [property: JsonPropertyName("channel")] string? Channel,
    [property: JsonPropertyName("target")] string? Target);

public sealed record PatchAlertRequest(
    [property: JsonPropertyName("enabled")] bool? Enabled);
