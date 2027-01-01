// Serve only the bundled UI on a random private loopback port.
import http from "node:http";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { accountClient } from "./account.mjs";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "public");
const FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/icons.svg": ["icons.svg", "image/svg+xml"],
  "/frames.js": ["frames.js", "text/javascript; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/timeline.js": ["timeline.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
};
for (let i = 1; i <= 5; i++)
  FILES["/scene" + i + ".webp"] = ["scene" + i + ".webp", "image/webp"];
const SECURITY = {
  "content-security-policy":
    "default-src 'self'; img-src 'self' blob: data: https:; media-src 'self' blob: data: https:; connect-src 'self' blob: data: https:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
};
function send(res, status, type, body) {
  res.writeHead(status, { ...SECURITY, "content-type": type });
  res.end(body);
}
const fail = (res, status, message) =>
  send(
    res,
    status,
    "application/json",
    JSON.stringify({ error: { type: "open_studio", message } }),
  );

/** Only this machine's own page may talk to the server. */
export function sameOrigin(headers, port) {
  const hosts = [`127.0.0.1:${port}`];
  if (!hosts.includes(headers.host ?? "")) return false;
  if (
    headers.origin !== undefined &&
    !hosts.some((h) => headers.origin === `http://${h}`)
  )
    return false;
  const site = headers["sec-fetch-site"];
  return site === undefined || site === "same-origin" || site === "none";
}
function readBody(req, limit = 32 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error("too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

export function createServer({ token, account = accountClient() } = {}) {
  return http.createServer(async (req, res) => {
    try {
      if (
        (token && req.headers["x-studio-session"] !== token) ||
        !sameOrigin(req.headers, req.socket.localPort)
      )
        return fail(res, 403, "Open this page in Studio.");
      const file = Object.hasOwn(FILES, req.url) && FILES[req.url];
      if (file && req.method === "GET")
        return send(
          res,
          200,
          file[1],
          await readFile(path.join(ROOT, file[0])),
        );
      if (req.url === "/favicon.ico") {
        res.writeHead(204, SECURITY);
        return res.end();
      }
      if (
        !["/api/frame", "/api/desktop"].includes(req.url) ||
        req.method !== "POST"
      )
        return fail(res, 404, "Not found.");
      if (!token)
        return fail(
          res,
          403,
          "Use the desktop app to sign in. This browser preview stays offline.",
        );
      // The larger binary limit only applies to an explicitly selected frame.
      if (req.url === "/api/frame") {
        const key = req.headers["x-frame-key"];
        if (
          req.headers["x-open-studio"] !== "1" ||
          req.headers["content-type"] !== "image/jpeg" ||
          !/^[a-f0-9-]{36}$/.test(key || "")
        )
          return fail(res, 400, "Invalid frame request.");
        const limit = 8 * 1024 * 1024;
        if (Number(req.headers["content-length"]) > limit)
          return fail(res, 413, "Choose a smaller picture.");
        const jpeg = await readBody(req, limit);
        const result = await account({ action: "frame", key, jpeg });
        return send(res, 200, "application/json", JSON.stringify(result));
      }
      if (
        req.headers["x-open-studio"] !== "1" ||
        !/^application\/json\b/i.test(req.headers["content-type"] || "")
      )
        return fail(res, 403, "Invalid request.");
      let data;
      try {
        data = JSON.parse((await readBody(req)).toString("utf8"));
      } catch {
        return fail(res, 400, "Check the request.");
      }
      const result = await account(data);
      return send(res, 200, "application/json", JSON.stringify(result));
    } catch (err) {
      return fail(
        res,
        err.status || 500,
        err.status ? err.message : "Studio could not complete this request.",
      );
    }
  });
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  createServer().listen(4173, "127.0.0.1", () =>
    console.log("Offline design preview at http://127.0.0.1:4173"),
  );
}
