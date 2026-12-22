const { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, shell } = require("electron");
const { randomBytes } = require("node:crypto");
const { readFile, writeFile, rm } = require("node:fs/promises");
const path = require("node:path");
const { once } = require("node:events");

const smoke = process.argv.includes("--studio-smoke-test");
let win, server;
if (smoke) app.disableHardwareAcceleration();
if (process.platform === "win32") app.setAppUserModelId("dev.polireum.openstudio");

function setupStorage(contents, home) {
  const file = path.join(app.getPath("userData"), "connection.enc");
  const on = (name, fn) => ipcMain.handle("device:" + name, async (event, ...args) => {
    if (smoke) return "";
    if (event.sender !== contents || event.senderFrame !== contents.mainFrame ||
        event.senderFrame.url !== home || !["darwin", "win32"].includes(process.platform)) return null;
    try { return await fn(...args); } catch { return null; }
  });
  on("restore", async () => {
    let buffer;
    try { buffer = await readFile(file); } catch (e) {
      if (e.code === "ENOENT") return "";
      throw e;
    }
    return (await safeStorage.decryptStringAsync(buffer)).result;
  });
  on("save", async key => {
    if (typeof key !== "string" || !/^[\x21-\x7e]{8,200}$/.test(key)) return false;
    const encrypted = await safeStorage.encryptStringAsync(key);
    await writeFile(file, encrypted, { mode: 0o600 });
    return true;
  });
  on("forget", async () => { await rm(file, { force: true }); return true; });
}

async function start() {
  const { createServer } = await import("./server.mjs");
  // A private random port lets the CLI and desktop run at the same time.
  const token = randomBytes(32).toString("hex");
  server = createServer({ port: 0, token, ...(smoke ? { api: "http://127.0.0.1:1/v1" } : {}) });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const home = "http://127.0.0.1:" + server.address().port + "/";
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === "darwin" ? [{ role: "appMenu" }] : []),
    { role: "editMenu" },
    { label: "View", submenu: [{ role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { role: "togglefullscreen" }] },
    { role: "windowMenu" },
  ]));
  win = new BrowserWindow({
    width: 1150, height: 820, minWidth: 680, minHeight: 560, show: false,
    backgroundColor: "#0c0d0f", autoHideMenuBar: true,
    webPreferences: {
      partition: "studio-" + randomBytes(12).toString("hex"),
      devTools: false, sandbox: true, contextIsolation: true, nodeIntegration: false,
      preload: path.join(__dirname, "preload.cjs"), spellcheck: false,
    },
  });
  const wc = win.webContents;
  setupStorage(wc, home);
  wc.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  wc.session.setPermissionCheckHandler(() => false);
  wc.session.webRequest.onBeforeSendHeaders((details, done) => {
    const headers = details.requestHeaders;
    if (details.url.startsWith(home)) headers["x-studio-session"] = token;
    else {
      for (const key of Object.keys(headers)) {
        if (/^(x-studio-session|x-polireum-key|authorization)$/i.test(key)) delete headers[key];
      }
    }
    done({ requestHeaders: headers });
  });
  wc.on("will-navigate", e => e.preventDefault());
  wc.on("will-redirect", e => e.preventDefault());
  wc.on("will-attach-webview", e => e.preventDefault());
  wc.setWindowOpenHandler(({ url }) => {
    let dest;
    try { dest = new URL(url); } catch { return { action: "deny" }; }
    if (wc.getURL() === home && dest.protocol === "https:" && !dest.username && !dest.password && !dest.port) {
      void shell.openExternal(dest.href).catch(() => dialog.showErrorBox("Could not open your browser", "Check your default browser and try again."));
    }
    return { action: "deny" };
  });
  wc.on("context-menu", (_event, params) => {
    if (params.isEditable) Menu.buildFromTemplate([{ role:"paste" }, { role:"selectAll" }]).popup({ window: win });
  });
  await win.loadURL(home);
  if (smoke) {
    const ok = await wc.executeJavaScript(`!!(window.studioDevice && document.querySelector('#approve:disabled')
      && document.querySelector('#key') && document.querySelectorAll('[data-kind]').length === 3
      && document.querySelector("#approve").hidden)`);
    app.exit(ok ? 0 : 1);
  } else win.show();
}

if (!smoke && !app.requestSingleInstanceLock()) app.exit(smoke ? 1 : 0);
else {
  app.on("second-instance", () => {
    if (win?.isMinimized()) win.restore();
    if (win && !win.isDestroyed()) win.focus();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => server?.close());
  app.whenReady().then(start).catch(error => {
    if (smoke) console.error(error.message);
    else dialog.showErrorBox("Studio couldn't start", "Quit and reopen Studio. If this continues, try https://polireum.dev/studio in your browser.");
    app.exit(1);
  });
}
