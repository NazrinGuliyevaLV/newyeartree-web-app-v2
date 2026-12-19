using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.SignalR;
using NewYearTree;

var builder = WebApplication.CreateBuilder(args);

// Plain HTTP on localhost only: the Cloudflare tunnel provides HTTPS and is the only way in from outside.
builder.WebHost.UseUrls("http://localhost:5080");

const long MaxPhotoBytes = 2 * 1024 * 1024; // 2 MB (a 600x600 JPEG from the guest page is ~60-150 KB)

builder.Services.AddSignalR();
builder.Services.AddSingleton<OrnamentStore>();
builder.Services.Configure<FormOptions>(o => o.MultipartBodyLengthLimit = MaxPhotoBytes + 64 * 1024);

// ---------- Upload rate limit ----------
// Two limits chained together, both only for POST /api/upload:
//  * per device (IP + random id the guest page keeps in localStorage): stops one phone spamming;
//  * per IP: a hard cap. It is intentionally higher, because at a party many phones share the
//    office Wi-Fi and therefore reach Cloudflare with the SAME public IP.
var perDevice = builder.Configuration.GetValue("UploadLimitPerDevicePerMinute", 5);
var perIp = builder.Configuration.GetValue("UploadLimitPerIpPerMinute", 60);

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.OnRejected = (ctx, ct) => new ValueTask(ctx.HttpContext.Response.WriteAsJsonAsync(
        new { error = "Çox tez-tez göndərirsən. Bir dəqiqə gözlə və yenidən cəhd et." }, ct));

    o.GlobalLimiter = PartitionedRateLimiter.CreateChained(
        UploadLimiter(perDevice, ctx => ClientIp(ctx) + "|" + ctx.Request.Headers["X-Device-Id"].ToString()),
        UploadLimiter(perIp, ClientIp));
});

var app = builder.Build();

var adminPin = app.Configuration["AdminPin"] ?? "";
if (adminPin is "" or "1234")
    app.Logger.LogWarning("AdminPin is empty or still the default '1234' - change it in appsettings.json!");

// ---------- Static files (wwwroot) ----------
app.UseDefaultFiles(); // "/" -> index.html
app.UseStaticFiles(new StaticFileOptions
{
    // Always revalidate, so phones/Cloudflare never keep an old version of the pages.
    OnPrepareResponse = ctx => ctx.Context.Response.Headers.CacheControl = "no-cache"
});

app.UseRateLimiter();

// ---------- SignalR ----------
// Quick Tunnels can't do Server-Sent Events, so the server only offers WebSockets and LongPolling.
app.MapHub<TreeHub>("/hubs/tree", o =>
    o.Transports = HttpTransportType.WebSockets | HttpTransportType.LongPolling);

// ---------- Public API ----------

app.MapPost("/api/upload", async (HttpRequest req, OrnamentStore store, IHubContext<TreeHub> hub) =>
{
    if (!req.HasFormContentType) return Error("Forma düzgün göndərilməyib.");

    IFormCollection form;
    try { form = await req.ReadFormAsync(); }
    catch (Exception ex) when (ex is InvalidDataException or BadHttpRequestException)
    {
        return Error("Şəkil çox böyükdür (maksimum 2 MB).", StatusCodes.Status413PayloadTooLarge);
    }

    var name = CleanText(form["name"], 30);
    var wish = CleanText(form["wish"], 60);
    var photo = form.Files["photo"];

    if (name.Length == 0) return Error("Zəhmət olmasa adını yaz.");
    if (photo is null || photo.Length == 0) return Error("Zəhmət olmasa şəkil çək.");
    if (photo.Length > MaxPhotoBytes)
        return Error("Şəkil çox böyükdür (maksimum 2 MB).", StatusCodes.Status413PayloadTooLarge);

    using var ms = new MemoryStream();
    await photo.CopyToAsync(ms);
    var bytes = ms.ToArray();

    // Trust the file's first bytes, not the browser-supplied content type.
    var type = DetectImage(bytes);
    if (type is null) return Error("Yalnız JPEG, PNG və ya WebP şəkil qəbul olunur.");

    var o = await store.AddAsync(name, wish.Length == 0 ? null : wish, bytes, type.Value.Ext, type.Value.ContentType);
    var dto = OrnamentDto.From(o);

    if (o.Approved)
        await hub.Clients.All.SendAsync("ornamentApproved", dto);
    else
        await hub.Clients.Group(TreeHub.AdminGroup).SendAsync("newPending", dto);

    return Results.Ok(new { id = o.Id, status = o.Approved ? "approved" : "pending" });
})
// Kestrel-level body limit for this endpoint (the default is 30 MB).
.WithMetadata(new Microsoft.AspNetCore.Mvc.RequestSizeLimitAttribute(MaxPhotoBytes + 64 * 1024));

app.MapGet("/api/ornaments", async (OrnamentStore store) =>
{
    var approved = await store.GetApprovedAsync();
    // "ornaments" contains every approved guest; those with slot == null were rotated off a full tree.
    return Results.Ok(new { slots = store.SlotCount, ornaments = approved });
});

// Photo ids are random GUIDs, so a photo can only be fetched by someone who already got its id
// (the screen for approved ones, the admin panel for pending ones).
app.MapGet("/api/photo/{id}", async (string id, OrnamentStore store, HttpContext http) =>
{
    var photo = await store.GetPhotoAsync(id);
    if (photo is null || !File.Exists(photo.Value.Path)) return Results.NotFound();
    // A photo never changes once uploaded, so browsers may cache it for a day.
    http.Response.Headers.CacheControl = "public, max-age=86400";
    return Results.File(photo.Value.Path, photo.Value.ContentType);
});

// ---------- Admin API (PIN in the "X-Admin-Pin" header on every call) ----------

var admin = app.MapGroup("/api/admin").AddEndpointFilter(async (ctx, next) =>
    TreeHub.PinMatches(ctx.HttpContext.Request.Headers["X-Admin-Pin"], adminPin)
        ? await next(ctx)
        : Error("PIN yanlışdır.", StatusCodes.Status401Unauthorized));

admin.MapGet("/pending", (OrnamentStore store) => store.GetPendingAsync());

admin.MapPost("/approve/{id}", async (string id, OrnamentStore store, IHubContext<TreeHub> hub) =>
{
    var o = await store.ApproveAsync(id);
    if (o is null) return Error("Şəkil tapılmadı (bəlkə artıq təsdiqlənib və ya silinib).", StatusCodes.Status404NotFound);
    await hub.Clients.All.SendAsync("ornamentApproved", OrnamentDto.From(o));
    return Results.Ok();
});

admin.MapPost("/reject/{id}", async (string id, OrnamentStore store, IHubContext<TreeHub> hub) =>
{
    if (!await store.DeleteAsync(id, approved: false)) return Error("Şəkil tapılmadı.", StatusCodes.Status404NotFound);
    await hub.Clients.Group(TreeHub.AdminGroup).SendAsync("pendingRemoved", id); // keeps other admin tabs in sync
    return Results.Ok();
});

admin.MapDelete("/ornament/{id}", async (string id, OrnamentStore store, IHubContext<TreeHub> hub) =>
{
    if (!await store.DeleteAsync(id, approved: true)) return Error("Şəkil tapılmadı.", StatusCodes.Status404NotFound);
    await hub.Clients.All.SendAsync("ornamentRemoved", id);
    return Results.Ok();
});

admin.MapPost("/clear", async (OrnamentStore store, IHubContext<TreeHub> hub) =>
{
    var removed = await store.ClearAsync();
    await hub.Clients.All.SendAsync("treeCleared");
    return Results.Ok(new { removed });
});

admin.MapGet("/autoapprove", async (OrnamentStore store) =>
    Results.Ok(new { enabled = await store.GetAutoApproveAsync() }));

admin.MapPost("/autoapprove", async (AutoApproveRequest body, OrnamentStore store, IHubContext<TreeHub> hub) =>
{
    var enabled = await store.SetAutoApproveAsync(body.Enabled);
    await hub.Clients.Group(TreeHub.AdminGroup).SendAsync("autoApproveChanged", enabled);
    return Results.Ok(new { enabled });
});

app.Run();

// ---------- Helpers ----------

static IResult Error(string message, int status = StatusCodes.Status400BadRequest) =>
    Results.Json(new { error = message }, statusCode: status);

// Behind Cloudflare the real visitor IP is in CF-Connecting-IP. Kestrel only listens on localhost,
// so every outside request comes through cloudflared, which sets this header itself.
static string ClientIp(HttpContext ctx) =>
    ctx.Request.Headers["CF-Connecting-IP"].FirstOrDefault()
    ?? ctx.Connection.RemoteIpAddress?.ToString()
    ?? "unknown";

static PartitionedRateLimiter<HttpContext> UploadLimiter(int permitsPerMinute, Func<HttpContext, string> key) =>
    PartitionedRateLimiter.Create<HttpContext, string>(ctx =>
        ctx.Request.Path.StartsWithSegments("/api/upload")
            ? RateLimitPartition.GetFixedWindowLimiter(key(ctx), _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = permitsPerMinute,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            })
            : RateLimitPartition.GetNoLimiter("other"));

// Trim, collapse whitespace, drop control characters, cut to max length.
static string CleanText(string? s, int max)
{
    if (string.IsNullOrWhiteSpace(s)) return "";
    var cleaned = string.Join(' ', s.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
    cleaned = new string(cleaned.Where(c => !char.IsControl(c)).ToArray());
    var info = new System.Globalization.StringInfo(cleaned); // count emoji as one character
    return info.LengthInTextElements <= max ? cleaned : info.SubstringByTextElements(0, max);
}

static (string Ext, string ContentType)? DetectImage(byte[] b)
{
    if (b.Length > 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF) return (".jpg", "image/jpeg");
    if (b.Length > 8 && b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47) return (".png", "image/png");
    if (b.Length > 12 && Encoding.ASCII.GetString(b, 0, 4) == "RIFF" && Encoding.ASCII.GetString(b, 8, 4) == "WEBP")
        return (".webp", "image/webp");
    return null;
}

record AutoApproveRequest(bool Enabled);
