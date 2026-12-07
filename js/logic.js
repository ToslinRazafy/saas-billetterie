/** Logique métier pure (plans, limites, accès, rôles, statistiques). Aucune dépendance. */
/**
 * Logique SaaS pure : plans, limites, état d'accès, rôles.
 * Testable hors ligne. `data/plans.json` est la copie JSON de référence
 * (validée par les tests : elle doit rester identique à plans.js).
 */
import { PLANS } from "./plans.js";

export const DAY = 86400e3;
export const ROLES = ["proprietaire", "organisateur", "agent"];
export const PAID_PLANS = Object.keys(PLANS).filter((k) => k !== "essai");

export const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** Limites effectives d'une organisation : plan + dérogations du super-admin. null = illimité. */
export function limitsOf(org) {
  const base = (PLANS[org?.Plan] || PLANS.essai).limites;
  return { ...base, ...(org?.LimitesPerso || {}) };
}

/**
 * Accès de l'organisation à un instant donné.
 * org.AccesFin est en millisecondes ici (le code appelant convertit le Timestamp).
 */
export function accessState(org, nowMs) {
  if (!org) return { open: false, reason: "inconnue", joursRestants: 0 };
  const fin = num(org.AccesFin, 0);
  const joursRestants = Math.max(0, Math.ceil((fin - nowMs) / DAY));
  if (org.Suspendu === true) return { open: false, reason: "suspendu", joursRestants };
  if (fin <= nowMs) {
    return { open: false, reason: org.Plan === "essai" ? "essai_expire" : "abonnement_expire", joursRestants: 0 };
  }
  return { open: true, reason: "ok", joursRestants };
}

/** Clé de période pour les compteurs : tout l'essai ensemble, sinon mois civil (heure de Madagascar, UTC+3). */
export function periodKey(org, nowMs) {
  if (org?.Plan === "essai") return "essai";
  const d = new Date(nowMs + 3 * 3600e3);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
/** L'IA se compte toujours par mois civil. */
export function monthKey(nowMs) {
  return periodKey({ Plan: "payant" }, nowMs);
}

/** limit null = illimité. Renvoie { ok, restant } (restant null si illimité). */
export function checkLimit(limit, current, adding) {
  if (limit === null || limit === undefined) return { ok: true, restant: null };
  const restant = Math.max(0, num(limit) - num(current));
  return { ok: num(adding) <= restant, restant };
}

/** Qui peut faire quoi. */
export const CAN = {
  manage: ["proprietaire", "organisateur"], // événements, billets, modèles, PDF, IA
  addAgent: ["proprietaire", "organisateur"],
  addOrganisateur: ["proprietaire"],
  billing: ["proprietaire"],
  scan: ["proprietaire", "organisateur", "agent"],
};
export const can = (role, action) => (CAN[action] || []).includes(role);

/** Nettoie les données d'un événement envoyées par le client. */
export function sanitizeEventInput(raw) {
  const o = raw && typeof raw === "object" ? raw : {};
  const s = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const cap = Math.floor(num(o.Capacite, 0));
  const seen = new Set();
  const cats = (Array.isArray(o.Categories) ? o.Categories : [])
    .map((c) => ({
      Type: s(c && c.Type, 30),
      Prix: Math.max(0, Math.round(num(c && c.Prix, 0))),
      Quota: Math.floor(num(c && c.Quota, 0)) >= 1 ? Math.floor(num(c.Quota)) : null,
    }))
    .filter((c) => {
      if (!c.Type || seen.has(c.Type.toLowerCase())) return false;
      seen.add(c.Type.toLowerCase());
      return true;
    })
    .slice(0, 10);
  return {
    Nom: s(o.Nom, 80),
    Date: /^\d{4}-\d{2}-\d{2}$/.test(String(o.Date || "")) ? String(o.Date) : "",
    Lieu: s(o.Lieu, 80),
    Description: s(o.Description, 300),
    Capacite: cap >= 1 ? cap : null,
    Categories: cats,
  };
}

/** Données d'une série de billets : validées côté serveur. */
export function sanitizeTicketInput(raw, max = 2000) {
  const o = raw && typeof raw === "object" ? raw : {};
  const type = String(o.type ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  const prix = Math.round(num(o.prix, NaN));
  const quantite = Math.floor(num(o.quantite, NaN));
  if (!type) return { error: "Le type de billet est obligatoire." };
  if (!Number.isFinite(prix) || prix < 0) return { error: "Prix invalide." };
  if (!Number.isFinite(quantite) || quantite < 1) return { error: "Quantité invalide." };
  return { type, prix, quantite: Math.min(max, quantite) };
}

/**
 * Opérations du super-admin sur une organisation -> champs à écrire (AccesFin en ms).
 * Renvoie { error } si l'opération est invalide.
 */
export function applySuperOp(org, input, nowMs) {
  const op = String(input?.op || "");
  const fin = Math.max(nowMs, num(org?.AccesFin, 0));
  switch (op) {
    case "activer": {
      const plan = String(input.plan || "");
      const mois = Math.floor(num(input.mois, 0));
      if (!PAID_PLANS.includes(plan)) return { error: "Plan inconnu." };
      if (mois < 1 || mois > 24) return { error: "Durée : 1 à 24 mois." };
      return { set: { Plan: plan, AccesFin: fin + mois * 30 * DAY, PlanDemande: null, Suspendu: false } };
    }
    case "prolongerEssai": {
      const jours = Math.floor(num(input.jours, 0));
      if (jours < 1 || jours > 90) return { error: "Durée : 1 à 90 jours." };
      return { set: { AccesFin: fin + jours * DAY } };
    }
    case "suspendre":
      return { set: { Suspendu: true } };
    case "reactiver":
      return { set: { Suspendu: false } };
    case "limites": {
      const out = {};
      for (const k of ["evenements", "billets", "ia", "agents"]) {
        const v = input.limites?.[k];
        if (v === undefined) continue;
        if (v === null) out[k] = null;
        else if (Number.isFinite(Number(v)) && Number(v) >= 0) out[k] = Math.floor(Number(v));
        else return { error: "Limite invalide : " + k };
      }
      return { set: { LimitesPerso: out } };
    }
    default:
      return { error: "Opération inconnue." };
  }
}

export { PLANS };


const clampStr = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const toNum = (v, def = 0) => (Number.isFinite(Number(v)) ? Number(v) : def);

/* ---------- 1. Brouillon d'événement ---------- */

function sanitizeDraft(raw) {
  const o = raw && typeof raw === "object" ? raw : {};
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(o.date || "")) ? String(o.date) : "";
  const cap = Math.floor(toNum(o.capacite, 0));
  const seen = new Set();
  const categories = (Array.isArray(o.categories) ? o.categories : [])
    .map((c) => ({
      type: clampStr(c && c.type, 30),
      prix: Math.max(0, Math.round(toNum(c && c.prix, 0))),
      quota: Math.floor(toNum(c && c.quota, 0)) >= 1 ? Math.floor(toNum(c.quota)) : null,
    }))
    .filter((c) => {
      if (!c.type || seen.has(c.type.toLowerCase())) return false;
      seen.add(c.type.toLowerCase());
      return true;
    })
    .slice(0, 5);
  return {
    nom: clampStr(o.nom, 80),
    date,
    lieu: clampStr(o.lieu, 80),
    description: clampStr(o.description, 300),
    capacite: cap >= 1 ? cap : null,
    categories,
  };
}

/* ---------- 2. Statistiques d'un événement (calculées côté serveur) ---------- */

function computeStats(event, tickets) {
  const active = tickets.filter((t) => t.Statut !== "Annulé");
  const used = active.filter((t) => t.Statut === "Utilisé");
  const byType = {};
  for (const t of active) {
    const k = `${t.Type || "Sans type"}|${toNum(t.Prix)}`;
    const b = (byType[k] ??= { type: t.Type || "Sans type", prix: toNum(t.Prix), crees: 0, entres: 0, telecharges: 0 });
    b.crees++;
    if (t.Statut === "Utilisé") b.entres++;
    if (t.QrTelecharge) b.telecharges++;
  }
  // Entrées par heure (heure locale de Madagascar, UTC+3)
  const byHour = {};
  for (const t of used) {
    const ms = t.DateValidation && t.DateValidation.toMillis ? t.DateValidation.toMillis() : 0;
    if (!ms) continue;
    const h = new Date(ms + 3 * 3600e3).getUTCHours();
    byHour[h] = (byHour[h] || 0) + 1;
  }
  const byScanner = {};
  for (const t of used) if (t.ValidePar) byScanner[t.ValidePar] = (byScanner[t.ValidePar] || 0) + 1;
  const capacite = toNum(event.Capacite, 0) || null;
  return {
    evenement: { nom: event.Nom || "", date: event.Date || "", lieu: event.Lieu || "", capacite },
    billets: {
      total: tickets.length,
      annules: tickets.length - active.length,
      valables: active.length,
      entres: used.length,
      restants: active.length - used.length,
      telecharges: active.filter((t) => t.QrTelecharge).length,
      tauxEntreePct: active.length ? Math.round((used.length / active.length) * 100) : 0,
      tauxRemplissagePct: capacite ? Math.round((active.length / capacite) * 100) : null,
      recettesAr: active.reduce((a, t) => a + toNum(t.Prix), 0),
    },
    parCategorie: Object.values(byType),
    entreesParHeure: byHour,
    entreesParScanner: byScanner,
  };
}

function sanitizeInsights(raw) {
  const o = raw && typeof raw === "object" ? raw : {};
  const list = (v, n) => (Array.isArray(v) ? v : []).map((x) => clampStr(x, 240)).filter(Boolean).slice(0, n);
  return {
    resume: clampStr(o.resume, 500),
    points: list(o.points, 4),
    recommandations: list(o.recommandations, 4),
  };
}

/** Génère un fichier calendrier iCalendar (.ics) pour un événement. */
function buildIcsEvent(ev, uid = "") {
  const o = ev && typeof ev === "object" ? ev : {};
  const escIcs = (s) =>
    String(s ?? "")
      .replace(/\\/g, "\\\\")
      .replace(/\r?\n/g, "\\n")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,");
  const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(String(o.Date || ""))
    ? String(o.Date).replace(/-/g, "")
    : new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const dtEnd = (() => {
    const y = Number(dateStr.slice(0, 4)), m = Number(dateStr.slice(4, 6)) - 1, d = Number(dateStr.slice(6, 8));
    const next = new Date(Date.UTC(y, m, d + 1));
    return next.toISOString().slice(0, 10).replace(/-/g, "");
  })();
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Billetterie QR//FR",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${escIcs(uid || dateStr + "-billetterie-qr")}@billetterie.local`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${dateStr}`,
    `DTEND;VALUE=DATE:${dtEnd}`,
    `SUMMARY:${escIcs(o.Nom || "Événement")}`,
    o.Lieu ? `LOCATION:${escIcs(o.Lieu)}` : null,
    o.Description ? `DESCRIPTION:${escIcs(o.Description)}` : null,
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .filter(Boolean)
    .join("\r\n");
}

/** Prépare les champs d'un événement dupliqué (sans billets ni statut actif). */
function duplicateEventPayload(ev) {
  const clean = sanitizeEventInput(ev);
  const baseNom = clean.Nom || "Événement";
  const nom = (baseNom.endsWith("(copie)") ? baseNom : `${baseNom} (copie)`).slice(0, 80);
  return { ...clean, Nom: nom };
}

export { clampStr, sanitizeDraft, computeStats, sanitizeInsights, buildIcsEvent, duplicateEventPayload };
