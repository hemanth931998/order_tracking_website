using System.Globalization;
using System.Text;
using Microsoft.EntityFrameworkCore;

namespace OrderTracker.Api;

/// <summary>Paid is what the page showed as already paid. It stops the same payment from being added twice.</summary>
public record AddPayment(decimal Amount, PaymentMethod Method, decimal? Paid = null);

public record SaveMeasurement(string? PersonName, Garment Garment, Dictionary<string, decimal>? Values, string? Note);

/// <summary>Payments, customers, measurements and reports. All of them need the shop login.</summary>
public static class ShopEndpoints
{
    /// <summary>The garment is finished, so the customer should pay what is left.</summary>
    static readonly OrderStatus[] Finished = [OrderStatus.Ready, OrderStatus.Collected, OrderStatus.Delivered];

    const int PageSize = 25;

    public static void MapShop(this IEndpointRouteBuilder app)
    {
        var shop = app.MapGroup("/api").RequireAuthorization();

        // ---------- Payments ----------
        shop.MapPost("/orders/{id:int}/payments", async (int id, AddPayment req, AppDb db) =>
        {
            var order = await OrderEndpoints.Full(db).SingleOrDefaultAsync(o => o.Id == id);
            if (order is null) return Results.NotFound();
            if (order.Status == OrderStatus.Cancelled)
                return Results.Problem("This order is cancelled.", statusCode: 400);
            if (req.Paid is not null && req.Paid != order.Paid)
                return Results.Problem("The payments of this order have changed. Refresh the page and check them first.", statusCode: 409);
            if (req.Amount <= 0 || decimal.Round(req.Amount, 2) != req.Amount)
                return Results.Problem("Enter an amount above 0, with at most 2 decimals.", statusCode: 400);
            if (req.Amount > order.Balance)
                return Results.Problem($"Only {order.Balance:0.##} is left to pay.", statusCode: 400);

            order.Payments.Add(new() { Amount = req.Amount, Method = req.Method, PaidAt = DateTimeOffset.UtcNow });
            order.UpdatedAt = DateTimeOffset.UtcNow; // also makes two payments at the same moment collide
            await db.SaveChangesAsync();
            return Results.Ok(order);
        });

        shop.MapDelete("/orders/{id:int}/payments/{paymentId:int}", async (int id, int paymentId, AppDb db) =>
        {
            var order = await OrderEndpoints.Full(db).SingleOrDefaultAsync(o => o.Id == id);
            if (order?.Payments.SingleOrDefault(p => p.Id == paymentId) is not { } payment) return Results.NotFound();
            order.Payments.Remove(payment);
            order.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();
            return Results.Ok(order);
        });

        // ---------- Customers: everyone who ordered, one per phone number ----------
        shop.MapGet("/customers", async (AppDb db, string? search, int page = 1) =>
        {
            var query = db.Orders.AsNoTracking();
            search = search?.Trim();
            if (!string.IsNullOrEmpty(search))
                query = OrderEndpoints.Matching(query, search);

            page = Math.Clamp(page, 1, 100_000);
            var groups = query.GroupBy(o => o.Phone).Select(g => new { Phone = g.Key, Last = g.Max(o => o.Id) });
            var total = await groups.CountAsync();
            var phones = await groups.OrderByDescending(g => g.Last)
                .Skip((page - 1) * PageSize).Take(PageSize).Select(g => g.Phone).ToListAsync();

            var orders = await db.Orders.AsNoTracking().Include(o => o.Payments)
                .Where(o => phones.Contains(o.Phone)).ToListAsync();
            var items = phones.Select(phone =>
            {
                var own = orders.Where(o => o.Phone == phone).OrderByDescending(o => o.Id).ToList();
                return new
                {
                    phone, names = Names(own), orders = own.Count,
                    lastOrder = own[0].CreatedAt, balance = Owed(own)
                };
            });
            return new { total, page, pageSize = PageSize, items };
        });

        shop.MapGet("/customers/{phone}", async (string phone, AppDb db) =>
        {
            if (OrderEndpoints.SavedPhone(phone) is not { } number) return Results.NotFound();
            var orders = await db.Orders.AsNoTracking().Include(o => o.Payments)
                .Where(o => o.Phone == number).OrderByDescending(o => o.Id).ToListAsync();
            var measurements = await db.Measurements.AsNoTracking()
                .Where(m => m.Phone == number).OrderBy(m => m.PersonName).ThenBy(m => m.Garment).ToListAsync();
            return Results.Ok(new
            {
                phone = number, names = Names(orders), balance = Owed(orders), orders, measurements
            });
        });

        // ---------- Measurements: one set for each person and garment ----------
        shop.MapPut("/customers/{phone}/measurements", async (string phone, SaveMeasurement req, AppDb db) =>
        {
            if (OrderEndpoints.SavedPhone(phone) is not { } number) return Results.NotFound();
            if (OrderEndpoints.Clean(req.PersonName) is not { Length: <= 100 } person)
                return Results.Problem("Enter whose measurements these are.", statusCode: 400);
            if (req.Values is not { Count: >= 1 and <= 30 } values)
                return Results.Problem("Enter at least one measurement.", statusCode: 400);
            if (values.Any(v => v.Key.Trim().Length is 0 or > 40 || v.Value is <= 0 or > 100 || decimal.Round(v.Value, 2) != v.Value))
                return Results.Problem("Each measurement must be above 0 and at most 100 inches.", statusCode: 400);
            var note = OrderEndpoints.Clean(req.Note);
            if (note?.Length > 500) return Results.Problem("The note can be at most 500 characters.", statusCode: 400);

            var saved = await db.Measurements.SingleOrDefaultAsync(m =>
                m.Phone == number && m.PersonName == person && m.Garment == req.Garment);
            if (saved is null)
                db.Measurements.Add(saved = new() { Phone = number, PersonName = person, Garment = req.Garment, Values = [] });
            saved.Values = values;
            saved.Note = note;
            saved.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();
            return Results.Ok(saved);
        });

        shop.MapDelete("/measurements/{id:int}", async (int id, AppDb db) =>
            await db.Measurements.Where(m => m.Id == id).ExecuteDeleteAsync() == 1 ? Results.NoContent() : Results.NotFound());

        // ---------- Tailors: names used on orders ----------
        shop.MapGet("/tailors", async (AppDb db) =>
            await db.Orders.Where(o => o.AssignedTo != null).Select(o => o.AssignedTo).Distinct().OrderBy(n => n).ToListAsync());

        // ---------- Reports. "from" and "to" come from the browser, so a day is the shop's day. ----------
        shop.MapGet("/reports", async (DateTimeOffset from, DateTimeOffset to, DateOnly today, AppDb db) =>
        {
            var active = db.Orders.Where(o => o.Status != OrderStatus.Cancelled);
            var taken = active.Where(o => o.CreatedAt >= from && o.CreatedAt < to);
            return new
            {
                received = await db.Payments.Where(p => p.PaidAt >= from && p.PaidAt < to)
                    .GroupBy(p => p.Method).Select(g => new { method = g.Key, amount = g.Sum(p => p.Amount) }).ToListAsync(),
                orders = await taken.CountAsync(),
                orderValue = await taken.SumAsync(o => o.Amount),
                stillToPay = await active.SumAsync(o => o.Amount)
                    - await active.SelectMany(o => o.Payments).SumAsync(p => p.Amount),
                unpaid = await active.AsNoTracking().Include(o => o.Payments)
                    .Where(o => Finished.Contains(o.Status) && o.Amount > o.Payments.Sum(p => p.Amount))
                    .OrderBy(o => o.Id).Take(100).ToListAsync(),
                tailors = await db.Orders.Where(o => OrderEndpoints.Unfinished.Contains(o.Status))
                    .GroupBy(o => o.AssignedTo)
                    .Select(g => new { name = g.Key, orders = g.Count(), late = g.Count(o => o.ExpectedDelivery < today) })
                    .OrderByDescending(t => t.orders).ToListAsync()
            };
        });

        // All orders for Excel. "offset" is the shop's difference from UTC in minutes.
        shop.MapGet("/orders/export", (AppDb db, int offset = 0) => Results.Stream(async body =>
        {
            var zone = TimeSpan.FromMinutes(Math.Clamp(offset, -840, 840));
            // The mark at the start makes Excel show Telugu and other scripts correctly.
            await using var csv = new StreamWriter(body, new UTF8Encoding(encoderShouldEmitUTF8Identifier: true));
            await csv.WriteAsync("Order,Ordered on,Customer,Phone,Items,Status,Tailor,Trial date,Ready by,Amount,Paid,Balance,Private note\r\n");
            // A part at a time, so a big file needs little memory.
            var last = 0;
            while (true)
            {
                var part = await db.Orders.AsNoTracking().Include(o => o.Payments)
                    .Where(o => o.Id > last).OrderBy(o => o.Id).Take(2000).ToListAsync();
                if (part.Count == 0) break;
                last = part[^1].Id;
                foreach (var o in part) await csv.WriteAsync(string.Join(',', new[]
                {
                    o.Id.ToString(), o.CreatedAt.ToOffset(zone).ToString("yyyy-MM-dd"), Cell(o.CustomerName), Cell(o.Phone),
                    Cell(o.Items), o.Status.ToString(), Cell(o.AssignedTo), o.TrialDate?.ToString("yyyy-MM-dd"),
                    o.ExpectedDelivery?.ToString("yyyy-MM-dd"), Money(o.Amount), Money(o.Paid), Money(o.Balance), Cell(o.PrivateNote)
                }) + "\r\n");
            }
        }, "text/csv", "orders.csv"));
    }

    static List<string> Names(List<Order> orders) =>
        orders.Select(o => o.CustomerName).Distinct(StringComparer.OrdinalIgnoreCase).ToList();

    static decimal Owed(List<Order> orders) => orders.Where(o => o.Status != OrderStatus.Cancelled).Sum(o => o.Balance);

    static string Money(decimal amount) => amount.ToString("0.00", CultureInfo.InvariantCulture);

    /// <summary>Excel runs text that starts with these characters as a formula, so a quote goes in front.</summary>
    static string Cell(string? text)
    {
        if (string.IsNullOrEmpty(text)) return "";
        if ("=+-@\t\r".Contains(text[0])) text = "'" + text;
        return $"\"{text.Replace("\"", "\"\"")}\"";
    }
}
