import { mkdir, readdir, rename, rm, open, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
const limit = 255 * 1024 * 1024;
// The HTTP handler already checked the loopback host, origin and window secret.
// Write local snapshots without decoding base64 in the main process.
export function recoveryStore(folder) {
  let busy = false;
  async function list() {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    return (await readdir(folder))
      .filter((n) => /^\d{13}-[0-9a-f-]{36}\.polireum$/.test(n))
      .sort()
      .reverse();
  }
  async function write(req) {
    const size = Number(req.headers["content-length"]);
    if (!Number.isSafeInteger(size) || size <= 0 || size > limit || busy)
      throw Error("Invalid snapshot");
    busy = true;
    const temp = join(folder, "writing.tmp");
    try {
      const names = await list();
      const dest = join(folder, Date.now() + "-" + randomUUID() + ".polireum");
      const f = await open(temp, "w", 0o600);
      try {
        let written = 0;
        for await (const chunk of req) {
          written += chunk.length;
          if (written > size) throw Error("Too large");
          await f.writeFile(chunk);
        }
        if (written !== size) throw Error("Interrupted");
        await f.sync();
      } finally {
        await f.close();
      }
      await rename(temp, dest);
      for (const n of names.slice(2))
        await rm(join(folder, n), { force: true }).catch(() => {});
    } finally {
      await rm(temp, { force: true }).catch(() => {});
      busy = false;
    }
  }
  return async function recover(req, res) {
    if (
      req.url === "/api/recovery" &&
      req.method === "POST" &&
      req.headers["content-type"] === "application/json"
    ) {
      await write(req);
      res.writeHead(204);
      res.end();
      return;
    }
    const names = await list();
    if (req.url === "/api/recovery" && req.method === "GET") {
      const rows = await Promise.all(
        names.map(async (n) => ({
          time: Number(n.slice(0, 13)),
          bytes: (await stat(join(folder, n))).size,
        })),
      );
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(rows));
      return;
    }
    const key = req.url.match(/^\/api\/recovery\/(\d{13})$/)?.[1];
    const n = names.find((name) => name.startsWith(key + "-"));
    if (req.method === "GET" && n) {
      res.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "no-store",
      });
      await pipeline(createReadStream(join(folder, n)), res);
      return;
    }
    res.writeHead(404);
    res.end();
  };
}
