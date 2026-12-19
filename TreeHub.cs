using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.SignalR;

namespace NewYearTree;

/// <summary>
/// Real-time channel. The server only pushes; clients never send data except JoinAdmin.
/// Events to everyone: ornamentApproved, ornamentRemoved, treeCleared.
/// Events to admins only: newPending, pendingRemoved, autoApproveChanged.
/// </summary>
public sealed class TreeHub(IConfiguration config) : Hub
{
    public const string AdminGroup = "admins";

    /// <summary>The admin page calls this after (re)connecting. Returns false on a wrong PIN.</summary>
    public async Task<bool> JoinAdmin(string pin)
    {
        var ok = PinMatches(pin, config["AdminPin"] ?? "");
        if (ok) await Groups.AddToGroupAsync(Context.ConnectionId, AdminGroup);
        return ok;
    }

    /// <summary>Hashes both values and compares in constant time, so timing reveals nothing about the PIN.</summary>
    public static bool PinMatches(string? given, string expected) =>
        !string.IsNullOrEmpty(expected) && given is not null &&
        CryptographicOperations.FixedTimeEquals(
            SHA256.HashData(Encoding.UTF8.GetBytes(given)),
            SHA256.HashData(Encoding.UTF8.GetBytes(expected)));
}
