const test = require("node:test"),
  assert = require("node:assert/strict"),
  { EventEmitter, once } = require("node:events");
const { createUpdates, selectRelease, validInfo } = require("./updates.cjs");
const v = "1.3.0-beta.1",
  binary = "Polireum-Open-Studio-Windows.exe";
function release(version, options = {}) {
  return {
    tag_name: "v" + version,
    prerelease: version.includes("beta"),
    assets: [
      binary,
      "latest.yml",
      "latest-mac.yml",
      "beta.yml",
      "beta-mac.yml",
      "Polireum-Open-Studio-Mac.zip",
      "Polireum-Open-Studio-Mac.dmg",
    ].map((name) => ({ name, state: "uploaded" })),
    ...options,
  };
}
const next = release("1.3.0-beta.2");
test("Only newer releases in the correct channel from the fixed repository", () => {
  const list = [
    next,
    release("1.2.0"),
    release("1.4.0", { draft: true }),
    release("2.0.0-rc.1"),
    release("1.3.0-beta.11"),
  ];
  assert.equal(selectRelease(list, v, "win32").version, "1.3.0-beta.11");
  assert.equal(selectRelease(list, "1.2.0", "darwin"), undefined);
  assert.equal(selectRelease([next], v, "darwin").channel, "beta");
  assert.equal(selectRelease([release("1.3.0")], v, "win32").channel, "latest");
  assert.equal(selectRelease([release("1.3.0/other")], v, "win32"), undefined);
});
function mock(options = {}) {
  const api = new EventEmitter();
  let n = 0,
    d = 0,
    installed = 0,
    verified = 0;
  const info = {
    version: "1.3.0-beta.2",
    files: [
      { url: binary, size: 456, sha512: Buffer.alloc(64).toString("base64") },
    ],
  };
  api.setFeedURL = (x) =>
    assert.equal(
      x.url,
      "https://github.com/Polireumlabs/polireum-open-studio/releases/download/v1.3.0-beta.2/",
    );
  api.checkForUpdates = async () => ({
    isUpdateAvailable: true,
    updateInfo: info,
  });
  api.downloadUpdate = async () => {
    d++;
    return ["C:/test.exe"];
  };
  api.quitAndInstall = () => {
    installed++;
  };
  const service = createUpdates({
    enabled: true,
    version: v,
    platform: "win32",
    engine: () => api,
    request: async (url) => {
      assert.ok(
        url.startsWith(
          "https://api.github.com/repos/Polireumlabs/polireum-open-studio/releases?",
        ),
      );
      n++;
      return Response.json([next]);
    },
    verify: async () => verified++,
    ...options,
  });
  return { service, info, api, count: () => [n, d, verified, installed] };
}
test("Coalesce checks, defer installation, verify again before approved restart", async () => {
  const { service: s, api, count } = mock();
  assert.equal(await s.install(() => true), false);
  await Promise.all([s.check(), s.check()]);
  assert.equal(s.status().phase, "ready");
  assert.equal(api.autoInstallOnAppQuit, false);
  assert.equal(api.autoDownload, false);
  assert.equal(await s.install(() => false), false);
  assert.deepEqual(count(), [1, 1, 2, 0]);
  assert.equal(await s.install(() => true), true);
  assert.deepEqual(count(), [1, 1, 3, 1]);
  assert.equal(await s.install(() => true), false);
});
test("No installer runs on untrusted input or failed verification", async () => {
  for (const params of [
    {
      verify: async () => {
        throw Error();
      },
    },
    { request: async () => new Response("", { status: 403 }) },
  ]) {
    const { service: s, count } = mock(params);
    assert.equal((await s.check()).phase, "error");
    assert.equal(await s.install(() => true), false);
    assert.equal(count()[3], 0);
  }
  const { service: s, info, count } = mock();
  info.files[0].url = "https://example.org/other.exe";
  assert.equal((await s.check()).phase, "error");
  assert.equal(count()[1], 0);
  assert.equal(validInfo({ ...info, files: [] }, {}), false);
});
test("Ad hoc Macs and releases lacking manifests show download links only", async () => {
  for (const options of [
    { platform: "darwin", macEligible: async () => false },
    {
      request: async () =>
        Response.json([
          release("1.3.0", { assets: [{ name: binary, state: "uploaded" }] }),
        ]),
    },
  ]) {
    const { service: s, count } = mock(options);
    assert.equal((await s.check()).phase, "manual");
    assert.equal(count()[1], 0);
  }
});
test("Mac with trusted baseline can stage a universal ZIP", async () => {
  const {
    service: s,
    info,
    api,
  } = mock({ platform: "darwin", macEligible: async () => true });
  info.files[0].url = "Polireum-Open-Studio-Mac.zip";
  api.downloadUpdate = async () => [];
  assert.equal((await s.check()).phase, "ready");
  assert.equal(await s.install(() => true), true);
});
test("Local recovery uses window isolation, keeps three snapshots and rejects interrupted writes", async (t) => {
  const { recoveryStore } = await import("./recovery.mjs"),
    { createServer } = await import("./server.mjs");
  const fs = require("node:fs/promises"),
    os = require("node:os"),
    path = require("node:path");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "studio-qa-"));
  const recovery = recoveryStore(dir),
    s = createServer({ recovery, token: "test" }).listen(0, "127.0.0.1");
  await once(s, "listening");
  t.after(async () => {
    s.close();
    s.closeAllConnections();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const url = "http://127.0.0.1:" + s.address().port + "/api/recovery";
  const headers = {
    "x-studio-session": "test",
    "x-open-studio": "1",
    "content-type": "application/json",
  };
  assert.equal((await fetch(url)).status, 403);
  assert.equal(
    (
      await fetch(url, {
        headers: { ...headers, origin: "https://example.com" },
      })
    ).status,
    403,
  );
  for (let i = 0; i < 4; i++)
    assert.equal(
      (
        await fetch(url, {
          method: "POST",
          headers,
          body: JSON.stringify({ i }),
        })
      ).status,
      204,
    );
  await assert.rejects(
    recovery(
      {
        url: "/api/recovery",
        method: "POST",
        headers: { "content-type": "application/json", "content-length": "10" },
        async *[Symbol.asyncIterator]() {
          yield Buffer.from("123");
        },
      },
      {},
    ),
  );
  const list = await (await fetch(url, { headers })).json();
  assert.equal(list.length, 3);
  assert.deepEqual(
    await (await fetch(url + "/" + list[0].time, { headers })).json(),
    { i: 3 },
  );
  assert.equal((await fs.readdir(dir)).length, 3);
});
