using Gravity.Api.Services;
using Serilog;
using Gravity.Api.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;

var builder = WebApplication.CreateBuilder(args);

// Configure Serilog
Log.Logger = new LoggerConfiguration()
    .WriteTo.Console()
    .CreateLogger();

builder.Host.UseSerilog();

// Add services to the container.
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();
builder.Services.AddSingleton<IDownloadService, DownloadService>();

// Configure CORS for Electron
builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
    {
        policy.AllowAnyOrigin()
              .AllowAnyMethod()
              .AllowAnyHeader();
    });
});

var app = builder.Build();

// Configure the HTTP request pipeline.
if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseCors();

// API Endpoints
app.MapGet("/info", async (string url, IDownloadService downloadService) =>
{
    try
    {
        Log.Information("Fetching info for URL: {Url}", url);
        var info = await downloadService.GetVideoInfoAsync(url);
        return Results.Ok(info);
    }
    catch (Exception ex)
    {
        Log.Error(ex, "Error fetching video info");
        return Results.Problem(ex.Message);
    }
});

app.MapPost("/download", async ([FromBody] DownloadRequest request, IDownloadService downloadService) =>
{
    try
    {
        Log.Information("Starting download for URL: {Url} with tag {Tag}", request.Url, request.QualityTag);
        await downloadService.StartDownloadAsync(request);
        return Results.Accepted();
    }
    catch (Exception ex)
    {
        Log.Error(ex, "Error starting download");
        return Results.Problem(ex.Message);
    }
});

// Enable HEAD support for health checks (used by wait-on)
app.MapMethods("/downloads", new[] { "GET", "HEAD" }, (IDownloadService downloadService) =>
{
    return Results.Ok(downloadService.GetActiveDownloads());
});

app.MapPost("/cancel/{id}", (string id, IDownloadService downloadService) =>
{
    downloadService.CancelDownload(id);
    return Results.Ok();
});

app.MapPost("/remove/{id}", (string id, [FromQuery] bool deleteFile, IDownloadService downloadService) =>
{
    downloadService.RemoveDownload(id, deleteFile);
    return Results.Ok();
});

app.MapGet("/speed-limit", (IDownloadService downloadService) =>
{
    return Results.Ok(new { Limit = downloadService.GetSpeedLimit() });
});

app.MapPost("/speed-limit", ([FromBody] SpeedLimitRequest request, IDownloadService downloadService) =>
{
    downloadService.SetSpeedLimit(request.Limit);
    return Results.Ok();
});

Log.Information("Starting Gravity Media Downloader Backend...");
try {
    app.Run();
} catch (Exception ex) {
    Log.Fatal(ex, "Backend failed to start");
} finally {
    Log.CloseAndFlush();
}
