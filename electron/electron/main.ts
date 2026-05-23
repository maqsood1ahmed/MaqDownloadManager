import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import * as path from 'path';
import { spawn, ChildProcess } from 'child_process';
import { isDev } from './utils';
import * as fs from 'fs';

let mainWindow: BrowserWindow | null = null;
let backendProcess: ChildProcess | null = null;

function startBackend() {
  if (isDev) return;

  // On macOS, the executable is inside the Resources folder
  const backendPath = path.join(
    process.resourcesPath, 
    'backend', 
    'Gravity.Api'
  );

  console.log('Attempting to start backend at:', backendPath);

  if (!fs.existsSync(backendPath)) {
    console.error('Backend executable not found at:', backendPath);
    return;
  }

  // Ensure the file is executable
  try {
    fs.chmodSync(backendPath, '755');
  } catch (err) {
    console.error('Failed to set permissions on backend:', err);
  }

  backendProcess = spawn(backendPath, [], {
    stdio: 'pipe', // Change to pipe so we can see logs if needed
    windowsHide: true,
    env: {
      ...process.env,
      ASPNETCORE_URLS: 'http://localhost:7287'
    }
  });

  backendProcess.stdout?.on('data', (data) => console.log(`Backend: ${data}`));
  backendProcess.stderr?.on('data', (data) => console.error(`Backend Error: ${data}`));

  backendProcess.on('error', (err) => {
    console.error('Critical failure starting backend:', err);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#0f172a',
    icon: path.join(__dirname, '../build/icon.png')
  });

  const startUrl = process.env.VITE_DEV_SERVER_URL 
    ? process.env.VITE_DEV_SERVER_URL 
    : `file://${path.join(__dirname, '../dist/index.html')}`;

  mainWindow.loadURL(startUrl);

  if (isDev) {
    mainWindow.webContents.openDevTools();
  }
}

app.whenReady().then(() => {
  startBackend();
  createWindow();
});

app.on('window-all-closed', () => {
  if (backendProcess) {
    backendProcess.kill();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('quit', () => {
  if (backendProcess) {
    backendProcess.kill();
  }
});

ipcMain.handle('select-folder', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory']
  });
  if (result.canceled) return null;
  return result.filePaths[0];
});

ipcMain.handle('open-folder', async (_, folderPath: string) => {
  if (!folderPath) {
    const defaultPath = path.join(app.getPath('downloads'), 'GravityDownloads');
    shell.openPath(defaultPath);
  } else {
    shell.openPath(folderPath);
  }
});

ipcMain.handle('open-file', async (_, filePath: string) => {
  if (filePath) {
    shell.openPath(filePath);
  }
});
