#!/usr/bin/env node
// Prépare le site statique à publier dans `_site/` (utilisé par la CI/CD GitHub Pages).
// Seuls les fichiers du site sont copiés : pas de tests, scripts de dev ni package.json.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "_site");

// Routes publiques : /, /inscription/, /admin/, /scanner/, /super/, /billet/,
// /profil/, /faq/, /confidentialite/, /mentions-legales/
const SITE = [
  "index.html",
  "404.html",
  "robots.txt",
  "sitemap.xml",
  "manifest.json",
  "sw.js",
  "admin",
  "scanner",
  "super",
  "inscription",
  "billet",
  "profil",
  "faq",
  "confidentialite",
  "mentions-legales",
  "js",
  "data",
  "icons",
  "css",
  "src",
];

await fs.rm(OUT, { recursive: true, force: true });
await fs.mkdir(OUT, { recursive: true });

for (const entry of SITE) {
  const src = path.join(ROOT, entry);
  const dest = path.join(OUT, entry);
  try {
    await fs.cp(src, dest, { recursive: true });
  } catch (err) {
    if (err.code === "ENOENT") throw new Error(`Fichier du site manquant : ${entry}`);
    throw err;
  }
}

console.log(`Site prêt dans ${path.relative(ROOT, OUT)}/ (${SITE.length} entrées)`);
