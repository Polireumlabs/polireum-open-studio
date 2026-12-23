const {
  app,
  BrowserWindow,
  dialog,
  Menu,
  safeStorage,
  shell,
} = require("electron");
const { randomBytes } = require("node:crypto");
const { readFile, writeFile, rm } = require("node:fs/promises");
const path = require("node:path");
const { once } = require("node:events");

const smoke = process.argv.includes("--studio-smoke-test");
let win, server;
if (smoke) app.disableHardwareAcceleration();
if (process.platform === "win32")
  app.setAppUserModelId("dev.polireum.openstudio");

function sessionVault() {
  if (smoke || !["win32", "darwin"].includes(process.platform)) return;
  const file = path.join(app.getPath("userData"), "studio-session.enc");
  return {
    async read() {
      return (await safeStorage.decryptStringAsync(await readFile(file)))
        .result;
    },
    async write(value) {
      await writeFile(file, await safeStorage.encryptStringAsync(value), {
        mode: 0o600,
      });
    },
    async clear() {
      await rm(file, { force: true });
    },
  };
}

async function start() {
  const { createServer } = await import("./server.mjs");
  // A private random port lets the CLI and desktop run at the same time.
  const token = randomBytes(32).toString("hex");
  const { accountClient } = await import("./account.mjs");
  server = createServer({
    token,
    account: accountClient({ vault: sessionVault(), offline: smoke }),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const home = "http://127.0.0.1:" + server.address().port + "/";
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === "darwin" ? [{ role: "appMenu" }] : []),
      { role: "editMenu" },
      {
        label: "View",
        submenu: [
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { role: "togglefullscreen" },
        ],
      },
      { role: "windowMenu" },
    ]),
  );
  win = new BrowserWindow({
    width: 1586,
    height: 992,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: "#0c0d0f",
    autoHideMenuBar: true,
    webPreferences: {
      partition: "studio-" + randomBytes(12).toString("hex"),
      devTools: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  const wc = win.webContents;

  wc.session.setPermissionRequestHandler((_wc, _permission, callback) =>
    callback(false),
  );
  wc.session.setPermissionCheckHandler(() => false);
  wc.session.webRequest.onBeforeSendHeaders((details, done) => {
    const headers = details.requestHeaders;
    if (details.url.startsWith(home)) headers["x-studio-session"] = token;
    else {
      for (const key of Object.keys(headers)) {
        if (/^(x-studio-session|x-polireum-key|authorization)$/i.test(key))
          delete headers[key];
      }
    }
    done({ requestHeaders: headers });
  });
  wc.session.on("will-download", (event, item, from) => {
    if (from !== wc || !item.getURL().startsWith("blob:" + home))
      event.preventDefault();
  });
  wc.on("will-navigate", (e) => e.preventDefault());
  wc.on("will-redirect", (e) => e.preventDefault());
  wc.on("will-attach-webview", (e) => e.preventDefault());
  wc.setWindowOpenHandler(({ url }) => {
    let dest;
    try {
      dest = new URL(url);
    } catch {
      return { action: "deny" };
    }
    if (
      wc.getURL() === home &&
      dest.protocol === "https:" &&
      !dest.username &&
      !dest.password &&
      !dest.port
    ) {
      void shell
        .openExternal(dest.href)
        .catch(() =>
          dialog.showErrorBox(
            "Could not open your browser",
            "Check your default browser and try again.",
          ),
        );
    }
    return { action: "deny" };
  });
  wc.on("context-menu", (_event, params) => {
    if (params.isEditable)
      Menu.buildFromTemplate([{ role: "paste" }, { role: "selectAll" }]).popup({
        window: win,
      });
  });
  await win.loadURL(home);
  if (smoke) {
    const ok = await wc.executeJavaScript(
      `!!(document.querySelector('#account') && document.querySelectorAll('.shot').length===5 && document.querySelectorAll('[data-kind]').length===3 && !document.querySelector('#key') && document.querySelector('#preview img')?.naturalWidth)`,
    );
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
  app
    .whenReady()
    .then(start)
    .catch((error) => {
      if (smoke) console.error(error.message);
      else
        dialog.showErrorBox(
          "Studio couldn't start",
          "Quit and reopen Studio. If this continues, try https://polireum.dev/studio in your browser.",
        );
      app.exit(1);
    });
}
