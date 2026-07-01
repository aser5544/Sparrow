const { app, BrowserWindow, ipcMain, Menu, shell } = require("electron");
const path = require("path");
const { spawn, execSync } = require("child_process");

try { execSync("chcp 65001 > NUL", { stdio: "ignore" }); } catch (e) {}

let mainWindow;
let backendProcess;
let backendPort = null;
let backendRestartTimer = null;
let appQuitting = false;
let logBuffer = [];
let windowReady = false;
const MAX_RESTART_DELAY = 30000;

function sendLog(level, text) {
  const msg = { type: "log", level, text, time: Date.now() };
  if (windowReady && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("backend-log", msg);
  } else {
    if (logBuffer.length > 500) logBuffer.shift();
    logBuffer.push(msg);
  }
}

function flushLogBuffer() {
  if (!windowReady || !mainWindow || mainWindow.isDestroyed()) return;
  while (logBuffer.length) {
    mainWindow.webContents.send("backend-log", logBuffer.shift());
  }
}

function startBackend() {
  return new Promise((resolve, reject) => {
    const isPackaged = app.isPackaged;
    const projectRoot = isPackaged
      ? path.join(process.resourcesPath, "..")
      : path.join(__dirname, "..");
    const backendDir = isPackaged
      ? path.join(process.resourcesPath, "backend")
      : path.join(__dirname, "..", "backend");
    const pythonCmd = isPackaged
      ? path.join(process.resourcesPath, "python", "python.exe")
      : "python";

    backendProcess = spawn(pythonCmd, ["-m", "backend.main"], {
      cwd: projectRoot,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONIOENCODING: "utf-8",
        PYTHONUTF8: "1",
        PYTHONPATH: isPackaged ? backendDir : undefined,
      },
    });

    let buffer = "";
    let resolved = false;

    backendProcess.stdout.on("data", (data) => {
      const text = data.toString();
      buffer += text;
      console.log(`[backend] ${text.trim().split("\n").pop()}`);

      const lines = buffer.split("\n");
      for (let i = 0; i < lines.length - 1; i++) {
        const line = lines[i].trim();
        sendLog("stdout", line);
        if (line.startsWith("{")) {
          try {
            const msg = JSON.parse(line);
            if (msg.type === "ready" && !resolved) {
              resolved = true;
              backendPort = msg.port;
              resolve(backendPort);
            }
          } catch (e) {
            console.error("Failed to parse backend message:", e);
          }
        }
      }
      buffer = lines[lines.length - 1];
    });

    backendProcess.stderr.on("data", (data) => {
      const text = data.toString();
      process.stderr.write(`[backend] ${text}`);
      text.split("\n").filter(Boolean).forEach((l) => sendLog("stderr", l.trim()));
    });

    backendProcess.on("close", (code) => {
      console.log(`Backend exited with code ${code}`);
      if (!resolved) {
        reject(new Error(`Backend exited early (code ${code})`));
      } else {
        scheduleRestart();
      }
    });

    backendProcess.on("error", (err) => {
      if (!resolved) reject(err);
    });

    setTimeout(() => {
      if (!resolved) {
        backendProcess.kill();
        reject(new Error("Backend startup timeout (30s)"));
      }
    }, 30000);
  });
}

let restartAttempts = 0;

function scheduleRestart() {
  if (backendRestartTimer) return;
  if (appQuitting) return;
  restartAttempts++;
  const delay = Math.min(1000 * restartAttempts, MAX_RESTART_DELAY);
  console.log(`Scheduling backend restart in ${delay}ms (attempt ${restartAttempts})`);
  backendRestartTimer = setTimeout(async () => {
    backendRestartTimer = null;
    try {
      await startBackend();
      restartAttempts = 0;
      console.log(`Backend restarted on port ${backendPort}`);
      if (mainWindow) mainWindow.webContents.reload();
    } catch (err) {
      console.error("Backend restart failed:", err.message);
      scheduleRestart();
    }
  }, delay);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
    show: false,
    autoHideMenuBar: true,
  });

  Menu.setApplicationMenu(null);

  mainWindow.loadFile(path.join(__dirname, "src", "index.html"));

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    windowReady = true;
    flushLogBuffer();
  });

  if (process.argv.includes("--dev")) {
    mainWindow.webContents.openDevTools();
  }
}

app.whenReady().then(async () => {
  try {
    const port = await startBackend();
    console.log(`Backend ready on port ${port}`);
    createWindow();
  } catch (err) {
    console.error("Failed to start backend:", err.message);
    createWindow();
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  appQuitting = true;
  if (backendRestartTimer) clearTimeout(backendRestartTimer);
  if (backendProcess) backendProcess.kill();
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  appQuitting = true;
  if (backendRestartTimer) {
    clearTimeout(backendRestartTimer);
    backendRestartTimer = null;
  }
  if (backendProcess) {
    backendProcess.kill();
    backendProcess = null;
  }
});

ipcMain.handle("get-backend-url", () => {
  return `http://127.0.0.1:${backendPort || 8000}/api`;
});

ipcMain.handle("open-folder", async (event, folderPath) => {
  const err = await shell.openPath(folderPath);
  if (err) console.error("openPath error:", err);
});

ipcMain.handle("open-external", async (event, url) => {
  shell.openExternal(url);
});
