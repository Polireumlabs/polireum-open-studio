import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { apiBase, createServer, matchRoute } from "./server.mjs";

async function serve(t, server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); server.closeAllConnections(); });
  return "http://127.0.0.1:" + server.address().port;
}

test("Only local mocks or production, with known routes", () => {
  assert.equal(apiBase(), "https://polireum.dev/v1");
  assert.equal(apiBase("https://example.org/v1"), null);
  assert.equal(matchRoute("POST", "/api/account"), null);
  assert.equal(matchRoute("POST", "/api/image/jobs").idempotent, true);
  assert.equal(matchRoute("GET", "/api/video/jobs/../account"), null);
});

test("Desktop window is private, CLI still works", async t => {
  const home = await serve(t, createServer({ port: 0, token: "window-only" }));
  const headers = { "x-studio-session": "window-only" };
  assert.equal((await fetch(home)).status, 403);
  assert.equal((await fetch(home, { headers: { ...headers, origin: "https://elsewhere.example" } })).status, 403);
  for (const path of ["/", "/style.css", "/app.js"]) {
    const res = await fetch(home + path, { headers });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  }
  const cli = await serve(t, createServer({ port: 0 }));
  assert.equal((await fetch(cli)).status, 200);
});

test("Mock quotes, job limits, retry identity and redirect protection", async t => {
  const seen = [];
  const mock = await serve(t, http.createServer(async (req, res) => {
    let data = "";
    for await (const part of req) data += part;
    seen.push({ path: req.url, headers: req.headers, data });
    if (req.url.endsWith("/account")) res.writeHead(302, { Location: "/other" });
    res.end("{}");
  }));
  const home = await serve(t, createServer({ port: 0, token: "desktop", api: mock + "/v1" }));
  const headers = { "x-studio-session":"desktop", "x-open-studio":"1", "x-polireum-key":"unit-test", "content-type":"application/json" };
  const post = (path, body, extra) => fetch(home + "/api/" + path, { method:"POST", headers:{...headers, ...extra}, body:JSON.stringify(body) });
  assert.equal((await post("image/jobs", {})).status, 400);
  assert.equal(seen.length, 0);
  for (const kind of ["image", "video", "audio"]) {
    assert.equal((await post(kind + "/quotes", { model: "test" })).status, 200);
    const job = () => post(kind + "/jobs", { quote_id:"q", max_spend_cents:5 }, { "idempotency-key":"repeat-" + kind });
    await job();
    await job();
    assert.equal(seen.at(-1).data, seen.at(-2).data);
    assert.equal(JSON.parse(seen.at(-1).data).max_spend_cents, 5);
    assert.equal(seen.at(-1).headers["idempotency-key"], "repeat-" + kind);
    assert.equal(seen.at(-1).headers["x-studio-session"], undefined);
    assert.equal(seen.at(-1).headers.authorization, "Bearer unit-test");
  }
  assert.equal((await fetch(home + "/api/account", { headers })).status, 502);
  assert.equal(seen.length, 10);
});
