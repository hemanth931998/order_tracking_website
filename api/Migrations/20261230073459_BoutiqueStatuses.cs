using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace OrderTracker.Api.Migrations
{
    /// <summary>Converts orders saved with the old courier statuses to the boutique ones.</summary>
    public partial class BoutiqueStatuses : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            foreach (var table in new[] { "Orders", "OrderStatusHistory" })
                migrationBuilder.Sql($"""
                    UPDATE [{table}] SET [Status] = CASE [Status]
                        WHEN 'Placed' THEN 'Received'
                        WHEN 'Returned' THEN 'Alteration'
                        ELSE 'Ready' END
                    WHERE [Status] IN ('Placed', 'Packed', 'Shipped', 'OutForDelivery', 'Returned');
                    """);
        }

        // Several old statuses became one, so this cannot be undone.
        protected override void Down(MigrationBuilder migrationBuilder) =>
            throw new System.NotSupportedException();
    }
}
