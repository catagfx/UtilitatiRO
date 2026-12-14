using System.Collections.Concurrent;
using System.Text.Json;
using System.Threading.Channels;

namespace UtilitatiRo.Api.Services;

public sealed class SseBroadcaster
{
    private readonly ConcurrentDictionary<Guid, Channel<string>> _clients = new();

    public int ClientCount => _clients.Count;

    public (Guid Id, ChannelReader<string> Reader) Subscribe()
    {
        var id = Guid.NewGuid();
        var channel = Channel.CreateBounded<string>(new BoundedChannelOptions(64)
        {
            FullMode = BoundedChannelFullMode.DropOldest,
            SingleReader = true,
            SingleWriter = false,
        });
        _clients[id] = channel;
        return (id, channel.Reader);
    }

    public void Unsubscribe(Guid id)
    {
        if (_clients.TryRemove(id, out var ch))
        {
            ch.Writer.TryComplete();
        }
    }

    public void Broadcast(string eventName, object payload)
    {
        var json = JsonSerializer.Serialize(payload);
        var frame = $"event: {eventName}\ndata: {json}\n\n";
        foreach (var (_, ch) in _clients)
        {
            ch.Writer.TryWrite(frame);
        }
    }
}
