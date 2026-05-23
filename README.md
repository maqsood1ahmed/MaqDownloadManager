# 🌌 Gravity Media Downloader

Gravity is a high-performance, premium desktop media downloader built with **Electron**, **React**, and **.NET 8**. It provides a seamless experience for downloading videos, shorts, and playlists with a modern glassmorphism UI.

## ✨ Features

- 💎 **Premium Glassmorphism UI**: A stunning, modern design with smooth animations.
- 🚀 **High Performance**: Powered by .NET 8 Minimal API and `YoutubeExplode`.
- 📊 **Real-time Tracking**: Monitor download progress, speed, and ETA.
- 🎥 **Multi-Format Support**: Download videos in various qualities or audio-only.
- 📂 **Auto-Organization**: Downloads are saved to your local `Downloads/GravityDownloads` folder.
- 🌓 **Dark Mode**: Built-in dark theme for a comfortable experience.

## 🏗️ Architecture

- **Frontend**: React + Vite + TypeScript + Framer Motion.
- **Backend**: .NET 8 Minimal API (C#).
- **Desktop Wrapper**: Electron with secure IPC bridge.
- **Communication**: Frontend communicates with the local .NET backend via Fetch API.

## 🚀 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v18 or higher)
- [.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0)
- [FFmpeg](https://ffmpeg.org/) (Optional, for advanced conversions)

### Installation

1. **Clone the repository**:
   ```bash
   git clone <repository-url>
   cd GravityMediaDownloader
   ```

2. **Setup Frontend**:
   ```bash
   cd electron
   npm install
   ```

3. **Setup Backend**:
   ```bash
   cd ../backend/Gravity.Api
   dotnet restore
   ```

### Development

To run the application in development mode:

1. **Start the Backend**:
   ```bash
   cd backend/Gravity.Api
   dotnet run
   ```

2. **Start the Frontend**:
   ```bash
   cd electron
   npm run dev:electron
   ```

*Tip: You can also use `npm run dev` from the `electron` directory to start both (requires `concurrently`).*

### Packaging

To build the production-ready application:

```bash
cd electron
npm run build
```

The output will be in the `electron/release` folder for Windows, macOS, and Linux.

## 🛠️ Project Structure

```text
/backend          # .NET 8 Minimal API
/electron         # React Frontend + Electron Main Process
/shared           # Shared models (Optional)
/scripts          # Build and helper scripts
/docs             # Documentation and assets
```

## 🛡️ Security

- **Safe IPC**: Uses `contextBridge` and `preload.js` to expose only necessary APIs to the renderer.
- **Validation**: Server-side URL and filename sanitization.
- **No Node Integration**: Renderer process has no direct access to Node.js APIs.

## 📄 License

This project is licensed under the MIT License.
# MaqDownloadManager
