#!/usr/bin/env node
// Serveur statique à la racine, sans dépendance : npm run dev -> http://0.0.0.0:3000
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT) || 3000;
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".css": "text/css; charset=utf-8",
  ".ics": "text/calendar; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};
const BLOCKED = new Set(["scripts", "test", "node_modules", "package.json", "package-lock.json", "README.md"]);

http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://x");
  let p = decodeURIComponent(url.pathname);
  const parts = p.split("/").filter(Boolean);
  if (parts.some((seg) => seg.startsWith(".")) || (parts[0] && BLOCKED.has(parts[0]))) {
    return res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Page introuvable");
  }

  const asked = path.normalize(path.join(ROOT, p));
  const rel = path.relative(ROOT, asked);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return res.writeHead(403).end();

  let file = asked;
  try {
    if (fs.statSync(asked).isDirectory()) {
      if (!p.endsWith("/")) {
        return res.writeHead(302, { location: p + "/" + url.search }).end();
      }
      file = path.join(asked, "index.html");
    }
  } catch {}

  fs.readFile(file, (err, data) => {
    if (err) return res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Page introuvable");
    res.writeHead(200, {
      "content-type": TYPES[path.extname(file)] || "application/octet-stream",
      "cache-control": "no-cache",
    }).end(data);
  });
}).listen(PORT, "0.0.0.0", () => console.log(`Billetterie QR : http://0.0.0.0:${PORT}`));
