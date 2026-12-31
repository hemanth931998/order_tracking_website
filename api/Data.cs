using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;

namespace OrderTracker.Api;

/// <summary>Saved in the database by name. The website has the same list in web/src/app/api.ts.</summary>
public enum OrderStatus { Received, Cutting, Stitching, Finishing, Ready, Collected, Alteration, Delivered, Cancelled }

public enum PaymentMethod { Cash, Upi, Card, Other }

public enum Garment { Blouse, Kurta, Salwar, Lehenga, Frock, Other }

/// <summary>Skipped means it was not needed any more, for example because the status changed again.</summary>
public enum MessageState { Queued, Sending, Sent, Delivered, Read, Failed, Skipped }

public class Order
{
    /// <summary>Also the order number the customer sees. Starts at 10001.</summary>
    public int Id { get; set; }

    /// <summary>Random, unguessable value used in the link sent to the customer.</summary>
    public required string TrackingToken { get; set; }

    public required string CustomerName { get; set; }

    /// <summary>Digits only.</summary>
    public required string Phone { get; set; }

    public required string Items { get; set; }
    public decimal Amount { get; set; }
    public OrderStatus Status { get; set; }
    public string? CourierName { get; set; }
    public string? CourierTrackingNumber { get; set; }
    public DateOnly? ExpectedDelivery { get; set; }

    /// <summary>When the customer comes to try the garment on.</summary>
    public DateOnly? TrialDate { get; set; }

    /// <summary>Name of the tailor.</summary>
    public string? AssignedTo { get; set; }

    public bool IsUrgent { get; set; }

    /// <summary>For the shop only. Never send it to the customer pages.</summary>
    public string? PrivateNote { get; set; }

    /// <summary>The customer agreed to automatic WhatsApp messages.</summary>
    public bool WhatsAppUpdates { get; set; }

    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Goes up with each change of the details, so an old form cannot overwrite a newer one.</summary>
    public int Edits { get; set; }

    /// <summary>The form's own number. Sending the same form twice makes only one order.</summary>
    [JsonIgnore] public Guid? RequestId { get; set; }

    /// <summary>Changed by the database on every update. Two updates at the same moment cannot both win.</summary>
    [JsonIgnore] public byte[] Version { get; set; } = [];

    public List<OrderStatusHistory> History { get; set; } = [];
    public List<Payment> Payments { get; set; } = [];
    public List<WhatsAppMessage> Messages { get; set; } = [];

    // Correct only when Payments was loaded with Include.
    public decimal Paid => Payments.Sum(p => p.Amount);
    public decimal Balance => Amount - Paid;
}

public class OrderStatusHistory
{
    public int Id { get; set; }
    public int OrderId { get; set; }
    public OrderStatus Status { get; set; }

    /// <summary>Optional message. The customer can see it.</summary>
    public string? Note { get; set; }

    public DateTimeOffset ChangedAt { get; set; }
}

public class Payment
{
    public int Id { get; set; }
    public int OrderId { get; set; }
    public decimal Amount { get; set; }
    public PaymentMethod Method { get; set; }
    public DateTimeOffset PaidAt { get; set; }
}

/// <summary>One person's measurements for one garment. A family can share a phone number.</summary>
public class Measurement
{
    public int Id { get; set; }
    public required string Phone { get; set; }
    public required string PersonName { get; set; }
    public Garment Garment { get; set; }

    /// <summary>In inches, for example "Waist": 32.5. Saved as JSON.</summary>
    public required Dictionary<string, decimal> Values { get; set; }

    public string? Note { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}

/// <summary>One automatic message, waiting or sent.</summary>
public class WhatsAppMessage
{
    public int Id { get; set; }
    public int OrderId { get; set; }

    /// <summary>The order status that the message is about.</summary>
    public OrderStatus Status { get; set; }

    public MessageState State { get; set; }
    public string? Problem { get; set; }
    public int Attempts { get; set; }
    public DateTimeOffset SendAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Meta's number for the message. Delivery reports use it.</summary>
    [JsonIgnore] public string? ProviderId { get; set; }
}

/// <summary>Always one row.</summary>
public class ShopSettings
{
    public int Id { get; set; }
    public bool WhatsAppOn { get; set; }
}

public class AppDb(DbContextOptions<AppDb> options) : DbContext(options)
{
    public DbSet<Order> Orders => Set<Order>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<Measurement> Measurements => Set<Measurement>();
    public DbSet<WhatsAppMessage> Messages => Set<WhatsAppMessage>();
    public DbSet<ShopSettings> Settings => Set<ShopSettings>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        model.Entity<Order>(o =>
        {
            o.Property(x => x.Id).UseIdentityColumn(10001, 1);
            o.Property(x => x.TrackingToken).HasMaxLength(32).IsUnicode(false);
            o.Property(x => x.CustomerName).HasMaxLength(100);
            o.Property(x => x.Phone).HasMaxLength(15).IsUnicode(false);
            o.Property(x => x.Items).HasMaxLength(1000);
            o.Property(x => x.Amount).HasPrecision(10, 2);
            o.Property(x => x.Status).HasConversion<string>().HasMaxLength(20).IsUnicode(false);
            o.Property(x => x.CourierName).HasMaxLength(100);
            o.Property(x => x.CourierTrackingNumber).HasMaxLength(100);
            o.Property(x => x.AssignedTo).HasMaxLength(100);
            o.Property(x => x.PrivateNote).HasMaxLength(1000);
            o.HasIndex(x => x.TrackingToken).IsUnique();
            o.Property(x => x.Version).IsRowVersion();
            o.HasIndex(x => x.RequestId).IsUnique();
            // These hold everything the lists, searches and reports count, so those never read whole orders.
            o.HasIndex(x => x.Phone);
            o.HasIndex(x => x.CustomerName);
            o.HasIndex(x => x.AssignedTo).HasFilter("[AssignedTo] IS NOT NULL");
            o.HasIndex(x => new { x.Status, x.ExpectedDelivery }).IncludeProperties(x => new { x.Amount, x.AssignedTo });
            o.HasIndex(x => x.CreatedAt).IncludeProperties(x => new { x.Status, x.Amount });
        });

        model.Entity<OrderStatusHistory>(h =>
        {
            h.ToTable("OrderStatusHistory");
            h.Property(x => x.Status).HasConversion<string>().HasMaxLength(20).IsUnicode(false);
            h.Property(x => x.Note).HasMaxLength(300);
        });

        model.Entity<Payment>(p =>
        {
            p.Property(x => x.Amount).HasPrecision(10, 2);
            p.Property(x => x.Method).HasConversion<string>().HasMaxLength(20).IsUnicode(false);
            p.HasIndex(x => x.OrderId).IncludeProperties(x => x.Amount);
            p.HasIndex(x => x.PaidAt).IncludeProperties(x => new { x.Method, x.Amount });
        });

        model.Entity<WhatsAppMessage>(m =>
        {
            m.ToTable("WhatsAppMessages");
            m.HasOne<Order>().WithMany(o => o.Messages).HasForeignKey(x => x.OrderId);
            m.Property(x => x.Status).HasConversion<string>().HasMaxLength(20).IsUnicode(false);
            m.Property(x => x.State).HasConversion<string>().HasMaxLength(20).IsUnicode(false);
            m.Property(x => x.Problem).HasMaxLength(300);
            m.Property(x => x.ProviderId).HasMaxLength(200).IsUnicode(false);
            m.HasIndex(x => new { x.State, x.SendAt });
            m.HasIndex(x => x.ProviderId);
        });

        model.Entity<ShopSettings>(s =>
        {
            s.ToTable("ShopSettings");
            s.Property(x => x.Id).ValueGeneratedNever();
        });

        model.Entity<Measurement>(m =>
        {
            m.Property(x => x.Phone).HasMaxLength(15).IsUnicode(false);
            m.Property(x => x.PersonName).HasMaxLength(100);
            m.Property(x => x.Garment).HasConversion<string>().HasMaxLength(20).IsUnicode(false);
            m.Property(x => x.Note).HasMaxLength(500);
            m.Property(x => x.Values).HasMaxLength(4000).HasConversion(
                v => JsonSerializer.Serialize(v, JsonSerializerOptions.Default),
                v => JsonSerializer.Deserialize<Dictionary<string, decimal>>(v, JsonSerializerOptions.Default)!,
                new ValueComparer<Dictionary<string, decimal>>(
                    (a, b) => a!.Count == b!.Count && !a.Except(b).Any(), v => v.Count, v => new(v)));
            m.HasIndex(x => new { x.Phone, x.PersonName, x.Garment }).IsUnique();
        });
    }
}
