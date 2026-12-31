using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace OrderTracker.Api;

/// <summary>The keys from Meta. They live in the Azure settings, never in the code: see azure/whatsapp.ps1.</summary>
public class WhatsAppOptions
{
    public string? PhoneNumberId { get; set; }
    public string? AccessToken { get; set; }
    public string? AppSecret { get; set; }
    public string? VerifyToken { get; set; }
    public string BaseUrl { get; set; } = "https://graph.facebook.com";
    public string ApiVersion { get; set; } = "v26.0";
    public string Language { get; set; } = "en";

    /// <summary>Time to correct a wrong status before the customer gets a message.</summary>
    public int DelaySeconds { get; set; } = 60;

    /// <summary>The approved template for each status. A status that is not here sends nothing.</summary>
    public Dictionary<OrderStatus, string> Templates { get; set; } = [];

    public string[] Missing() => new[]
    {
        (PhoneNumberId, "Phone number ID"), (AccessToken, "Access token"),
        (AppSecret, "App secret"), (VerifyToken, "Verify token")
    }.Where(x => string.IsNullOrWhiteSpace(x.Item1)).Select(x => x.Item2).ToArray();
}

public record WhatsAppSwitch(bool On);

public static class WhatsApp
{
    static readonly MessageState[] Done = [MessageState.Sent, MessageState.Delivered, MessageState.Read];
    static readonly MessageState[] Waiting = [MessageState.Queued, MessageState.Sending];

    public static async Task<bool> IsOn(AppDb db, WhatsAppOptions options) =>
        options.Missing().Length == 0 && await db.Settings.AnyAsync(s => s.WhatsAppOn);

    public static WhatsAppMessage NewMessage(Order order, DateTimeOffset sendAt) =>
        new() { Status = order.Status, CreatedAt = DateTimeOffset.UtcNow, UpdatedAt = DateTimeOffset.UtcNow, SendAt = sendAt };

    public static void MapWhatsApp(this IEndpointRouteBuilder app)
    {
        var shop = app.MapGroup("/api").RequireAuthorization();

        shop.MapGet("/whatsapp", async (AppDb db, IOptionsSnapshot<WhatsAppOptions> options) =>
        {
            var since = DateTimeOffset.UtcNow.AddDays(-30);
            var recent = db.Messages.Where(m => m.CreatedAt >= since);
            return new
            {
                missing = options.Value.Missing(),
                on = await IsOn(db, options.Value),
                statuses = options.Value.Templates.Keys,
                sent = await recent.CountAsync(m => Done.Contains(m.State)),
                failed = await recent.Where(m => m.State == MessageState.Failed).OrderByDescending(m => m.Id).Take(50)
                    .Join(db.Orders, m => m.OrderId, o => o.Id, (m, o) => new { m.Id, m.OrderId, o.CustomerName, m.Problem, m.UpdatedAt })
                    .ToListAsync()
            };
        });

        shop.MapPut("/whatsapp", async (WhatsAppSwitch req, AppDb db, IOptionsSnapshot<WhatsAppOptions> options) =>
        {
            if (req.On && options.Value.Missing().Length > 0)
                return Results.Problem("Add the Meta keys first.", statusCode: 400);
            var settings = await db.Settings.SingleOrDefaultAsync();
            if (settings is null) db.Settings.Add(settings = new() { Id = 1 });
            settings.WhatsAppOn = req.On;
            await db.SaveChangesAsync();
            if (!req.On)
                await db.Messages.Where(m => m.State == MessageState.Queued).ExecuteUpdateAsync(s => s
                    .SetProperty(m => m.State, MessageState.Skipped)
                    .SetProperty(m => m.Problem, "Automatic messages were switched off."));
            return Results.NoContent();
        });

        // Sends the message for the order's present status: after a failure, or when it was never sent.
        shop.MapPost("/orders/{id:int}/whatsapp", async (int id, AppDb db, IOptionsSnapshot<WhatsAppOptions> options) =>
        {
            var order = await OrderEndpoints.Full(db).SingleOrDefaultAsync(o => o.Id == id);
            if (order is null) return Results.NotFound();
            if (!await IsOn(db, options.Value)) return Results.Problem("Automatic messages are switched off.", statusCode: 400);
            if (!order.WhatsAppUpdates) return Results.Problem("This customer has not agreed to WhatsApp updates.", statusCode: 400);
            if (!options.Value.Templates.ContainsKey(order.Status)) return Results.Problem("There is no message for this status.", statusCode: 400);
            if (order.Messages.Any(m => Waiting.Contains(m.State))
                || order.Messages.LastOrDefault(m => m.Status == order.Status) is { } last && Done.Contains(last.State))
                return Results.Problem("This message was already sent or is on its way.", statusCode: 400);

            order.Messages.Add(NewMessage(order, DateTimeOffset.UtcNow));
            await db.SaveChangesAsync();
            return Results.Ok(order);
        });

        // Meta calls these two addresses. The first proves that the address is ours.
        app.MapGet("/api/whatsapp/webhook", (HttpRequest http, IOptionsSnapshot<WhatsAppOptions> options) =>
            options.Value.VerifyToken is { Length: > 0 } token
            && http.Query["hub.mode"] == "subscribe" && Same(http.Query["hub.verify_token"].ToString(), token)
                ? Results.Text(http.Query["hub.challenge"].ToString())
                : Results.StatusCode(403));

        // The second brings delivery reports. The signature proves that they come from Meta.
        app.MapPost("/api/whatsapp/webhook", async (HttpRequest http, AppDb db, IOptionsSnapshot<WhatsAppOptions> options) =>
        {
            if (options.Value.AppSecret is not { Length: > 0 } secret || http.ContentLength is null or > 3_000_000)
                return Results.StatusCode(403);
            using var body = new MemoryStream();
            await http.Body.CopyToAsync(body);
            var expected = "sha256=" + Convert.ToHexStringLower(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), body.ToArray()));
            if (!Same(http.Headers["X-Hub-Signature-256"].ToString(), expected)) return Results.StatusCode(403);

            using var json = JsonDocument.Parse(body.ToArray());
            foreach (var status in Statuses(json.RootElement)) await Report(db, status);
            return Results.Ok();
        });
    }

    static IEnumerable<JsonElement> Statuses(JsonElement root) =>
        from entry in List(root, "entry")
        from change in List(entry, "changes")
        where change.TryGetProperty("value", out _)
        from status in List(change.GetProperty("value"), "statuses")
        select status;

    static IEnumerable<JsonElement> List(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var list) && list.ValueKind == JsonValueKind.Array
            ? list.EnumerateArray() : [];

    static async Task Report(AppDb db, JsonElement status)
    {
        var id = Text(status, "id");
        // Reports can arrive in the wrong order, so a message only moves forward.
        (MessageState State, MessageState[] From)? step = Text(status, "status") switch
        {
            "delivered" => (MessageState.Delivered, [MessageState.Sent]),
            "read" => (MessageState.Read, [MessageState.Sent, MessageState.Delivered]),
            "failed" => (MessageState.Failed, [MessageState.Sent]),
            _ => null
        };
        if (id is null || step is null) return;
        var problem = step.Value.State == MessageState.Failed ? Explain(List(status, "errors").FirstOrDefault()) : null;
        await db.Messages.Where(m => m.ProviderId == id && step.Value.From.Contains(m.State)).ExecuteUpdateAsync(s => s
            .SetProperty(m => m.State, step.Value.State)
            .SetProperty(m => m.Problem, problem)
            .SetProperty(m => m.UpdatedAt, DateTimeOffset.UtcNow));
    }

    public static int Code(JsonElement error) =>
        error.ValueKind == JsonValueKind.Object && error.TryGetProperty("code", out var c) && c.TryGetInt32(out var code) ? code : -1;

    /// <summary>Meta's error in plain words, with its number for looking it up.</summary>
    public static string Explain(JsonElement error)
    {
        var code = Code(error);
        var text = code switch
        {
            0 or 190 => "The Meta access token has expired. Make a new one.",
            131026 => "WhatsApp could not deliver it. This number may not have WhatsApp.",
            131042 => "There is a payment problem in your Meta account.",
            132000 or 132001 or 132012 => "The message template in Meta is missing, not approved, or different from the one the site expects.",
            _ => (error.ValueKind == JsonValueKind.Object ? Text(error, "message") ?? Text(error, "title") : null) ?? "WhatsApp did not accept the message."
        };
        if (code >= 0) text += $" (Meta error {code})";
        return text.Length > 300 ? text[..300] : text;
    }

    public static string? Text(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    static bool Same(string a, string b) =>
        CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(a), Encoding.UTF8.GetBytes(b));
}

/// <summary>Sends the waiting messages, one by one, in the background.</summary>
public class WhatsAppSender(
    IServiceScopeFactory scopes, IHttpClientFactory http, IOptionsMonitor<WhatsAppOptions> settings,
    IConfiguration config, ILogger<WhatsAppSender> log) : BackgroundService
{
    const int MaxAttempts = 4;

    // Meta says these are temporary, and the message was not sent.
    static readonly int[] TryLater = [2, 80007, 130429, 131016, 131056];

    record Result(string? ProviderId, string? Problem, bool Retry = false);

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(10));
        do
        {
            try
            {
                if (settings.CurrentValue.Missing().Length == 0) await SendWaiting(stop);
            }
            catch (Exception e) when (!stop.IsCancellationRequested)
            {
                log.LogError(e, "Sending WhatsApp messages failed. Trying again soon.");
            }
        } while (await timer.WaitForNextTickAsync(stop));
    }

    async Task SendWaiting(CancellationToken stop)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        var now = DateTimeOffset.UtcNow;

        // The site stopped in the middle of sending. Sending again could give the customer two messages.
        await db.Messages.Where(m => m.State == MessageState.Sending && m.UpdatedAt < now.AddMinutes(-5))
            .ExecuteUpdateAsync(s => s.SetProperty(m => m.State, MessageState.Failed)
                .SetProperty(m => m.Problem, "The site restarted while sending, so it may or may not have been sent."), stop);

        if (!await WhatsApp.IsOn(db, settings.CurrentValue)) return;
        var waiting = await db.Messages.AsNoTracking().Where(m => m.State == MessageState.Queued && m.SendAt <= now)
            .OrderBy(m => m.Id).Take(100).ToListAsync(stop);

        foreach (var m in waiting)
        {
            // Only one copy of the site can take a message, so it is never sent twice.
            var taken = await db.Messages.Where(x => x.Id == m.Id && x.State == MessageState.Queued)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.State, MessageState.Sending)
                    .SetProperty(x => x.Attempts, x => x.Attempts + 1).SetProperty(x => x.UpdatedAt, DateTimeOffset.UtcNow), stop);
            if (taken == 0) continue;

            var order = await db.Orders.AsNoTracking().Include(o => o.Payments).Include(o => o.Messages).SingleAsync(o => o.Id == m.OrderId, stop);
            var skip = order.Status != m.Status || order.Messages.Any(x => x.Id > m.Id) ? "The status changed before it was sent."
                : !order.WhatsAppUpdates ? "WhatsApp updates were switched off for this order."
                : m.CreatedAt < now.AddDays(-1) ? "It was too old to send." : null;
            if (skip is not null)
            {
                await Save(db, m.Id, MessageState.Skipped, skip);
                continue;
            }

            var result = await Send(order, settings.CurrentValue);
            if (result.ProviderId is not null) await Save(db, m.Id, MessageState.Sent, null, result.ProviderId);
            else if (result.Retry && m.Attempts + 1 < MaxAttempts)
                await Save(db, m.Id, MessageState.Queued, result.Problem, null, DateTimeOffset.UtcNow.AddMinutes(Math.Pow(m.Attempts + 1, 2)));
            else await Save(db, m.Id, MessageState.Failed, result.Problem);
        }
    }

    // No cancellation here: the result of a sent message must always be saved.
    static Task Save(AppDb db, int id, MessageState state, string? problem, string? providerId = null, DateTimeOffset? sendAt = null) =>
        db.Messages.Where(m => m.Id == id && m.State == MessageState.Sending).ExecuteUpdateAsync(s => s
            .SetProperty(m => m.State, state).SetProperty(m => m.Problem, problem).SetProperty(m => m.ProviderId, providerId)
            .SetProperty(m => m.SendAt, m => sendAt ?? m.SendAt).SetProperty(m => m.UpdatedAt, DateTimeOffset.UtcNow));

    async Task<Result> Send(Order order, WhatsAppOptions o)
    {
        if (!o.Templates.TryGetValue(order.Status, out var template)) return new(null, "There is no message for this status.");
        var body = new
        {
            messaging_product = "whatsapp",
            recipient_type = "individual",
            to = order.Phone.Length == 10 ? config["Store:CountryCode"] + order.Phone : order.Phone,
            type = "template",
            template = new
            {
                name = template,
                language = new { code = o.Language },
                components = new object[]
                {
                    // {{1}} name, {{2}} order number, {{3}} balance. The template in Meta must use the same order.
                    new { type = "body", parameters = new[] { Param(OneLine(order.CustomerName)), Param(order.Id.ToString()), Param(order.Balance.ToString("0.##")) } },
                    // The end of the button's link: https://<site>/t/{{1}}
                    new { type = "button", sub_type = "url", index = "0", parameters = new[] { Param(order.TrackingToken) } }
                }
            }
        };

        using var request = new HttpRequestMessage(HttpMethod.Post, $"{o.BaseUrl}/{o.ApiVersion}/{o.PhoneNumberId}/messages") { Content = JsonContent.Create(body) };
        request.Headers.Authorization = new("Bearer", o.AccessToken);
        try
        {
            using var client = http.CreateClient("whatsapp");
            using var response = await client.SendAsync(request);
            using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            if (response.IsSuccessStatusCode)
                return json.RootElement.TryGetProperty("messages", out var list) && WhatsApp.Text(list[0], "id") is { } id
                    ? new(id, null) : new(null, "WhatsApp gave an unclear answer, so it may or may not have been sent.");
            var error = json.RootElement.TryGetProperty("error", out var e) ? e : default;
            return new(null, WhatsApp.Explain(error), TryLater.Contains(WhatsApp.Code(error)) || response.StatusCode == HttpStatusCode.TooManyRequests);
        }
        catch (HttpRequestException e) when (e.HttpRequestError is HttpRequestError.ConnectionError or HttpRequestError.NameResolutionError)
        {
            return new(null, "Could not reach WhatsApp.", Retry: true);
        }
        catch (Exception e)
        {
            // It is not known whether WhatsApp got it, so a person decides whether to send it again.
            log.LogWarning(e, "No clear answer from WhatsApp for order {Order}", order.Id);
            return new(null, "WhatsApp gave no clear answer, so it may or may not have been sent.");
        }
    }

    static object Param(string text) => new { type = "text", text };

    static string OneLine(string text) => string.Join(' ', text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
}
