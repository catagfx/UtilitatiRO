namespace UtilitatiRo.Api.Models;

public sealed record ProviderEntity(
    string Id,
    string Name,
    string UtilityType,
    string Region,
    string WebsiteUrl,
    bool IsActive);

public sealed record OfferEntity(
    string Id,
    string ProviderId,
    string Name,
    string ClientType,
    string PricingType,
    DateOnly ValidFrom,
    DateOnly? ValidTo,
    string SourceUrl,
    string ContentHash,
    int VersionNo);

public sealed record PriceComponentEntity(
    long Id,
    string OfferId,
    string ComponentType,
    decimal Value,
    string Unit,
    string? DistributionZone,
    bool IncludesVat);

public sealed record MarketPricePoint(
    DateTimeOffset Ts,
    string Market,
    int IntervalIndex,
    decimal PriceRonMwh,
    decimal? PriceEurMwh,
    decimal? VolumeMw,
    string Source);

public sealed record RawSnapshotEntity(
    string Source,
    string SourceUrl,
    DateTimeOffset FetchedAt,
    string ContentHash,
    int HttpStatus,
    int ByteSize,
    string Payload);
