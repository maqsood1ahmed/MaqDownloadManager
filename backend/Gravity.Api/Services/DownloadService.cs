using System.Collections.Concurrent;
using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Serialization;
using Gravity.Api.Models;
using YoutubeExplode;
using YoutubeExplode.Videos.Streams;
using YoutubeExplode.Common;
using CliWrap;
using Serilog;

namespace Gravity.Api.Services;

public interface IDownloadService
{
    Task<VideoInfo> GetVideoInfoAsync(string url);
    Task StartDownloadAsync(DownloadRequest request);
    IEnumerable<DownloadStatus> GetActiveDownloads();
    void CancelDownload(string id);
    void RemoveDownload(string id, bool deleteFile);
    void SetSpeedLimit(long bytesPerSecond);
    long GetSpeedLimit();
}

public class DownloadService : IDownloadService
{
    private readonly YoutubeClient _youtube = new();
    private readonly ConcurrentDictionary<string, (DownloadStatus Status, CancellationTokenSource Cts)> _downloads = new();
    private readonly string _defaultDownloadFolder;
    private long _speedLimitBytesPerSecond = 0; // 0 = No Limit

    public DownloadService()
    {
        _defaultDownloadFolder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads", "GravityDownloads");
        if (!Directory.Exists(_defaultDownloadFolder)) Directory.CreateDirectory(_defaultDownloadFolder);
    }

    public void SetSpeedLimit(long bytesPerSecond)
    {
        _speedLimitBytesPerSecond = bytesPerSecond;
        Log.Information("Global speed limit set to {Limit} B/s", bytesPerSecond);
    }

    public long GetSpeedLimit() => _speedLimitBytesPerSecond;

    public async Task<VideoInfo> GetVideoInfoAsync(string url)
    {
        if (url.Contains("tiktok.com") || url.Contains("v.douyin.com"))
        {
            return await GetTikTokInfoAsync(url);
        }

        if (!url.Contains("youtube.com") && !url.Contains("youtu.be") && !url.Contains("youtube-nocookie.com"))
        {
            return await GetDirectFileInfoAsync(url);
        }

        var video = await _youtube.Videos.GetAsync(url);
        var manifest = await _youtube.Videos.Streams.GetManifestAsync(url);
        
        Log.Information("Stream manifest retrieved. Muxed: {MuxedCount}, VideoOnly: {VideoCount}, AudioOnly: {AudioCount}", 
            manifest.GetMuxedStreams().Count(), manifest.GetVideoOnlyStreams().Count(), manifest.GetAudioOnlyStreams().Count());

        var qualities = manifest.GetVideoStreams()
            .GroupBy(s => new { s.Container.Name, s.VideoQuality.Label })
            .Select(g => g.OrderByDescending(s => s is MuxedStreamInfo) // Muxed first
                          .ThenByDescending(s => s.Bitrate)
                          .First())
            .OrderByDescending(s => s.VideoQuality.MaxHeight)
            .ThenByDescending(s => s.Bitrate)
            .Select(s => {
                var label = s.VideoQuality.Label;
                if (s.VideoQuality.MaxHeight >= 2160) label += " (4K)";
                else if (s.VideoQuality.MaxHeight >= 1440) label += " (2K)";
                else if (s.VideoQuality.MaxHeight >= 1080) label += " (HD)";
                
                return new StreamQualityInfo(
                    Tag: s.Container.Name + "_" + s.VideoQuality.Label + (s is VideoOnlyStreamInfo ? "_vo" : ""),
                    VideoQuality: label,
                    Container: s.Container.Name,
                    SizeBytes: s.Size.Bytes,
                    Url: s.Url ?? ""
                );
            });

        return new VideoInfo(
            Id: video.Id.Value,
            Title: video.Title ?? "Unknown Video",
            Author: video.Author.ChannelTitle ?? "Unknown Author",
            Duration: video.Duration?.ToString() ?? "Unknown",
            ThumbnailUrl: video.Thumbnails.OrderByDescending(t => t.Resolution.Area).FirstOrDefault()?.Url ?? "",
            Qualities: qualities
        );
    }

    private async Task<VideoInfo> GetTikTokInfoAsync(string url)
    {
        using var client = new HttpClient();
        client.DefaultRequestHeaders.Add("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36");
        var content = new FormUrlEncodedContent(new[]
        {
            new KeyValuePair<string, string>("url", url),
            new KeyValuePair<string, string>("hd", "1")
        });
        var response = await client.PostAsync("https://www.tikwm.com/api/", content);
        var json = await response.Content.ReadAsStringAsync();
        var data = JsonSerializer.Deserialize<TikTokApiResponse>(json);

        if (data?.Data == null) throw new Exception("Failed to fetch TikTok info. Please check the URL.");

        string NormalizeUrl(string? url, string? id)
        {
            if (string.IsNullOrEmpty(url)) return "";
            if (url.StartsWith("http")) return url;
            // Use the more reliable media play URL pattern if ID is available
            if (!string.IsNullOrEmpty(id)) return $"https://www.tikwm.com/video/media/play/{id}.mp4";
            return "https://www.tikwm.com" + (url.StartsWith("/") ? "" : "/") + url;
        }

        async Task<long> GetUrlSizeAsync(string url)
        {
            if (string.IsNullOrEmpty(url)) return 0;
            try
            {
                using var client = new HttpClient();
                client.Timeout = TimeSpan.FromSeconds(5);
                client.DefaultRequestHeaders.Add("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36");
                using var response = await client.SendAsync(new HttpRequestMessage(HttpMethod.Head, url), HttpCompletionOption.ResponseHeadersRead);
                return response.Content.Headers.ContentLength ?? 0;
            }
            catch { return 0; }
        }

        var tiktokId = data.Data.Id;
        var hdUrl = NormalizeUrl(data.Data.Hdplay ?? data.Data.Play, tiktokId);
        var sdUrl = NormalizeUrl(data.Data.Play, tiktokId);
        var wmUrl = NormalizeUrl(data.Data.Wmplay, tiktokId);
        var auUrl = NormalizeUrl(data.Data.Music, tiktokId);

        var tasks = new List<Task<long>>
        {
            GetUrlSizeAsync(hdUrl),
            GetUrlSizeAsync(sdUrl),
            GetUrlSizeAsync(wmUrl),
            GetUrlSizeAsync(auUrl)
        };

        var sizes = await Task.WhenAll(tasks);

        var qualities = new List<StreamQualityInfo>
        {
            new StreamQualityInfo("hd_no_watermark", "Ultra HD (No Watermark)", "mp4", sizes[0], hdUrl),
            new StreamQualityInfo("no_watermark", "No Watermark (HD)", "mp4", sizes[1], sdUrl),
            new StreamQualityInfo("watermark", "With Watermark", "mp4", sizes[2], wmUrl),
            new StreamQualityInfo("audio", "Audio Only (MP3)", "mp3", sizes[3], auUrl)
        };

        return new VideoInfo(
            Id: data.Data.Id ?? Guid.NewGuid().ToString(),
            Title: data.Data.Title ?? "TikTok Video",
            Author: data.Data.Author?.Nickname ?? "TikTok Author",
            Duration: "N/A",
            ThumbnailUrl: data.Data.Cover ?? "",
            Qualities: qualities
        );
    }

    public async Task StartDownloadAsync(DownloadRequest request)
    {
        if (request.Url.Contains("tiktok.com") || request.Url.Contains("v.douyin.com"))
        {
            await StartTikTokDownloadAsync(request);
            return;
        }

        if (!request.Url.Contains("youtube.com") && !request.Url.Contains("youtu.be") && !request.Url.Contains("youtube-nocookie.com"))
        {
            await StartDirectFileDownloadAsync(request);
            return;
        }

        var video = await _youtube.Videos.GetAsync(request.Url);
        var manifest = await _youtube.Videos.Streams.GetManifestAsync(request.Url);
        
        IStreamInfo? streamInfo = null;
        var allVideoStreams = manifest.GetVideoStreams().OrderByDescending(s => s.VideoQuality.MaxHeight).ThenByDescending(s => s.Bitrate).ToList();
        var muxedStreams = manifest.GetMuxedStreams().OrderByDescending(s => s.VideoQuality.MaxHeight).ThenByDescending(s => s.Bitrate).ToList();

        if (request.AudioOnly || request.QualityTag == "audio")
        {
            streamInfo = manifest.GetAudioOnlyStreams().GetWithHighestBitrate();
        }
        else if (request.QualityTag == "max" || string.IsNullOrEmpty(request.QualityTag))
        {
            // Prefer muxed streams for "max" if they are at least 720p, otherwise take the absolute best video
            var bestMuxed = muxedStreams.FirstOrDefault();
            var bestOverall = allVideoStreams.FirstOrDefault();
            
            if (bestMuxed != null && bestMuxed.VideoQuality.MaxHeight >= 720)
                streamInfo = bestMuxed;
            else
                streamInfo = bestOverall ?? bestMuxed;
        }
        else
        {
            // 1. Try exact tag match
            streamInfo = allVideoStreams.FirstOrDefault(s => (s.Container.Name + "_" + s.VideoQuality.Label + (s is VideoOnlyStreamInfo ? "_vo" : "")) == request.QualityTag);
            
            // 2. Try resolution match
            if (streamInfo == null)
            {
                streamInfo = allVideoStreams.FirstOrDefault(s => s.VideoQuality.Label.Contains(request.QualityTag));
            }

            // 3. Fallback
            streamInfo ??= muxedStreams.FirstOrDefault() ?? allVideoStreams.FirstOrDefault();
        }

        if (streamInfo == null) throw new Exception("No suitable stream found.");

        var id = Guid.NewGuid().ToString();
        var containerExt = streamInfo.Container.Name;
        var fileName = !string.IsNullOrEmpty(request.CustomFileName)
            ? SanitizeFileName(request.CustomFileName)
            : SanitizeFileName($"{video.Title}.{containerExt}");

        if (!fileName.EndsWith($".{containerExt}", StringComparison.OrdinalIgnoreCase))
        {
            fileName += $".{containerExt}";
        }
        
        var downloadPath = !string.IsNullOrEmpty(request.CustomPath) && Directory.Exists(request.CustomPath)
            ? request.CustomPath
            : _defaultDownloadFolder;

        var filePath = Path.Combine(downloadPath, fileName);
        
        var cts = new CancellationTokenSource();
        var status = new DownloadStatus(
            id, 
            video.Title, 
            0, 
            "0 KB/s", 
            "Downloading", 
            "Calculating...", 
            filePath,
            OriginalUrl: request.Url,
            QualityTag: request.QualityTag,
            AudioOnly: request.AudioOnly,
            SizeBytes: streamInfo.Size.Bytes,
            Container: streamInfo.Container.Name
        );
        
        _downloads[id] = (status, cts);

        _ = Task.Run(async () =>
        {
            var stopwatch = Stopwatch.StartNew();
            long lastBytes = 0;
            var lastUpdate = DateTime.Now;

            try
            {
                var progress = new Progress<double>(p => 
                {
                    if (_downloads.TryGetValue(id, out var current))
                    {
                        var now = DateTime.Now;
                        var elapsedSeconds = (now - lastUpdate).TotalSeconds;
                        
                        if (elapsedSeconds >= 1.0) // Update speed every second
                        {
                            long currentBytes = (long)(p * status.SizeBytes);
                            long deltaBytes = currentBytes - lastBytes;
                            double speedBps = deltaBytes / elapsedSeconds;
                            
                            string speedStr = FormatSpeed(speedBps);
                            string etaStr = FormatEta(speedBps, status.SizeBytes - currentBytes);

                            _downloads[id] = (current.Status with { 
                                Progress = Math.Round(p * 100, 1),
                                Speed = speedStr,
                                Eta = etaStr
                            }, current.Cts);

                            lastBytes = currentBytes;
                            lastUpdate = now;
                        }
                        else
                        {
                            // Just update progress
                            _downloads[id] = (current.Status with { Progress = Math.Round(p * 100, 1) }, current.Cts);
                        }
                    }
                });

                if (streamInfo is VideoOnlyStreamInfo videoStream && !request.AudioOnly)
                {
                    var audioStream = manifest.GetAudioOnlyStreams().GetWithHighestBitrate();
                    
                    // Update size to reflect both streams
                    var totalSize = videoStream.Size.Bytes + audioStream.Size.Bytes;
                    if (_downloads.TryGetValue(id, out var current))
                    {
                        _downloads[id] = (current.Status with { SizeBytes = totalSize }, current.Cts);
                    }

                    var videoTmp = filePath + ".video.tmp";
                    var audioTmp = filePath + ".audio.tmp";

                    // Try to find ffmpeg in common paths
                    string ffmpegPath = "ffmpeg";
                    if (!OperatingSystem.IsWindows())
                    {
                        var commonPaths = new[] { "/usr/local/bin/ffmpeg", "/opt/homebrew/bin/ffmpeg", "/usr/bin/ffmpeg" };
                        foreach (var path in commonPaths)
                        {
                            if (File.Exists(path))
                            {
                                ffmpegPath = path;
                                break;
                            }
                        }
                    }

                    try
                    {
                        // Download both to temp files
                        await _youtube.Videos.Streams.DownloadAsync(videoStream, videoTmp, progress, cts.Token);
                        await _youtube.Videos.Streams.DownloadAsync(audioStream, audioTmp, null, cts.Token);

                        // Mux using ffmpeg
                        var stdErrBuf = new System.Text.StringBuilder();
                        var muxResult = await CliWrap.Cli.Wrap(ffmpegPath)
                            .WithArguments(new[] {
                                "-y",
                                "-i", videoTmp,
                                "-i", audioTmp,
                                "-c", "copy",
                                "-map", "0:v:0",
                                "-map", "1:a:0",
                                "-shortest",
                                filePath
                            })
                            .WithStandardErrorPipe(CliWrap.PipeTarget.ToStringBuilder(stdErrBuf))
                            .WithValidation(CliWrap.CommandResultValidation.None)
                            .ExecuteAsync(cts.Token);

                        // ffmpeg often exits with non-zero codes (e.g. 234) due to minor
                        // stream warnings, but still produces a perfectly valid output file.
                        // Only treat it as a failure if the output file is missing or empty.
                        if (!File.Exists(filePath) || new FileInfo(filePath).Length == 0)
                        {
                            Log.Warning("ffmpeg mux failed (exit {ExitCode}). Stderr: {Stderr}. Falling back to muxed stream download.", muxResult.ExitCode, stdErrBuf.ToString());
                            // Fallback: download a pre-muxed stream directly
                            var muxedFallback = manifest.GetMuxedStreams().GetWithHighestVideoQuality();
                            if (muxedFallback != null)
                            {
                                await _youtube.Videos.Streams.DownloadAsync(muxedFallback, filePath, progress, cts.Token);
                            }
                            else
                            {
                                // Last resort: just keep the video-only file
                                File.Copy(videoTmp, filePath, true);
                            }
                        }

                        if (File.Exists(videoTmp)) File.Delete(videoTmp);
                        if (File.Exists(audioTmp)) File.Delete(audioTmp);
                    }
                    catch (Exception muxEx)
                    {
                        Log.Warning(muxEx, "ffmpeg mux process threw. Attempting muxed stream fallback.");
                        if (File.Exists(videoTmp)) File.Delete(videoTmp);
                        if (File.Exists(audioTmp)) File.Delete(audioTmp);

                        // Fallback: download a pre-muxed stream directly
                        try
                        {
                            var muxedFallback = manifest.GetMuxedStreams().GetWithHighestVideoQuality();
                            if (muxedFallback != null)
                            {
                                await _youtube.Videos.Streams.DownloadAsync(muxedFallback, filePath, progress, cts.Token);
                            }
                            else throw;
                        }
                        catch { throw muxEx; }
                    }
                }
                else
                {
                    await _youtube.Videos.Streams.DownloadAsync(streamInfo, filePath, progress, cts.Token);
                }
                
                if (_downloads.TryGetValue(id, out var final))
                {
                    _downloads[id] = (final.Status with { Status = "Completed", Progress = 100, Eta = "Done", Speed = "0 KB/s" }, final.Cts);
                }
            }
            catch (OperationCanceledException)
            {
                if (_downloads.TryGetValue(id, out var final))
                {
                    _downloads[id] = (final.Status with { Status = "Cancelled", Speed = "0 KB/s", Eta = "N/A" }, final.Cts);
                }
            }
            catch (Exception ex)
            {
                if (_downloads.TryGetValue(id, out var final))
                {
                    _downloads[id] = (final.Status with { Status = "Failed", ErrorMessage = ex.Message, Speed = "0 KB/s", Eta = "N/A" }, final.Cts);
                }
            }
            finally
            {
                stopwatch.Stop();
            }
        });
    }

    private string FormatSpeed(double bps)
    {
        if (bps < 1024) return $"{bps:F0} B/s";
        if (bps < 1024 * 1024) return $"{bps / 1024:F1} KB/s";
        return $"{bps / (1024 * 1024):F1} MB/s";
    }

    private string FormatEta(double bps, long remainingBytes)
    {
        if (bps <= 0) return "Unknown";
        var secondsRemaining = remainingBytes / bps;
        var time = TimeSpan.FromSeconds(secondsRemaining);
        
        if (time.TotalHours >= 1) return $"{(int)time.TotalHours}h {time.Minutes}m remaining";
        if (time.TotalMinutes >= 1) return $"{(int)time.TotalMinutes}m {time.Seconds}s remaining";
        return $"{(int)time.TotalSeconds}s remaining";
    }

    public IEnumerable<DownloadStatus> GetActiveDownloads() => _downloads.Values.Select(v => v.Status);

    public void CancelDownload(string id)
    {
        if (_downloads.TryGetValue(id, out var download))
        {
            download.Cts.Cancel();
        }
    }

    public void RemoveDownload(string id, bool deleteFile)
    {
        if (_downloads.TryRemove(id, out var download))
        {
            if (deleteFile && !string.IsNullOrEmpty(download.Status.FilePath) && File.Exists(download.Status.FilePath))
            {
                try
                {
                    File.Delete(download.Status.FilePath);
                }
                catch (Exception ex)
                {
                    Debug.WriteLine($"Failed to delete file: {ex.Message}");
                }
            }
        }
    }

    private async Task StartTikTokDownloadAsync(DownloadRequest request)
    {
        var info = await GetTikTokInfoAsync(request.Url);
        var quality = info.Qualities.FirstOrDefault(q => q.Tag == request.QualityTag) ?? info.Qualities.First();
        
        var id = Guid.NewGuid().ToString();
        var container = quality.Container;
        var fileName = SanitizeFileName($"{info.Title}.{container}");
        
        var downloadPath = !string.IsNullOrEmpty(request.CustomPath) && Directory.Exists(request.CustomPath)
            ? request.CustomPath
            : _defaultDownloadFolder;

        var filePath = Path.Combine(downloadPath, fileName);
        var cts = new CancellationTokenSource();
        
        var status = new DownloadStatus(
            Id: id,
            Title: info.Title,
            Progress: 0,
            Speed: "0 KB/s",
            Status: "Downloading",
            Eta: "Calculating...",
            FilePath: filePath,
            OriginalUrl: request.Url,
            QualityTag: request.QualityTag,
            AudioOnly: request.AudioOnly,
            SizeBytes: 0,
            Container: container
        );
        _downloads[id] = (status, cts);

_ = Task.Run(async () =>
        {
            try
            {
                var ffmpegPath = FindFfmpeg();
                bool ffmpegSuccess = false;

                if (!string.IsNullOrEmpty(ffmpegPath))
                {
                    try
                    {
                        var stdErrBuffer = new System.Text.StringBuilder();
                        // Use ffmpeg with re-encoding to ENSURE the format is correct for QuickTime/macOS
                        // Re-encoding is safer than 'copy' for TikTok streams which are often malformed
                        var result = await CliWrap.Cli.Wrap(ffmpegPath)
                            .WithArguments(args => args
                                .Add("-user_agent").Add("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
                                .Add("-i").Add(quality.Url)
                                .Add("-c:v").Add("libx264")
                                .Add("-preset").Add("superfast")
                                .Add("-crf").Add("23")
                                .Add("-c:a").Add("aac")
                                .Add("-b:a").Add("128k")
                                .Add("-movflags").Add("+faststart")
                                .Add("-f").Add("mp4")
                                .Add("-y").Add(filePath)
                            )
                            .WithStandardErrorPipe(CliWrap.PipeTarget.ToStringBuilder(stdErrBuffer))
                            .WithValidation(CliWrap.CommandResultValidation.None)
                            .ExecuteAsync(cts.Token);

                        if (File.Exists(filePath) && new FileInfo(filePath).Length > 0)
                        {
                            ffmpegSuccess = true;
                        }
                        else
                        {
                            Log.Warning("ffmpeg conversion did not produce a valid file. Exit code: {ExitCode}. Stderr: {Stderr}. Falling back to direct HTTP download.", result.ExitCode, stdErrBuffer.ToString());
                        }
                    }
                    catch (Exception ffmpegEx)
                    {
                        Log.Warning(ffmpegEx, "ffmpeg execution failed for TikTok conversion. Falling back to direct HTTP download.");
                    }
                }

                if (!ffmpegSuccess)
                {
                    // Fallback to HttpClient if ffmpeg is missing or failed
                    using var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = true });
                    client.Timeout = TimeSpan.FromMinutes(10);
                    client.DefaultRequestHeaders.Add("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36");
                    
                    using var response = await client.GetAsync(quality.Url, HttpCompletionOption.ResponseHeadersRead, cts.Token);
                    response.EnsureSuccessStatusCode();
                    
                    using (var contentStream = await response.Content.ReadAsStreamAsync(cts.Token))
                    using (var fileStream = new FileStream(filePath, FileMode.Create, FileAccess.Write, FileShare.None, 16384, true))
                    {
                        await contentStream.CopyToAsync(fileStream, cts.Token);
                    }
                }

                if (_downloads.TryGetValue(id, out var final))
                {
                    _downloads[id] = (final.Status with { Status = "Completed", Progress = 100, Speed = "Done", Eta = "Done" }, final.Cts);
                }
            }
            catch (Exception ex)
            {
                Log.Error(ex, "TikTok download failed for {Id}", id);
                if (_downloads.TryGetValue(id, out var final))
                {
                    _downloads[id] = (final.Status with { Status = "Failed", ErrorMessage = ex.Message }, final.Cts);
                }
            }
        });
    }

    private string FindFfmpeg()
    {
        if (OperatingSystem.IsWindows()) return "ffmpeg.exe";
        var commonPaths = new[] { "/usr/local/bin/ffmpeg", "/opt/homebrew/bin/ffmpeg", "/usr/bin/ffmpeg" };
        foreach (var path in commonPaths)
        {
            if (File.Exists(path))
            {
                try
                {
                    var fileInfo = new FileInfo(path);
                    if (fileInfo.LinkTarget != null)
                    {
                        var resolved = fileInfo.ResolveLinkTarget(true);
                        if (resolved != null && resolved.Exists)
                        {
                            return resolved.FullName;
                        }
                    }
                }
                catch { }
                return path;
            }
        }
        return "ffmpeg";
    }

    private string SanitizeFileName(string fileName)
    {
        foreach (char c in Path.GetInvalidFileNameChars())
        {
            fileName = fileName.Replace(c, '_');
        }
        return fileName;
    }

    private async Task<VideoInfo> GetDirectFileInfoAsync(string url)
    {
        using var client = new HttpClient();
        client.DefaultRequestHeaders.Add("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36");
        
        long sizeBytes = 0;
        string contentType = "application/octet-stream";
        string fileName = "";

        try
        {
            using var response = await client.SendAsync(new HttpRequestMessage(HttpMethod.Head, url), HttpCompletionOption.ResponseHeadersRead);
            sizeBytes = response.Content.Headers.ContentLength ?? 0;
            if (response.Content.Headers.ContentType != null)
            {
                contentType = response.Content.Headers.ContentType.MediaType ?? "application/octet-stream";
            }

            if (response.Headers.TryGetValues("Content-Disposition", out var values))
            {
                var contentDisposition = string.Join(" ", values);
                var match = System.Text.RegularExpressions.Regex.Match(contentDisposition, "filename\\*?=\\s*(?:UTF-8'')?\"?([^\"]+)\"?");
                if (match.Success)
                {
                    fileName = Uri.UnescapeDataString(match.Groups[1].Value);
                }
            }
        }
        catch { }

        if (string.IsNullOrEmpty(fileName))
        {
            try
            {
                var uri = new Uri(url);
                fileName = Path.GetFileName(uri.LocalPath);
            }
            catch { }
        }

        if (string.IsNullOrEmpty(fileName))
        {
            fileName = "downloaded_file";
        }

        var extension = Path.GetExtension(fileName).TrimStart('.').ToLower();
        if (string.IsNullOrEmpty(extension))
        {
            extension = contentType switch
            {
                "application/zip" => "zip",
                "application/x-rar-compressed" => "rar",
                "application/pdf" => "pdf",
                "image/jpeg" => "jpg",
                "image/png" => "png",
                "image/gif" => "gif",
                "audio/mpeg" => "mp3",
                "video/mp4" => "mp4",
                "application/x-msdownload" => "exe",
                "application/octet-stream" => "bin",
                _ => "bin"
            };
            fileName = fileName + "." + extension;
        }

        var host = "Unknown Source";
        try
        {
            host = new Uri(url).Host;
        }
        catch { }

        var qualities = new List<StreamQualityInfo>
        {
            new StreamQualityInfo(
                Tag: "direct",
                VideoQuality: "Original File",
                Container: extension,
                SizeBytes: sizeBytes,
                Url: url
            )
        };

        return new VideoInfo(
            Id: Guid.NewGuid().ToString(),
            Title: fileName,
            Author: host,
            Duration: "Direct Download",
            ThumbnailUrl: "",
            Qualities: qualities
        );
    }

    private async Task StartDirectFileDownloadAsync(DownloadRequest request)
    {
        var id = Guid.NewGuid().ToString();
        var fileName = "";
        long sizeBytes = 0;
        
        // Use a separate short-lived HttpClient for metadata (HEAD request) only.
        // The download itself creates its own client inside Task.Run to avoid disposal issues.
        if (!string.IsNullOrEmpty(request.CustomFileName))
        {
            fileName = request.CustomFileName;
            try
            {
                using var metaClient = new HttpClient();
                metaClient.DefaultRequestHeaders.Add("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36");
                using var response = await metaClient.SendAsync(new HttpRequestMessage(HttpMethod.Head, request.Url), HttpCompletionOption.ResponseHeadersRead);
                sizeBytes = response.Content.Headers.ContentLength ?? 0;
            }
            catch { }
        }
        else
        {
            var uri = new Uri(request.Url);
            fileName = Path.GetFileName(uri.LocalPath);
            if (string.IsNullOrEmpty(fileName)) fileName = "downloaded_file";
            
            try
            {
                using var metaClient = new HttpClient();
                metaClient.DefaultRequestHeaders.Add("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36");
                using var response = await metaClient.SendAsync(new HttpRequestMessage(HttpMethod.Head, request.Url), HttpCompletionOption.ResponseHeadersRead);
                sizeBytes = response.Content.Headers.ContentLength ?? 0;
                
                if (response.Headers.TryGetValues("Content-Disposition", out var values))
                {
                    var contentDisposition = string.Join(" ", values);
                    var match = System.Text.RegularExpressions.Regex.Match(contentDisposition, "filename\\*?=\\s*(?:UTF-8'')?\"?([^\"]+)\"?");
                    if (match.Success)
                    {
                        fileName = Uri.UnescapeDataString(match.Groups[1].Value);
                    }
                }
            }
            catch { }
        }

        fileName = SanitizeFileName(fileName);
        var downloadPath = !string.IsNullOrEmpty(request.CustomPath) && Directory.Exists(request.CustomPath)
            ? request.CustomPath
            : _defaultDownloadFolder;

        var filePath = Path.Combine(downloadPath, fileName);
        
        int fileIndex = 1;
        while (File.Exists(filePath))
        {
            var nameWithoutExt = Path.GetFileNameWithoutExtension(fileName);
            var ext = Path.GetExtension(fileName);
            filePath = Path.Combine(downloadPath, $"{nameWithoutExt} ({fileIndex}){ext}");
            fileIndex++;
        }

        var cts = new CancellationTokenSource();
        var status = new DownloadStatus(
            id, 
            fileName, 
            0, 
            "0 KB/s", 
            "Downloading", 
            "Calculating...", 
            filePath,
            OriginalUrl: request.Url,
            QualityTag: "direct",
            AudioOnly: false,
            SizeBytes: sizeBytes,
            Container: Path.GetExtension(fileName).TrimStart('.').ToLower()
        );
        
        _downloads[id] = (status, cts);

        _ = Task.Run(async () =>
        {
            var stopwatch = Stopwatch.StartNew();
            long lastBytes = 0;
            var lastUpdate = DateTime.Now;
            var speedLimitStopwatch = Stopwatch.StartNew();
            long bytesReadThisPeriod = 0;

            try
            {
                using var client = new HttpClient();
                client.DefaultRequestHeaders.Add("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36");
                using var getResponse = await client.GetAsync(request.Url, HttpCompletionOption.ResponseHeadersRead, cts.Token);
                getResponse.EnsureSuccessStatusCode();

                if (sizeBytes == 0)
                {
                    sizeBytes = getResponse.Content.Headers.ContentLength ?? 0;
                    if (_downloads.TryGetValue(id, out var curr))
                    {
                        _downloads[id] = (curr.Status with { SizeBytes = sizeBytes }, curr.Cts);
                    }
                }

                using (var contentStream = await getResponse.Content.ReadAsStreamAsync(cts.Token))
                using (var fileStream = new FileStream(filePath, FileMode.Create, FileAccess.Write, FileShare.None, 16384, true))
                {
                    var buffer = new byte[16384];
                    int bytesRead;
                    long totalBytesRead = 0;

                    while ((bytesRead = await contentStream.ReadAsync(buffer, 0, buffer.Length, cts.Token)) > 0)
                    {
                        await fileStream.WriteAsync(buffer, 0, bytesRead, cts.Token);
                        totalBytesRead += bytesRead;
                        bytesReadThisPeriod += bytesRead;

                        var now = DateTime.Now;
                        var elapsedSeconds = (now - lastUpdate).TotalSeconds;
                        
                        if (elapsedSeconds >= 0.5)
                        {
                            double progressVal = sizeBytes > 0 ? ((double)totalBytesRead / sizeBytes) * 100 : 0;
                            long deltaBytes = totalBytesRead - lastBytes;
                            double speedBps = deltaBytes / elapsedSeconds;
                            
                            string speedStr = FormatSpeed(speedBps);
                            string etaStr = sizeBytes > 0 ? FormatEta(speedBps, sizeBytes - totalBytesRead) : "Unknown";

                            if (_downloads.TryGetValue(id, out var current))
                            {
                                _downloads[id] = (current.Status with { 
                                    Progress = Math.Round(progressVal, 1),
                                    Speed = speedStr,
                                    Eta = etaStr
                                }, current.Cts);
                            }

                            lastBytes = totalBytesRead;
                            lastUpdate = now;
                        }

                        // Apply speed limiting
                        var speedLimit = _speedLimitBytesPerSecond;
                        if (speedLimit > 0)
                        {
                            var elapsedMs = speedLimitStopwatch.ElapsedMilliseconds;
                            if (elapsedMs > 0)
                            {
                                double currentSpeed = (bytesReadThisPeriod / (elapsedMs / 1000.0));
                                if (currentSpeed > speedLimit)
                                {
                                    double expectedTimeMs = (bytesReadThisPeriod / (double)speedLimit) * 1000.0;
                                    double excessTimeMs = expectedTimeMs - elapsedMs;
                                    if (excessTimeMs > 1)
                                    {
                                        await Task.Delay((int)excessTimeMs, cts.Token);
                                    }
                                }
                            }
                            if (speedLimitStopwatch.ElapsedMilliseconds > 1000)
                            {
                                speedLimitStopwatch.Restart();
                                bytesReadThisPeriod = 0;
                            }
                        }
                    }
                }

                if (_downloads.TryGetValue(id, out var final))
                {
                    _downloads[id] = (final.Status with { Status = "Completed", Progress = 100, Eta = "Done", Speed = "0 KB/s" }, final.Cts);
                }
            }
            catch (OperationCanceledException)
            {
                if (_downloads.TryGetValue(id, out var final))
                {
                    _downloads[id] = (final.Status with { Status = "Cancelled", Speed = "0 KB/s", Eta = "N/A" }, final.Cts);
                }
            }
            catch (Exception ex)
            {
                if (_downloads.TryGetValue(id, out var final))
                {
                    _downloads[id] = (final.Status with { Status = "Failed", ErrorMessage = ex.Message, Speed = "0 KB/s", Eta = "N/A" }, final.Cts);
                }
            }
            finally
            {
                stopwatch.Stop();
            }
        });
    }
}

public class TikTokApiResponse
{
    [JsonPropertyName("code")] public int Code { get; set; }
    [JsonPropertyName("msg")] public string? Msg { get; set; }
    [JsonPropertyName("data")] public TikTokData? Data { get; set; }
}

public class TikTokData
{
    [JsonPropertyName("id")] public string? Id { get; set; }
    [JsonPropertyName("title")] public string? Title { get; set; }
    [JsonPropertyName("cover")] public string? Cover { get; set; }
    [JsonPropertyName("play")] public string? Play { get; set; }
    [JsonPropertyName("wmplay")] public string? Wmplay { get; set; }
    [JsonPropertyName("hdplay")] public string? Hdplay { get; set; }
    [JsonPropertyName("music")] public string? Music { get; set; }
    [JsonPropertyName("author")] public TikTokAuthor? Author { get; set; }
}

public class TikTokAuthor
{
    [JsonPropertyName("nickname")] public string? Nickname { get; set; }
}
