const {
  app,
  ipcMain,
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
  const { recoveryStore } = await import("./recovery.mjs");
  const root = app.getPath("userData");
  server = createServer({
    recovery: smoke ? undefined : recoveryStore(path.join(root, "Recovery")),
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
      preload: smoke ? undefined : path.join(__dirname, "preload.cjs"),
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
  let downloads = 0;
  wc.session.on("will-download", (event, item, from) => {
    if (from !== wc || !item.getURL().startsWith("blob:" + home))
      event.preventDefault();
    else {
      downloads++;
      item.once("done", () => downloads--);
    }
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
  if (!smoke) {
    const { createUpdates } = require("./updates.cjs");
    const version = app.getVersion();
    const marker = path.join(root, "last-version.txt");
    const last = await readFile(marker, "utf8").catch(() => "");
    let approved = false,
      closing = false,
      prepared;
    const allowed = (e) =>
      e.sender === wc &&
      e.senderFrame === wc.mainFrame &&
      e.senderFrame.url === home;
    function handle(name, fn) {
      ipcMain.handle("studio:" + name, (e) => {
        if (!allowed(e)) throw Error("Invalid window");
        return fn();
      });
    }
    const updates = createUpdates({
      version,
      enabled: app.isPackaged,
      notify: (state) => {
        if (state.phase === "error") {
          approved = false;
          closing = false;
        }
        if (!wc.isDestroyed()) wc.send("studio:state", state);
      },
    });
    handle("info", () => ({ ...updates.status(), changed: last !== version }));
    handle("seen", () => writeFile(marker, version, { mode: 0o600 }));
    handle("check", () => updates.check());
    ipcMain.on("studio:prepared", (e, id, result) => {
      if (allowed(e) && prepared?.id === id) prepared.resolve(result);
    });
    async function prepare(updating) {
      if (downloads || wc.isDestroyed()) return false;
      const outcome = await new Promise((resolve) => {
        const id = randomBytes(16).toString("hex");
        const timer = setTimeout(() => resolve("failed"), 60000);
        prepared = {
          id,
          resolve: (value) => {
            clearTimeout(timer);
            resolve(value);
          },
        };
        wc.send("studio:prepare", id, updating);
      });
      prepared = null;
      if (outcome === "ok" && !downloads) return true;
      if (updating) return false;
      if (outcome === "busy") return false;
      const choice = await dialog.showMessageBox(win, {
        type: "warning",
        message: "Studio could not save the latest recovery copy.",
        detail:
          "Return to the project to save it, or quit and lose any unsaved changes.",
        buttons: ["Keep editing", "Quit without saving"],
        defaultId: 0,
        cancelId: 0,
      });
      return choice.response === 1;
    }
    handle("install", async () => {
      if (closing || downloads) return false;
      closing = true;
      const ok = await updates.install(async () => {
        approved = await prepare(true);
        return approved;
      });
      if (!ok) {
        approved = false;
        closing = false;
      }
      return ok;
    });
    win.on("close", (e) => {
      if (approved || wc.isCrashed()) return;
      e.preventDefault();
      if (closing) return;
      if (downloads) {
        dialog.showMessageBox(win, {
          message: "Finish saving your file before closing Studio.",
        });
        return;
      }
      closing = true;
      prepare(false)
        .then((ok) => {
          if (ok) {
            approved = true;
            win.close();
          } else closing = false;
        })
        .catch(() => {
          closing = false;
        });
    });
    if (app.isPackaged) {
      wc.once("did-finish-load", () => {
        setTimeout(() => updates.check(), 6000).unref();
        setInterval(() => updates.check(), 6 * 60 * 60 * 1000).unref();
      });
    }
  }
  await win.loadURL(home);
  if (smoke) {
    if (app.isPackaged) {
      const config = await readFile(
        path.join(process.resourcesPath, "app-update.yml"),
        "utf8",
      );
      if (
        !config.includes("polireum-open-studio") ||
        (process.platform === "win32" &&
          !config.includes("SignPath Foundation"))
      )
        throw Error("Missing updater configuration");
      require("electron-updater");
      require("./updates.cjs");
    }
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
  app.on("will-quit", () => server?.close());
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
