/**
 * Sauvegarde et restauration de la base locale.
 * Le fichier exporté contient toutes les données du localStorage (organisations,
 * événements, billets, équipe, sessions exclues) dans un JSON lisible.
 */
import { DB_KEY } from "./localdb.js";

const APP = "billetterie-qr";
const FORMAT_VERSION = 1;
const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} o`;
  const units = ["Ko", "Mo", "Go"];
  let value = n / 1024;
  let unit = units[0];
  for (let i = 1; i < units.length && value >= 1024; i++) {
    value /= 1024;
    unit = units[i];
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${unit}`;
}

function countOrganisations(data) {
  return Object.keys(data || {}).filter((key) => /^Organisations\/[^/]+$/.test(key)).length;
}

function readDatabase() {
  const raw = localStorage.getItem(DB_KEY);
  if (!raw) throw new Error("Aucune donnée locale à sauvegarder.");
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("Les données locales sont illisibles. Réinitialisez la démonstration.");
  }
}

export function exportBackup() {
  const data = readDatabase();
  const payload = {
    app: APP,
    version: FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    data,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const stamp = new Date().toISOString().slice(0, 10);
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = `billetterie-qr-sauvegarde-${stamp}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1500);
  return {
    bytes: blob.size,
    organisations: countOrganisations(data),
    events: Object.keys(data || {}).filter((key) => /^Organisations\/[^/]+\/Evenements\/[^/]+$/.test(key)).length,
    tickets: Object.keys(data || {}).filter((key) => /^Organisations\/[^/]+\/Billets\/[^/]+$/.test(key)).length,
  };
}

export async function importBackup(file) {
  if (!file) throw new Error("Choisissez un fichier de sauvegarde.");
  if (file.size > MAX_IMPORT_BYTES) throw new Error("Fichier trop volumineux (20 Mo maximum).");

  let payload;
  try {
    payload = JSON.parse(await file.text());
  } catch {
    throw new Error("Le fichier n'est pas un JSON valide.");
  }

  const data =
    payload && payload.app === APP && payload.data && typeof payload.data === "object"
      ? payload.data
      : payload;

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Ce fichier ne contient pas une sauvegarde Billetterie QR.");
  }

  const organisations = countOrganisations(data);
  if (!organisations) {
    throw new Error("La sauvegarde ne contient aucune organisation.");
  }

  const confirmed = confirm(
    `Remplacer les données actuelles par cette sauvegarde ?\n\n${organisations} organisation(s) seront restaurées. Les sessions en cours seront déconnectées.`,
  );
  if (!confirmed) return false;

  try {
    localStorage.setItem(DB_KEY, JSON.stringify(data));
  } catch {
    throw new Error("Le stockage du navigateur est plein : impossible de restaurer cette sauvegarde.");
  }

  Object.keys(localStorage)
    .filter((key) => key.startsWith("tb_session_") || key.startsWith("tb_sess_"))
    .forEach((key) => localStorage.removeItem(key));

  return {
    organisations,
    events: Object.keys(data).filter((key) => /^Organisations\/[^/]+\/Evenements\/[^/]+$/.test(key)).length,
    tickets: Object.keys(data).filter((key) => /^Organisations\/[^/]+\/Billets\/[^/]+$/.test(key)).length,
  };
}

export async function storageEstimate() {
  if (!navigator.storage?.estimate) return null;
  try {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    return { usage, quota };
  } catch {
    return null;
  }
}
