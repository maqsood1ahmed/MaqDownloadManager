namespace Gravity.Api.Models;

public record VideoInfo(
    string Id,
    string Title,
    string Author,
    string Duration,
    string ThumbnailUrl,
    IEnumerable<StreamQualityInfo> Qualities
);

public record StreamQualityInfo(
    string Tag,
    string VideoQuality,
    string Container,
    long SizeBytes,
    string Url
);

public record DownloadRequest(
    string Url,
    string QualityTag,
    bool AudioOnly = false,
    string? CustomPath = null,
    string? CustomFileName = null
);

public record DownloadStatus(
    string Id,
    string Title,
    double Progress,
    string Speed,
    string Status, // Pending, Downloading, Completed, Failed, Cancelled
    string Eta,
    string? FilePath = null,
    string? ErrorMessage = null,
    // Original parameters for retry
    string? OriginalUrl = null,
    string? QualityTag = null,
    bool AudioOnly = false,
    // Metadata for UI
    long SizeBytes = 0,
    string Container = "unknown"
);

public record SpeedLimitRequest(long Limit);

