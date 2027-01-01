import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "./server.mjs";
import { accountClient } from "./account.mjs";
const authUrl = "https://example.invalid";
const config = {
  version: 1,
  models: [{ id: "model" }],
  publishableKey: "sb_publishable_test",
  authUrl,
};
function mock() {
  let saved,
    log = [];
  const client = accountClient({
    vault: {
      read: async () => saved,
      write: async (v) => (saved = v),
      clear: async () => {
        saved = null;
      },
    },
    request: async (url, init) => {
      log.push({ url, ...init });
      assert.equal(init.redirect, "error");
      const body = JSON.parse(init.body || "{}");
      if (!init.body) return Response.json(config);
      if (url.endsWith("/verify") && body.token !== "123456")
        return Response.json({}, { status: 400 });
      if (url.endsWith("/verify") || url.endsWith("refresh_token"))
        return Response.json({
          access_token: "private-access",
          refresh_token: "private-refresh",
          user: { email: "user@example.invalid" },
        });
      if (body.action === "quote")
        return Response.json({ quote: { total: { amount_cents: 15 } } });
      return Response.json({});
    },
  });
  return { client, log, read: () => saved };
}
test("Restrict the loopback window, file list, request type and origin", async (t) => {
  const server = createServer({
    token: "window-only",
    account: mock().client,
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const home = "http://127.0.0.1:" + server.address().port;
  const headers = { "x-studio-session": "window-only" };
  assert.equal((await fetch(home)).status, 403);
  assert.equal(
    (
      await fetch(home, {
        headers: { ...headers, origin: "https://example.com" },
      })
    ).status,
    403,
  );
  for (const path of [
    "/",
    "/style.css",
    "/app.js",
    "/timeline.js",
    "/icons.svg",
    "/scene3.webp",
  ]) {
    const res = await fetch(home + path, { headers });
    assert.equal(res.status, 200);
    assert.match(
      res.headers.get("content-security-policy"),
      /frame-ancestors 'none'/,
    );
  }
  assert.equal((await fetch(home + "/account.mjs", { headers })).status, 404);
  assert.equal(
    (await fetch(home + "/api/desktop", { method: "POST", headers })).status,
    403,
  );
  const init = await fetch(home + "/api/desktop", {
    method: "POST",
    headers: {
      ...headers,
      "x-open-studio": "1",
      "content-type": "application/json",
    },
    body: '{"action":"init"}',
  });
  assert.deepEqual(await init.json(), {
    models: config.models,
    email: "",
    remembered: false,
    canSave: true,
  });
});
test("No job submission without a verified session", async () => {
  const { client, log } = mock();
  await assert.rejects(client({ action: "start" }), { status: 401 });
  await assert.rejects(client({ action: "verify", code: "123456" }));
  await client({ action: "send", email: "user@example.invalid" });
  await assert.rejects(client({ action: "verify", code: "000000" }));
  await assert.rejects(client({ action: "quote" }), { status: 401 });
  assert.ok(!log.find((r) => r.headers.Authorization));
});
test("Session stays in the main process, persists by choice and is cleared on logout", async () => {
  const { client, log, read } = mock();
  await client({ action: "send", email: "user@example.invalid" });
  const session = await client({
    action: "verify",
    code: "123456",
    remember: true,
  });
  assert.deepEqual(session, {
    email: "user@example.invalid",
    remembered: true,
    canSave: true,
  });
  assert.equal(read(), "private-refresh");
  const start = {
    action: "start",
    key: "one-approval",
    model: "test",
    job: { max_spend_cents: 15, quote_id: "quote" },
  };
  await client(start);
  await client(start);
  assert.equal(log.at(-1).headers.Authorization, "Bearer private-access");
  assert.equal(log.at(-1).body, log.at(-2).body);
  assert.deepEqual(JSON.parse(log.at(-1).body), start);
  await client({ action: "logout" });
  assert.equal(read(), null);
  assert.match(log.at(-1).url, /scope=local$/);
  await assert.rejects(client({ action: "overview" }), { status: 401 });
});
test("Offline smoke tests never contact production", async () => {
  let calls = 0;
  const client = accountClient({ request: () => calls++, offline: true });
  await assert.rejects(client({ action: "init" }), { status: 503 });
  assert.equal(calls, 0);
});

const uuid = "1c266011-31ea-49c0-af09-7cb9e5324392";
const uid = "051b8d9a-3776-4f1a-af36-0870217c54c1";
const jpeg = Buffer.from([255, 216, 255, 224, 255, 217]);
async function frameClient(failSign = false) {
  const log = [],
    submitted = [];
  const client = accountClient({
    request: async (url, init) => {
      log.push({ url, ...init });
      if (url.includes("/storage/")) {
        assert.equal(init.headers.Authorization, "Bearer desktop-only");
        if (url.includes("/sign/")) {
          assert.deepEqual(JSON.parse(init.body), { expiresIn: 3600 });
          return Response.json(
            { signedURL: url.slice(url.indexOf("/object/")) + "?token=test" },
            { status: failSign ? 400 : 200 },
          );
        }
        return Response.json({});
      }
      if (!init.body) return Response.json(config);
      if (url.endsWith("/verify"))
        return Response.json({
          user: { email: "test@example.invalid", id: uid },
          access_token: "desktop-only",
          refresh_token: "refresh",
        });
      const d = JSON.parse(init.body);
      if (d.action === "start") {
        submitted.push(d);
        if (submitted.length === 1) return Response.json({}, { status: 502 });
        return Response.json({ job: { id: "j", status: "queued" } });
      }
      if (d.action === "poll")
        return Response.json({ job: { id: "j", status: "succeeded" } });
      return Response.json({});
    },
  });
  await client({ action: "send", email: "test@example.invalid" });
  await client({ action: "verify", code: "123456" });
  return { client, log, submitted };
}
const localJob = {
  action: "start",
  key: uuid,
  localFrame: true,
  model: "kling-4.0",
  job: { prompt: "Pan", quote_id: "q", max_spend_cents: 30 },
};
test("private JPEG stays outside the job, retry reuses its exact URL and key, terminal job deletes it", async () => {
  const { client, log, submitted } = await frameClient();
  await assert.rejects(client(localJob), /unavailable/);
  assert.equal(submitted.length, 0);
  assert.deepEqual(await client({ action: "frame", key: uuid, jpeg }), {
    ready: true,
  });
  const uploads = log.filter((l) => l.headers["Content-Type"] === "image/jpeg");
  assert.equal(uploads.length, 1);
  assert.ok(
    uploads[0].url.startsWith(
      config.authUrl + "/storage/v1/object/assets/" + uid + "/api-ref/",
    ),
  );
  assert.deepEqual(uploads[0].body, jpeg);
  await assert.rejects(client(localJob), { status: 502 });
  await client(localJob);
  assert.deepEqual(submitted[0], submitted[1]);
  assert.equal(submitted[0].key, uuid);
  assert.equal(submitted[0].localFrame, undefined);
  assert.equal(
    submitted[0].job.image_url,
    uploads[0].url.replace("/object/", "/object/sign/") + "?token=test",
  );
  assert.equal(submitted[0].job.max_spend_cents, 30);
  assert.equal(log.filter((l) => l.method === "DELETE").length, 0);
  await client({ action: "poll", id: "j" });
  assert.equal(log.filter((l) => l.method === "DELETE").length, 1);
  await assert.rejects(client(localJob), /unavailable/);
});
test("invalid JPEG or failed signing cannot submit a text job", async () => {
  const { client, log, submitted } = await frameClient(true);
  await assert.rejects(
    client({ action: "frame", key: uuid, jpeg: Buffer.from("bad") }),
    /Invalid/,
  );
  await assert.rejects(
    client({ action: "frame", key: uuid, jpeg }),
    /upload failed/,
  );
  assert.equal(log.at(-1).method, "DELETE");
  await assert.rejects(client(localJob), /unavailable/);
  assert.equal(submitted.length, 0);
});
