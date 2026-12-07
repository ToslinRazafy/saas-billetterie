#!/usr/bin/env node
// Petit serveur de fichiers statiques, sans dépendance :  npm start  ->  http://localhost:3000
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const PORT = Number(process.env.PORT) || 3000;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css; charset=utf-8", ".webmanifest": "application/manifest+json; charset=utf-8" };

http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  // Chemin normalisé + protection contre les remontées hors de public/
  const asked = path.normalize(path.join(ROOT, p));
  const rel = path.relative(ROOT, asked);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return res.writeHead(403).end();
  // /admin et /admin/ servent tous deux admin/index.html
  let file = asked;
  try {
    if (fs.statSync(asked).isDirectory()) file = path.join(asked, "index.html");
  } catch {}
  fs.readFile(file, (err, data) => {
    if (err) return res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Page introuvable");
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": "no-cache" }).end(data);
  });
}).listen(PORT, () => console.log(`Billetterie QR : http://localhost:${PORT}`));
