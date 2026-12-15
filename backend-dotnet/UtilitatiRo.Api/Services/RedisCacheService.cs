using System.Text.Json;
using StackExchange.Redis;

namespace UtilitatiRo.Api.Services;

/// <summary>
/// Strat de cache Redis cu fallback grațios și metrici hit/miss expuse în /health.
/// </summary>
public sealed class RedisCacheService : IDisposable
{
    private readonly IConnectionMultiplexer? _mux;
    private readonly ILogger<RedisCacheService> _logger;
    private long _hits;
    private long _misses;

    public bool IsConnected => _mux is { IsConnected: true };
    public long Hits => Interlocked.Read(ref _hits);
    public long Misses => Interlocked.Read(ref _misses);

    public RedisCacheService(IConfiguration config, ILogger<RedisCacheService> logger)
    {
        _logger = logger;
        var connStr = config.GetConnectionString("Redis") ?? config["REDIS_URL"];
        if (string.IsNullOrWhiteSpace(connStr)) return;

        try
        {
            ConfigurationOptions options;
            if (connStr.StartsWith("redis://", StringComparison.OrdinalIgnoreCase) ||
                connStr.StartsWith("rediss://", StringComparison.OrdinalIgnoreCase))
            {
                var uri = new Uri(connStr);
                options = new ConfigurationOptions
                {
                    AbortOnConnectFail = false,
                    ConnectTimeout = 3000,
                    Ssl = uri.Scheme.Equals("rediss", StringComparison.OrdinalIgnoreCase),
                };
                options.EndPoints.Add(uri.Host, uri.Port > 0 ? uri.Port : 6379);
                if (!string.IsNullOrEmpty(uri.UserInfo))
                {
                    var parts = uri.UserInfo.Split(':', 2);
                    if (parts.Length == 2)
                    {
                        if (!string.IsNullOrEmpty(parts[0])) options.User = Uri.UnescapeDataString(parts[0]);
                        options.Password = Uri.UnescapeDataString(parts[1]);
                    }
                    else
                    {
                        options.Password = Uri.UnescapeDataString(parts[0]);
                    }
                }
            }
            else
            {
                options = ConfigurationOptions.Parse(connStr);
                options.AbortOnConnectFail = false;
                options.ConnectTimeout = 3000;
            }

            _mux = ConnectionMultiplexer.Connect(options);
            _logger.LogInformation("Redis cache configurat ({Endpoints})", string.Join(',', options.EndPoints));
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Redis indisponibil; continuăm fără cache extern");
        }
    }

    public async Task<T?> GetAsync<T>(string key)
    {
        if (!IsConnected || _mux is null) return default;
        try
        {
            var db = _mux.GetDatabase();
            var raw = await db.StringGetAsync(key);
            if (!raw.HasValue)
            {
                Interlocked.Increment(ref _misses);
                return default;
            }
            Interlocked.Increment(ref _hits);
            return JsonSerializer.Deserialize<T>(raw.ToString());
        }
        catch
        {
            return default;
        }
    }

    public async Task SetAsync<T>(string key, T value, TimeSpan ttl)
    {
        if (!IsConnected || _mux is null) return;
        try
        {
            var db = _mux.GetDatabase();
            var json = JsonSerializer.Serialize(value);
            await db.StringSetAsync(key, json, ttl);
        }
        catch
        {
            // Nu blocăm cererea dacă Redis nu răspunde momentan
        }
    }

    public async Task InvalidatePrefixAsync(params string[] exactKeys)
    {
        if (!IsConnected || _mux is null) return;
        try
        {
            var db = _mux.GetDatabase();
            foreach (var k in exactKeys)
            {
                await db.KeyDeleteAsync(k);
            }
        }
        catch
        {
            // ignore
        }
    }

    public void Dispose() => _mux?.Dispose();
}
