using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;

namespace OrderTracker.Api;

public record LoginRequest(string? Username, string? Password);

/// <summary>
/// One shop login, set by Admin:Username and Admin:Password in configuration.
/// Changing the password in configuration also signs out everyone who used the old one.
/// </summary>
public static class Auth
{
    const string StampClaim = "stamp";

    public static void AddShopLogin(this WebApplicationBuilder builder)
    {
        var username = builder.Configuration["Admin:Username"];
        var password = builder.Configuration["Admin:Password"];
        if (string.IsNullOrWhiteSpace(username) || password is not { Length: >= 12 })
            throw new InvalidOperationException(
                "Set Admin:Username and Admin:Password (at least 12 characters). See README.md.");

        builder.Services.AddSingleton(new Admin(username, Hash(password)));
        builder.Services.AddAuthorization();
        builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(o =>
        {
            o.Cookie.Name = "shop";
            o.Cookie.HttpOnly = true;
            o.Cookie.SameSite = SameSiteMode.Strict;
            o.Cookie.SecurePolicy = builder.Environment.IsDevelopment()
                ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
            o.ExpireTimeSpan = TimeSpan.FromDays(7);

            // This is an API, so answer 401 instead of redirecting to a login page.
            o.Events.OnRedirectToLogin = c => { c.Response.StatusCode = 401; return Task.CompletedTask; };
            o.Events.OnRedirectToAccessDenied = c => { c.Response.StatusCode = 403; return Task.CompletedTask; };
            o.Events.OnValidatePrincipal = c =>
            {
                var admin = c.HttpContext.RequestServices.GetRequiredService<Admin>();
                if (c.Principal?.FindFirstValue(StampClaim) != admin.Stamp) c.RejectPrincipal();
                return Task.CompletedTask;
            };
        });
    }

    public static void MapAuth(this IEndpointRouteBuilder app)
    {
        var auth = app.MapGroup("/api/auth");

        auth.MapPost("/login", async (LoginRequest req, Admin admin, HttpContext http) =>
        {
            var userOk = string.Equals(req.Username?.Trim(), admin.Username, StringComparison.OrdinalIgnoreCase);
            var passwordOk = CryptographicOperations.FixedTimeEquals(Hash(req.Password ?? ""), admin.PasswordHash);
            if (!(userOk & passwordOk))
                return Results.Problem("Wrong username or password.", statusCode: 401);

            var identity = new ClaimsIdentity(
                [new(ClaimTypes.Name, admin.Username), new(StampClaim, admin.Stamp)],
                CookieAuthenticationDefaults.AuthenticationScheme);
            await http.SignInAsync(new ClaimsPrincipal(identity), new() { IsPersistent = true });
            return Results.NoContent();
        }).RequireRateLimiting("login");

        auth.MapPost("/logout", async (HttpContext http) =>
        {
            await http.SignOutAsync();
            return Results.NoContent();
        });

        auth.MapGet("/me", (ClaimsPrincipal user) => new { username = user.Identity!.Name }).RequireAuthorization();
    }

    static byte[] Hash(string value) => SHA256.HashData(Encoding.UTF8.GetBytes(value));

    record Admin(string Username, byte[] PasswordHash)
    {
        public string Stamp { get; } = Convert.ToHexString(PasswordHash);
    }
}
