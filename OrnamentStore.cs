using System.Text.Encodings.Web;
using System.Text.Json;

namespace NewYearTree;

/// <summary>One guest photo. Stored in data/ornaments.json.</summary>
public sealed class Ornament
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string? Wish { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public bool Approved { get; set; }
    public DateTimeOffset? ApprovedAt { get; set; }

    /// <summary>Index of the tree slot (0..TreeSlots-1). Null = pending, or rotated off the tree.</summary>
    public int? Slot { get; set; }

    /// <summary>File name inside data/photos (e.g. "abc123.jpg").</summary>
    public string FileName { get; set; } = "";
    public string ContentType { get; set; } = "image/jpeg";
}

/// <summary>What browsers receive (no file system details).</summary>
public sealed record OrnamentDto(
    string Id, string Name, string? Wish, DateTimeOffset CreatedAt,
    DateTimeOffset? ApprovedAt, int? Slot, string PhotoUrl)
{
    public static OrnamentDto From(Ornament o) =>
        new(o.Id, o.Name, o.Wish, o.CreatedAt, o.ApprovedAt, o.Slot, $"/api/photo/{o.Id}");
}

/// <summary>
/// Tiny "database": an in-memory list mirrored to data/ornaments.json, photos in data/photos.
/// Every public method takes the same SemaphoreSlim, so concurrent requests can't corrupt the state,
/// and the JSON file is rewritten (atomically, via a temp file) after every change.
/// </summary>
public sealed class OrnamentStore
{
    private sealed class StoreFile
    {
        public bool AutoApprove { get; set; }
        public List<Ornament> Ornaments { get; set; } = [];
    }

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
        // Keep Azerbaijani letters readable in the file (ə instead of \u0259).
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    private readonly SemaphoreSlim _lock = new(1, 1);
    private readonly string _jsonPath;
    private readonly string _photoDir;
    private readonly ILogger<OrnamentStore> _log;
    private readonly StoreFile _data;

    public int SlotCount { get; }

    public OrnamentStore(IConfiguration config, IWebHostEnvironment env, ILogger<OrnamentStore> log)
    {
        _log = log;
        var dataDir = Path.Combine(env.ContentRootPath, config["DataFolder"] ?? "data");
        _photoDir = Path.Combine(dataDir, "photos");
        _jsonPath = Path.Combine(dataDir, "ornaments.json");
        Directory.CreateDirectory(_photoDir);
        SlotCount = Math.Clamp(config.GetValue("TreeSlots", 60), 10, 200);

        _data = Load();

        // If TreeSlots was lowered since the last run, ornaments in vanished slots leave the tree.
        foreach (var o in _data.Ornaments.Where(o => o.Slot >= SlotCount)) o.Slot = null;

        _log.LogInformation("Data folder: {Dir} ({Count} ornaments loaded)", dataDir, _data.Ornaments.Count);
    }

    private StoreFile Load()
    {
        if (!File.Exists(_jsonPath)) return new StoreFile();
        try
        {
            return JsonSerializer.Deserialize<StoreFile>(File.ReadAllText(_jsonPath), JsonOptions) ?? new StoreFile();
        }
        catch (Exception ex)
        {
            // Never lose the old file: keep it aside and start empty.
            var backup = _jsonPath + $".corrupt-{DateTime.Now:yyyyMMdd-HHmmss}";
            File.Move(_jsonPath, backup);
            _log.LogError(ex, "ornaments.json could not be read, moved to {Backup}", backup);
            return new StoreFile();
        }
    }

    // Caller must hold _lock. Write to a temp file first so a crash mid-write can't leave half a file.
    private void Save()
    {
        var tmp = _jsonPath + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(_data, JsonOptions));
        File.Move(tmp, _jsonPath, overwrite: true);
    }

    private async Task<T> Locked<T>(Func<T> action)
    {
        await _lock.WaitAsync();
        try { return action(); }
        finally { _lock.Release(); }
    }

    // ---------- Queries ----------

    public Task<List<OrnamentDto>> GetApprovedAsync() => Locked(() =>
        _data.Ornaments.Where(o => o.Approved).OrderBy(o => o.ApprovedAt)
            .Select(OrnamentDto.From).ToList());

    public Task<List<OrnamentDto>> GetPendingAsync() => Locked(() =>
        _data.Ornaments.Where(o => !o.Approved).OrderBy(o => o.CreatedAt)
            .Select(OrnamentDto.From).ToList());

    public Task<bool> GetAutoApproveAsync() => Locked(() => _data.AutoApprove);

    public Task<bool> SetAutoApproveAsync(bool value) => Locked(() =>
    {
        _data.AutoApprove = value;
        Save();
        return value;
    });

    /// <summary>Returns (path, contentType) of a photo, or null if unknown.</summary>
    public Task<(string Path, string ContentType)?> GetPhotoAsync(string id) => Locked<(string, string)?>(() =>
    {
        var o = _data.Ornaments.FirstOrDefault(x => x.Id == id);
        return o is null ? null : (Path.Combine(_photoDir, o.FileName), o.ContentType);
    });

    // ---------- Commands ----------

    /// <summary>Saves a new upload. If auto-approve is on it is approved right away.</summary>
    public async Task<Ornament> AddAsync(string name, string? wish, byte[] photo, string extension, string contentType)
    {
        var id = Guid.NewGuid().ToString("N");
        var fileName = id + extension;
        // The file name is new and unique, so it can be written outside the lock.
        await File.WriteAllBytesAsync(Path.Combine(_photoDir, fileName), photo);

        return await Locked(() =>
        {
            var o = new Ornament
            {
                Id = id, Name = name, Wish = wish, CreatedAt = DateTimeOffset.Now,
                FileName = fileName, ContentType = contentType
            };
            _data.Ornaments.Add(o);
            if (_data.AutoApprove) ApproveCore(o);
            Save();
            return o;
        });
    }

    /// <summary>Approves a pending ornament and gives it a slot. Null if not found / already approved.</summary>
    public Task<Ornament?> ApproveAsync(string id) => Locked(() =>
    {
        var o = _data.Ornaments.FirstOrDefault(x => x.Id == id && !x.Approved);
        if (o is null) return null;
        ApproveCore(o);
        Save();
        return o;
    });

    /// <summary>
    /// Slot strategy when the tree is full: ROTATION. The ornament that has been on the tree the longest
    /// gives its slot to the newcomer (it stays "approved" with Slot = null, so it still counts as a guest
    /// and the admin still sees it). Ornament size never changes, so faces stay recognisable from
    /// across the room, and the newest guests are always visible.
    /// </summary>
    private void ApproveCore(Ornament o)
    {
        var used = _data.Ornaments.Where(x => x.Slot is not null).Select(x => x.Slot!.Value).ToHashSet();
        var free = Enumerable.Range(0, SlotCount).Where(s => !used.Contains(s)).ToList();

        int slot;
        if (free.Count > 0)
        {
            // A random free slot spreads early guests over the whole tree instead of filling row by row.
            slot = free[Random.Shared.Next(free.Count)];
        }
        else
        {
            var oldest = _data.Ornaments.Where(x => x.Slot is not null).MinBy(x => x.ApprovedAt)!;
            slot = oldest.Slot!.Value;
            oldest.Slot = null;
        }

        o.Approved = true;
        o.ApprovedAt = DateTimeOffset.Now;
        o.Slot = slot;
    }

    /// <summary>Deletes an ornament (pending or approved) and its photo.</summary>
    /// <param name="approved">true = only delete if approved, false = only if pending.</param>
    public Task<bool> DeleteAsync(string id, bool approved) => Locked(() =>
    {
        var o = _data.Ornaments.FirstOrDefault(x => x.Id == id && x.Approved == approved);
        if (o is null) return false;
        _data.Ornaments.Remove(o);
        Save();
        TryDeleteFile(o.FileName);
        return true;
    });

    /// <summary>Removes everything (pending + approved) and deletes all photo files.</summary>
    public Task<int> ClearAsync() => Locked(() =>
    {
        var count = _data.Ornaments.Count;
        _data.Ornaments.Clear();
        Save();
        foreach (var file in Directory.GetFiles(_photoDir)) TryDeleteFile(Path.GetFileName(file));
        return count;
    });

    private void TryDeleteFile(string fileName)
    {
        try { File.Delete(Path.Combine(_photoDir, fileName)); }
        catch (Exception ex) { _log.LogWarning(ex, "Could not delete photo {File}", fileName); }
    }
}
