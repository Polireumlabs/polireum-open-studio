#!/usr/bin/env node
// Polireum Open Studio - local server. MIT License. No dependencies; needs Node.js 20+.
// Serves the page in ./public and forwards a fixed list of requests to the Polireum API.
// It never logs or stores requests, API keys or prompts.
import http from "node:http";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const DEFAULT_API = "https://polireum.dev/v1";
const HOST = "127.0.0.1";
const PORT = Number.parseInt(process.env.PORT ?? "", 10) || 4173;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "public");

/** The API address: polireum.dev, or a mock on this machine for testing. Nothing else is accepted. */
export function apiBase(value) {
  if (!value) return DEFAULT_API;
  let u;
  try { u = new URL(value); } catch { return null; }
  const local = u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost");
  if (!local || u.username || u.password || u.search || u.hash || u.pathname !== "/v1") return null;
  return u.origin + "/v1";
}

const FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
};
const KIND = "(image|video|audio)";
/** Every request the page may make, and the API path it maps to. */
const ROUTES = [
  { method: "GET", re: /^\/api\/models$/, to: () => "/models", key: false },
  { method: "GET", re: /^\/api\/account$/, to: () => "/account", key: true },
  { method: "POST", re: new RegExp(`^/api/${KIND}/quotes$`), to: (m) => `/${m[1]}/quotes`, key: true, body: true },
  { method: "POST", re: new RegExp(`^/api/${KIND}/jobs$`), to: (m) => `/${m[1]}/jobs`, key: true, body: true, idempotent: true },
  { method: "GET", re: new RegExp(`^/api/${KIND}/jobs/([A-Za-z0-9_-]{1,80})$`), to: (m) => `/${m[1]}/jobs/${m[2]}`, key: true },
];
export function matchRoute(method, pathname) {
  for (const r of ROUTES) {
    const m = r.method === method ? r.re.exec(pathname) : null;
    if (m) return { ...r, target: r.to(m) };
  }
  return null;
}

const SECURITY = {
  "content-security-policy": "default-src 'self'; img-src 'self' https:; media-src https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
};
function send(res, status, type, body) {
  res.writeHead(status, { ...SECURITY, "content-type": type });
  res.end(body);
}
const fail = (res, status, message) => send(res, status, "application/json", JSON.stringify({ error: { type: "open_studio", message } }));

/** Only this machine's own page may talk to the server. */
export function sameOrigin(headers, port) {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!hosts.includes(headers.host ?? "")) return false;
  if (headers.origin !== undefined && !hosts.some((h) => headers.origin === `http://${h}`)) return false;
  const site = headers["sec-fetch-site"];
  return site === undefined || site === "same-origin" || site === "none";
}
function readBody(req, limit = 32 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) { reject(new Error("too large")); req.destroy(); } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export function createServer({ api = DEFAULT_API, port = PORT, token } = {}) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", `http://${HOST}`);
      if ((token && req.headers["x-studio-session"] !== token) || !sameOrigin(req.headers, port || req.socket.localPort)) return fail(res, 403, "This server only answers its own page on this computer.");
      if (!url.pathname.startsWith("/api/")) {
        if (url.pathname === "/favicon.ico") { res.writeHead(204, SECURITY); return res.end(); }
        const file = req.method === "GET" && !url.search ? FILES[url.pathname] : null;
        if (!file) return fail(res, 404, "Not found.");
        return send(res, 200, file[1], await readFile(path.join(ROOT, file[0])));
      }
      const route = matchRoute(req.method ?? "", url.pathname);
      if (!route || url.search) return fail(res, 404, "This request is not on the allowed list.");
      if (req.headers["x-open-studio"] !== "1") return fail(res, 403, "Missing the Open Studio header.");
      const headers = { accept: "application/json" };
      if (route.key) {
        const key = req.headers["x-polireum-key"];
        if (typeof key !== "string" || !/^[\x21-\x7e]{8,200}$/.test(key)) return fail(res, 401, "Enter your Polireum API key first.");
        headers.authorization = `Bearer ${key}`;
      }
      let body;
      if (route.body) {
        if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) return fail(res, 415, "Send JSON.");
        body = await readBody(req);
        try { JSON.parse(body); } catch { return fail(res, 400, "The request is not valid JSON."); }
        headers["content-type"] = "application/json";
      }
      if (route.idempotent) {
        const idem = req.headers["idempotency-key"];
        if (typeof idem !== "string" || !/^[A-Za-z0-9._:-]{8,128}$/.test(idem)) return fail(res, 400, "A job needs an Idempotency-Key.");
        headers["idempotency-key"] = idem;
      }
      let upstream;
      try {
        upstream = await fetch(api + route.target, { method: route.method, headers, body, redirect: "manual", signal: AbortSignal.timeout(60_000) });
      } catch {
        return fail(res, 502, "The Polireum API could not be reached. If you were starting a job, use Retry same request so it is not started twice.");
      }
      if (upstream.status >= 300 && upstream.status < 400) return fail(res, 502, "The Polireum API answered with a redirect, which is not followed.");
      const text = await upstream.text();
      if (text.length > 2_000_000) return fail(res, 502, "The answer was too large.");
      return send(res, upstream.status, "application/json", text);
    } catch {
      return fail(res, 500, "Something went wrong in the local server.");
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const api = apiBase(process.env.POLIREUM_API_BASE);
  if (!api) {
    console.error("POLIREUM_API_BASE may only be a mock on this computer, such as http://127.0.0.1:8787/v1. Unset it to use https://polireum.dev/v1.");
    process.exit(1);
  }
  createServer({ api, port: PORT }).listen(PORT, HOST, () => {
    console.log(`Polireum Open Studio is running. Open http://localhost:${PORT} in your browser.`);
    console.log(`API: ${api}. The app is free; generation is paid from your own Polireum account. Press Ctrl+C to stop.`);
  });
}
