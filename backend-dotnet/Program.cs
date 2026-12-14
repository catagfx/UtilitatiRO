using UtilitatiRo.Api.Workers;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddOpenApi();
builder.Services.AddHttpClient("opcom", c =>
{
    c.DefaultRequestHeaders.UserAgent.ParseAdd("UtilitatiRO-DotNet/0.1 (+public-data)");
    c.Timeout = TimeSpan.FromSeconds(15);
});
builder.Services.AddHostedService<OpcomPzuWorker>();

var app = builder.Build();
app.MapOpenApi();

app.MapGet("/health", () => Results.Ok(new
{
    status = "ok",
    runtime = "ASP.NET Core 9 + TimescaleDB",
    timestamp = DateTimeOffset.UtcNow,
}));

app.Run();
