// Main process only. The renderer never supplies a release URL, path, or version.
const semver = require("semver");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);
const path = require("node:path");
const repo = "Polireumlabs/polireum-open-studio";
const origin = "https://github.com/" + repo + "/releases";
const publisher = "SignPath Foundation";
function selectRelease(releases, current, platform) {
  const beta = !!semver.prerelease(current);
  const mac = platform === "darwin";
  const installer = "Polireum-Open-Studio-" + (mac ? "Mac.dmg" : "Windows.exe");
  const binary = mac ? "Polireum-Open-Studio-Mac.zip" : installer;
  return releases
    .flatMap((r) => {
      if (
        !r ||
        r.draft ||
        typeof r.tag_name !== "string" ||
        !/^v\d+\.\d+\.\d+(-beta\.\d+)?$/.test(r.tag_name)
      )
        return [];
      const version = r.tag_name.slice(1);
      if (
        !semver.valid(version) ||
        !semver.gt(version, current) ||
        (!beta && (r.prerelease || semver.prerelease(version)))
      )
        return [];
      const assets = new Set(
        (r.assets || [])
          .filter((a) => a.state === "uploaded")
          .map((a) => a.name),
      );
      if (!assets.has(installer)) return [];
      const channel = semver.prerelease(version) ? "beta" : "latest";
      const manifest = channel + (mac ? "-mac" : "") + ".yml";
      return [
        {
          version,
          binary,
          channel,
          available: assets.has(binary) && assets.has(manifest),
          url: origin + "/download/v" + version + "/",
          page: origin + "/tag/v" + version,
        },
      ];
    })
    .sort((a, b) => semver.rcompare(a.version, b.version))[0];
}
function validInfo(info, release) {
  if (
    !info ||
    info.version !== release.version ||
    info.packages ||
    !Array.isArray(info.files) ||
    info.files.length !== 1
  )
    return false;
  const file = info.files[0];
  return (
    file?.url === release.binary &&
    (!info.path || info.path === release.binary) &&
    /^[a-zA-Z0-9+/]{86}==$/.test(file.sha512) &&
    Number.isSafeInteger(file.size) &&
    file.size > 0 &&
    file.size < 1024 ** 3
  );
}
async function macReady() {
  if (process.platform !== "darwin") return false;
  try {
    const bundle = path.resolve(process.execPath, "../../..");
    await run(
      "/usr/bin/codesign",
      [
        "--verify",
        "--strict",
        "-R=anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists",
        bundle,
      ],
      { timeout: 20000 },
    );
    await run("/usr/sbin/spctl", ["--assess", "--type", "execute", bundle], {
      timeout: 30000,
    });
    return true;
  } catch {
    return false;
  }
}
async function verifyWindows(file, version) {
  if (process.platform !== "win32" || !file || !path.isAbsolute(file))
    throw Error("Invalid update path");
  // A fixed command and an environment value keep paths out of the script.
  const exe = path.join(
    process.env.SystemRoot,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  const { stdout } = await run(
    exe,
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "$ErrorActionPreference='Stop'; $s=Get-AuthenticodeSignature -LiteralPath $env:STUDIO_INSTALLER; $info=(Get-Item -LiteralPath $env:STUDIO_INSTALLER).VersionInfo; if ($info.ProductName -cne 'Polireum Open Studio' -or $info.ProductVersion -cne $env:STUDIO_VERSION -or !$s.TimeStamperCertificate -or $s.Status -ne 'Valid' -or $s.SignatureType -ne 'Authenticode') {exit 1}; $s.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false)",
    ],
    {
      windowsHide: true,
      timeout: 30000,
      env: { ...process.env, STUDIO_INSTALLER: file, STUDIO_VERSION: version },
    },
  );
  if (stdout.trim() !== publisher) throw Error("Unexpected publisher");
}
function createUpdates({
  version,
  platform = process.platform,
  enabled,
  request = fetch,
  notify,
  engine = () => require("electron-updater").autoUpdater,
  verify = verifyWindows,
  macEligible = macReady,
}) {
  let state = { phase: "idle", version },
    active,
    updater,
    file,
    checking;
  const status = () => ({ ...state });
  function change(phase, extra = {}) {
    state = {
      phase,
      version,
      ...(active ? { target: active.version, page: active.page } : {}),
      ...extra,
    };
    notify?.(status());
    return status();
  }
  function fail() {
    file = null;
    return change("error");
  }
  async function check() {
    if (!enabled || !["win32", "darwin"].includes(platform))
      return change("development");
    active = null;
    change("checking");
    const r = await request(
      "https://api.github.com/repos/" + repo + "/releases?per_page=30",
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "Polireum-Open-Studio",
        },
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!r.ok) throw Error("Unavailable");
    active = selectRelease(await r.json(), version, platform);
    if (!active) return change("current");
    if (!active.available || (platform === "darwin" && !(await macEligible())))
      return change("manual");
    if (!updater) {
      updater = engine();
      updater.autoDownload = false;
      updater.autoInstallOnAppQuit = false;
      updater.disableWebInstaller = true;
      updater.disableDifferentialDownload = true;
      updater.allowDowngrade = false;
      updater.allowPrerelease = !!semver.prerelease(version);
      updater.logger = null;
      updater.on("error", fail);
      updater.on("download-progress", ({ percent }) => {
        if (state.phase === "downloading")
          change("downloading", { percent: Math.round(percent) });
      });
    }
    updater.setFeedURL({
      provider: "generic",
      url: active.url,
      channel: active.channel,
    });
    const result = await updater.checkForUpdates();
    if (!result?.isUpdateAvailable || !validInfo(result.updateInfo, active))
      throw Error("Invalid manifest");
    change("downloading", { percent: 0 });
    const paths = await updater.downloadUpdate();
    if (state.phase !== "downloading") throw Error("Download incomplete");
    if (platform === "win32") {
      file = paths[0];
      await verify(file, active.version);
    }
    return change("ready");
  }
  return {
    status,
    check() {
      if (checking) return checking;
      if (["ready", "installing"].includes(state.phase))
        return Promise.resolve(status());
      checking = check()
        .catch(fail)
        .finally(() => {
          checking = null;
        });
      return checking;
    },
    async install(prepare) {
      if (state.phase !== "ready") return false;
      change("installing");
      try {
        if (platform === "win32") await verify(file, active.version);
        if (!(await prepare())) {
          change("ready");
          return false;
        }
        if (state.phase !== "installing") return false;
        updater.quitAndInstall(false, true);
        return true;
      } catch {
        fail();
        return false;
      }
    },
  };
}
module.exports = { createUpdates, selectRelease, validInfo, verifyWindows };
