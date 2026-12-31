using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using OrderTracker.Api;

var builder = WebApplication.CreateBuilder(args);

builder.WebHost.ConfigureKestrel(o =>
{
    o.AddServerHeader = false;
    o.Limits.MaxRequestBodySize = 3_000_000; // the biggest report Meta sends
});

builder.Services.AddDbContextPool<AppDb>(o => o.UseSqlServer(
    builder.Configuration.GetConnectionString("Default"),
    // Azure SQL drops connections now and then. Try again instead of showing an error.
    sql => sql.EnableRetryOnFailure().UseQuerySplittingBehavior(QuerySplittingBehavior.SplitQuery)));

builder.Services.ConfigureHttpJsonOptions(o =>
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter(allowIntegerValues: false)));
builder.Services.AddProblemDetails(o => o.CustomizeProblemDetails = c =>
{
    if (c.Exception is DbUpdateConcurrencyException)
        c.ProblemDetails.Detail = "Someone else changed this at the same time. Refresh the page and try again.";
});
// Safe with https here: the login cookie is never sent with a request from another site.
builder.Services.AddResponseCompression(o => o.EnableForHttps = true);

// /home is the only folder in Azure that survives an update. The keys keep everyone logged in.
if (Environment.GetEnvironmentVariable("WEBSITE_INSTANCE_ID") is { Length: > 0 })
    builder.Services.AddDataProtection().SetApplicationName("shop").PersistKeysToFileSystem(new("/home/login-keys"));
builder.AddShopLogin();

builder.Services.Configure<WhatsAppOptions>(builder.Configuration.GetSection("WhatsApp"));
builder.Services.AddHttpClient("whatsapp", c => c.Timeout = TimeSpan.FromSeconds(30));
builder.Services.AddHostedService<WhatsAppSender>();

// Limits per visitor, so nobody can guess phone numbers or passwords by trying thousands of times.
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = 429;
    o.AddPolicy("track", http => PerMinute(http, 20));
    // Nobody can guess these links, and many phones on one mobile network share an address.
    o.AddPolicy("link", http => PerMinute(http, 300));
    o.AddPolicy("login", http => PerMinute(http, 5));
});

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDb>().Database;
    var usual = db.GetCommandTimeout();
    db.SetCommandTimeout(TimeSpan.FromMinutes(15)); // changing a big table takes longer than the usual 30 seconds
    await db.MigrateAsync();
    db.SetCommandTimeout(usual); // this connection goes back to the pool
}

app.UseExceptionHandler(new ExceptionHandlerOptions
{
    // Unreadable input is the caller's mistake (400), not a server error (500).
    StatusCodeSelector = ex => ex switch
    {
        BadHttpRequestException bad => bad.StatusCode,
        DbUpdateConcurrencyException => 409,
        _ => 500
    }
});
if (!app.Environment.IsDevelopment()) app.UseHsts();
app.Use((http, next) =>
{
    http.Response.Headers.XContentTypeOptions = "nosniff";
    http.Response.Headers.XFrameOptions = "DENY";
    http.Response.Headers.ContentSecurityPolicy =
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; " +
        "base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
    http.Response.Headers["X-Robots-Tag"] = "noindex"; // orders do not belong in Google
    http.Response.Headers["Referrer-Policy"] = "no-referrer"; // keeps tracking links private
    if (http.Request.Path.StartsWithSegments("/api")) http.Response.Headers.CacheControl = "no-store";
    return next();
});

// In Azure the built Angular site is in wwwroot. Locally "ng serve" serves it instead.
app.UseResponseCompression();
var files = new StaticFileOptions
{
    // Built files have a code in their name that changes with their content, so browsers can keep them.
    OnPrepareResponse = c => c.Context.Response.Headers.CacheControl =
        Regex.IsMatch(c.File.Name, @"-[A-Z0-9]{8}\.\w+$") ? "public, max-age=31536000, immutable" : "no-cache"
};
app.UseDefaultFiles();
app.UseStaticFiles(files);

app.UseRouting();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

// Azure asks this every minute. It is only fine when the database answers too.
app.MapGet("/health", async (AppDb db, CancellationToken stop) =>
    await db.Database.CanConnectAsync(stop) ? Results.Text("ok") : Results.StatusCode(503));

app.MapGet("/api/store", (IConfiguration config) => new
{
    name = config["Store:Name"],
    phone = config["Store:Phone"],
    countryCode = config["Store:CountryCode"],
    address = config["Store:Address"],
    hours = config["Store:Hours"],
    mapUrl = config["Store:MapUrl"]
});
app.MapAuth();
app.MapOrders();
app.MapShop();
app.MapWhatsApp();

app.Map("/api/{**rest}", () => Results.NotFound());
app.MapFallbackToFile("index.html", files); // Angular handles every other address

app.Run();

static RateLimitPartition<string> PerMinute(HttpContext http, int limit) =>
    RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new() { PermitLimit = limit, Window = TimeSpan.FromMinutes(1) });

