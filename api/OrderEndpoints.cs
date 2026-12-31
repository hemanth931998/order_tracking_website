using System.Buffers.Text;
using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace OrderTracker.Api;

public record SaveOrder(
    string? CustomerName, string? Phone, string? Items, decimal Amount,
    string? CourierName, string? CourierTrackingNumber, DateOnly? ExpectedDelivery,
    DateOnly? TrialDate = null, string? AssignedTo = null, bool IsUrgent = false, string? PrivateNote = null, bool WhatsAppUpdates = false,
    // Only for a new order. Later payments are added one by one.
    decimal? Advance = null, PaymentMethod AdvanceMethod = PaymentMethod.Cash, Guid? RequestId = null,
    // Only for a saved order: the Edits number that the form was opened with.
    int? Edits = null);

public record ChangeStatus(int[]? OrderIds, OrderStatus Status, string? Note);

public record TrackRequest(int OrderNumber, string? Phone);

/// <summary>What a customer may see. It has no phone number, amount, tailor or private note.</summary>
public record TrackedOrder(
    int OrderNumber, string CustomerName, string Items, OrderStatus Status,
    string? CourierName, string? CourierTrackingNumber, DateOnly? ExpectedDelivery,
    IEnumerable<HistoryItem> History);

public record HistoryItem(OrderStatus Status, string? Note, DateTimeOffset ChangedAt);

/// <summary>Which unfinished orders to show. Week means the 7 days after today.</summary>
public enum WorkFilter { All, Late, Today, Week, NoDate }

/// <summary>Closed orders are with the customer or cancelled. All others are open.</summary>
public enum OrderGroup { Open, Closed }

public enum OrderSort { Due, Oldest, Newest }

public static class OrderEndpoints
{
    /// <summary>The garment still needs work in these statuses.</summary>
    public static readonly OrderStatus[] Unfinished =
        [OrderStatus.Received, OrderStatus.Cutting, OrderStatus.Stitching, OrderStatus.Finishing, OrderStatus.Alteration];

    static readonly OrderStatus[] Closed = [OrderStatus.Collected, OrderStatus.Delivered, OrderStatus.Cancelled];
    static readonly OrderStatus[] Open = [.. Unfinished, OrderStatus.Ready];

    const int PageSize = 25;

    /// <summary>A search keeps this many of the newest matches.</summary>
    const int MaxFound = 1000;

    public static void MapOrders(this IEndpointRouteBuilder app)
    {
        // ---------- Customer pages (no login, rate limited) ----------
        var track = app.MapGroup("/api/track");

        track.MapPost("", async (TrackRequest req, AppDb db) =>
        {
            var phone = Digits(req.Phone);
            var order = phone.Length < 10 ? null : await Load(db, o => o.Id == req.OrderNumber);
            // One message for both cases, so nobody can discover which order numbers exist.
            return order is null || !SamePhone(order.Phone, phone)
                ? Results.Problem("We could not find an order with that number and phone.", statusCode: 404)
                : Results.Ok(ForCustomer(order));
        }).RequireRateLimiting("track");

        track.MapGet("/{token}", async (string token, AppDb db) =>
            await Load(db, o => o.TrackingToken == token) is { } order
                ? Results.Ok(ForCustomer(order))
                : Results.Problem("This tracking link is not valid.", statusCode: 404)).RequireRateLimiting("link");

        // ---------- Shop pages (login needed) ----------
        var orders = app.MapGroup("/api/orders").RequireAuthorization();

        orders.MapGet("", async (
            AppDb db, OrderStatus? status, WorkFilter? work, DateOnly? today, string? search, string? tailor, OrderGroup? group,
            OrderSort sort = OrderSort.Newest, int page = 1) =>
        {
            IQueryable<Order> query = db.Orders;
            if (group is not null)
            {
                var statuses = group == OrderGroup.Closed ? Closed : Open;
                query = query.Where(o => statuses.Contains(o.Status));
            }
            if (status is not null) query = query.Where(o => o.Status == status);
            if (work is not null) query = OnlyWork(query, work.Value, today ?? UtcToday);
            if (!string.IsNullOrEmpty(tailor)) query = query.Where(o => o.AssignedTo == tailor);

            // How many orders the same search finds in the other group.
            var elsewhere = 0;
            search = search?.Trim().TrimStart('#');
            if (!string.IsNullOrEmpty(search))
            {
                // Looking through all names is the slow part, so do it once.
                // Sorting happens here, because in the database it would mean reading whole orders.
                var all = await Matching(db.Orders, search).Select(o => o.Id).ToListAsync();
                var found = all.OrderDescending().Take(MaxFound).ToList();
                query = query.Where(o => EF.Parameter(found).Contains(o.Id));
                if (group is not null && found.Count > 0)
                {
                    var others = group == OrderGroup.Closed ? Open : Closed;
                    elsewhere = await db.Orders.CountAsync(o => EF.Parameter(found).Contains(o.Id) && others.Contains(o.Status));
                }
            }

            page = Math.Clamp(page, 1, 100_000);
            var total = await query.CountAsync();
            // First find the numbers of the 25 orders on this page, then read only those.
            var ids = await Sorted(query, sort)
                .Skip((page - 1) * PageSize).Take(PageSize).Select(o => o.Id).ToListAsync();
            var rows = await db.Orders.AsNoTracking().Include(o => o.Payments)
                .Where(o => EF.Parameter(ids).Contains(o.Id)).ToDictionaryAsync(o => o.Id);
            var items = ids.Where(rows.ContainsKey).Select(id => rows[id]);
            return new { total, elsewhere, page, pageSize = PageSize, items };
        });

        orders.MapGet("/summary", async (AppDb db, DateOnly? today) =>
        {
            var statuses = await db.Orders.GroupBy(o => o.Status)
                .Select(g => new { status = g.Key, count = g.Count() }).ToListAsync();
            // The due dates follow the same rules as OnlyWork.
            var day = today ?? UtcToday;
            var weekEnd = day.AddDays(7);
            var work = await db.Orders.Where(o => Unfinished.Contains(o.Status)).GroupBy(o => 1).Select(g => new
            {
                All = g.Count(),
                Late = g.Count(o => o.ExpectedDelivery < day),
                Today = g.Count(o => o.ExpectedDelivery == day),
                Week = g.Count(o => o.ExpectedDelivery > day && o.ExpectedDelivery <= weekEnd),
                NoDate = g.Count(o => o.ExpectedDelivery == null)
            }).SingleOrDefaultAsync();
            return new
            {
                statuses,
                work = new Dictionary<string, int>
                {
                    [nameof(WorkFilter.All)] = work?.All ?? 0,
                    [nameof(WorkFilter.Late)] = work?.Late ?? 0,
                    [nameof(WorkFilter.Today)] = work?.Today ?? 0,
                    [nameof(WorkFilter.Week)] = work?.Week ?? 0,
                    [nameof(WorkFilter.NoDate)] = work?.NoDate ?? 0
                }
            };
        });

        orders.MapGet("/{id:int}", async (int id, AppDb db) =>
            await Load(db, o => o.Id == id) is { } order ? Results.Ok(order) : Results.NotFound());

        orders.MapPost("", async (SaveOrder req, AppDb db) =>
        {
            if (Validate(req) is { } error) return Results.Problem(error, statusCode: 400);
            // The answer to the first try was lost on the way, so give it again.
            if (await Sent(db, req.RequestId) is { } first) return Results.Ok(first);

            var now = DateTimeOffset.UtcNow;
            var order = new Order
            {
                TrackingToken = Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(16)),
                CustomerName = "", Phone = "", Items = "",
                Status = OrderStatus.Received,
                RequestId = req.RequestId,
                CreatedAt = now,
                History = [new() { Status = OrderStatus.Received, ChangedAt = now }]
            };
            Apply(req, order, now);
            if (req.Advance > 0)
                order.Payments.Add(new() { Amount = req.Advance.Value, Method = req.AdvanceMethod, PaidAt = now });
            db.Orders.Add(order);
            try
            {
                await db.SaveChangesAsync();
            }
            catch (DbUpdateException) when (req.RequestId is not null)
            {
                // The same form arrived twice at the same moment, and the other one was saved.
                if (await Sent(db, req.RequestId) is { } other) return Results.Ok(other);
                throw;
            }
            return Results.Created($"/api/orders/{order.Id}", order);
        });

        orders.MapPut("/{id:int}", async (int id, SaveOrder req, AppDb db) =>
        {
            var order = await Full(db).SingleOrDefaultAsync(o => o.Id == id);
            if (order is null) return Results.NotFound();
            if (req.Edits is not null && req.Edits != order.Edits)
                return Results.Problem("Someone else changed this order. Refresh the page to see the new details, then make your change again.", statusCode: 409);
            if (Validate(req, order) is { } error) return Results.Problem(error, statusCode: 400);
            order.Edits++;
            Apply(req, order, DateTimeOffset.UtcNow);
            await db.SaveChangesAsync();
            return Results.Ok(order);
        });

        // Changes one order or many at once, e.g. all of today's blouses to "Stitching".
        orders.MapPost("/status", async (ChangeStatus req, AppDb db, IOptionsSnapshot<WhatsAppOptions> whatsApp) =>
        {
            var ids = req.OrderIds?.Distinct().ToArray() ?? [];
            if (ids.Length is 0 or > 200)
                return Results.Problem("Select between 1 and 200 orders.", statusCode: 400);
            if (!Enum.IsDefined(req.Status))
                return Results.Problem("Unknown status.", statusCode: 400);
            var note = Clean(req.Note);
            if (note?.Length > 300)
                return Results.Problem("The note can be at most 300 characters.", statusCode: 400);

            var now = DateTimeOffset.UtcNow;
            var updated = 0;
            var messages = 0;
            var tell = whatsApp.Value.Templates.ContainsKey(req.Status) && await WhatsApp.IsOn(db, whatsApp.Value);
            foreach (var order in await db.Orders.Where(o => ids.Contains(o.Id)).ToListAsync())
            {
                if (order.Status == req.Status && note is null) continue;
                var changed = order.Status != req.Status;
                order.Status = req.Status;
                order.UpdatedAt = now;
                order.History.Add(new() { Status = req.Status, Note = note, ChangedAt = now });
                updated++;
                if (!tell || !changed || !order.WhatsAppUpdates) continue;
                order.Messages.Add(WhatsApp.NewMessage(order, now.AddSeconds(whatsApp.Value.DelaySeconds)));
                messages++;
            }
            await db.SaveChangesAsync();
            return Results.Ok(new { updated, messages });
        });
    }

    static async Task<Order?> Sent(AppDb db, Guid? requestId) =>
        requestId is null ? null : await Load(db, o => o.RequestId == requestId);

    /// <summary>Orders for a typed order number, phone number or name.</summary>
    public static IQueryable<Order> Matching(IQueryable<Order> query, string search)
    {
        if (search.Any(c => !char.IsAsciiDigit(c) && !" +()-".Contains(c)))
        {
            // Comparing plain capitals is about 8 times less work for the database than its usual comparison.
            var capitals = search.ToUpperInvariant();
            return query.Where(o => EF.Functions.Collate(o.CustomerName.ToUpper(), "Latin1_General_100_BIN2").Contains(capitals));
        }
        if (NormalPhone(search) is { } phone) return query.Where(o => o.Phone == phone);
        var digits = Digits(search);
        var isNumber = int.TryParse(digits, out var id);
        return digits.Length >= 4
            ? query.Where(o => (isNumber && o.Id == id) || o.Phone.Contains(digits))
            : query.Where(o => isNumber && o.Id == id);
    }

    static DateOnly UtcToday => DateOnly.FromDateTime(DateTime.UtcNow);

    // "today" comes from the browser, because the shop's day starts earlier than the server's.
    static IQueryable<Order> OnlyWork(IQueryable<Order> query, WorkFilter filter, DateOnly today)
    {
        query = query.Where(o => Unfinished.Contains(o.Status));
        var weekEnd = today.AddDays(7);
        return filter switch
        {
            WorkFilter.Late => query.Where(o => o.ExpectedDelivery < today),
            WorkFilter.Today => query.Where(o => o.ExpectedDelivery == today),
            WorkFilter.Week => query.Where(o => o.ExpectedDelivery > today && o.ExpectedDelivery <= weekEnd),
            WorkFilter.NoDate => query.Where(o => o.ExpectedDelivery == null),
            _ => query
        };
    }

    static IQueryable<Order> Sorted(IQueryable<Order> query, OrderSort sort) => sort switch
    {
        OrderSort.Newest => query.OrderByDescending(o => o.Id),
        OrderSort.Oldest => query.OrderBy(o => o.Id),
        // Unfinished first, earliest date first, no date after those, and the oldest order first on the same day.
        // Finished orders follow, newest first.
        _ => query
            .OrderBy(o => Unfinished.Contains(o.Status) ? 0 : 1)
            .ThenBy(o => Unfinished.Contains(o.Status) && o.ExpectedDelivery != null ? 0 : 1)
            .ThenBy(o => Unfinished.Contains(o.Status) ? o.ExpectedDelivery : null)
            .ThenBy(o => Unfinished.Contains(o.Status) ? o.Id : -o.Id)
    };

    /// <summary>Orders with everything that the order page shows.</summary>
    public static IQueryable<Order> Full(AppDb db) => db.Orders
        .Include(o => o.History.OrderBy(h => h.Id)).Include(o => o.Payments).Include(o => o.Messages.OrderBy(m => m.Id));

    static Task<Order?> Load(AppDb db, System.Linq.Expressions.Expression<Func<Order, bool>> match) =>
        Full(db).AsNoTracking().SingleOrDefaultAsync(match);

    static TrackedOrder ForCustomer(Order o) => new(
        o.Id, o.CustomerName, o.Items, o.Status, o.CourierName, o.CourierTrackingNumber, o.ExpectedDelivery,
        o.History.Select(h => new HistoryItem(h.Status, h.Note, h.ChangedAt)));

    static void Apply(SaveOrder req, Order order, DateTimeOffset now)
    {
        order.CustomerName = req.CustomerName!.Trim();
        order.Phone = NormalPhone(req.Phone)!;
        order.Items = req.Items!.Trim();
        order.Amount = req.Amount;
        order.CourierName = Clean(req.CourierName);
        order.CourierTrackingNumber = Clean(req.CourierTrackingNumber);
        order.ExpectedDelivery = req.ExpectedDelivery;
        order.TrialDate = req.TrialDate;
        order.AssignedTo = Clean(req.AssignedTo);
        order.IsUrgent = req.IsUrgent;
        order.PrivateNote = Clean(req.PrivateNote);
        order.WhatsAppUpdates = req.WhatsAppUpdates;
        order.UpdatedAt = now;
    }

    // The website shows the same rules next to each box: web/src/app/check-order.ts.
    static string? Validate(SaveOrder req, Order? saved = null)
    {
        if (Clean(req.CustomerName) is not { Length: <= 100 } name || !name.Any(char.IsLetter))
            return "Enter the customer name (letters, up to 100 characters).";
        if (NormalPhone(req.Phone) is null)
            return "Enter a 10-digit mobile number that starts with 6, 7, 8 or 9. For other countries start with + and the country code.";
        if (Clean(req.Items) is not { Length: <= 1000 }) return "Enter the items (up to 1000 characters).";
        if (req.Amount is < 0 or > 999_999 || decimal.Round(req.Amount, 2) != req.Amount)
            return "Enter an amount from 0 to 999999, with at most 2 decimals.";
        if (req.CourierName?.Trim().Length > 100 || req.CourierTrackingNumber?.Trim().Length > 100)
            return "Courier details can be at most 100 characters each.";
        if (req.AssignedTo?.Trim().Length > 100) return "The tailor's name can be at most 100 characters.";
        if (req.PrivateNote?.Trim().Length > 1000) return "The private note can be at most 1000 characters.";
        if (!InRange(req.ExpectedDelivery, saved?.ExpectedDelivery))
            return "Choose a ready date from today up to one year ahead.";
        if (!InRange(req.TrialDate, saved?.TrialDate))
            return "Choose a trial date from today up to one year ahead.";
        if (req.TrialDate > req.ExpectedDelivery) return "The trial must be on or before the ready date.";
        if (saved is not null && req.Amount < saved.Paid)
            return $"The customer already paid {saved.Paid:0.##}, so the amount cannot be less.";
        if (saved is null && req.Advance is { } advance &&
            (advance < 0 || advance > req.Amount || decimal.Round(advance, 2) != advance))
            return "The advance must be between 0 and the order amount.";
        return null;
    }

    static bool InRange(DateOnly? date, DateOnly? saved) =>
        // One day of slack each way, because the server clock is UTC and the shop's is not.
        date is null || date == saved ||
        (date >= UtcToday.AddDays(-1) && date <= UtcToday.AddYears(1).AddDays(1));

    /// <summary>A phone number as we save it. Also takes a saved foreign number, which has lost its +.</summary>
    public static string? SavedPhone(string phone) => NormalPhone(phone) ?? NormalPhone("+" + phone);

    /// <summary>
    /// Indian mobile numbers become 10 digits, with or without +91 or 0 in front.
    /// Numbers that start with + and another country code keep all their digits. Null means not valid.
    /// </summary>
    static string? NormalPhone(string? phone)
    {
        var text = phone?.Trim() ?? "";
        if (text.Any(c => !char.IsAsciiDigit(c) && !" +()-".Contains(c)) || text.LastIndexOf('+') > 0) return null;
        var digits = Digits(text);
        if (text.StartsWith('+') && !digits.StartsWith("91")) return digits.Length is >= 11 and <= 15 ? digits : null;
        if (digits.Length == 12 && digits.StartsWith("91")) digits = digits[2..];
        else if (digits.Length == 11 && digits[0] == '0') digits = digits[1..];
        return digits.Length == 10 && digits[0] >= '6' ? digits : null;
    }

    public static string? Clean(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();

    static string Digits(string? s) => new((s ?? "").Where(char.IsAsciiDigit).ToArray());

    /// <summary>Compares the last 10 digits, so "98765 43210" matches "+91 98765 43210".</summary>
    static bool SamePhone(string a, string b) => a.Length >= 10 && b.Length >= 10 && a[^10..] == b[^10..];
}
