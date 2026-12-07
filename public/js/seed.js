/**
 * Données de démonstration.
 *
 * Les mock data sont dans `public/data/seed.json` : organisations, équipes,
 * événements, catégories, lots de billets, modèles PDF, téléchargements et
 * quotas. Les dates du JSON sont *relatives* (jours avant / après aujourd'hui)
 * pour que la démo reste toujours vivante.
 *
 * `seed()` charge le JSON (fetch dans le navigateur, fs dans les tests Node),
 * puis écrit les documents dans localStorage via la base locale.
 */
import { raw_ as db, Timestamp, newId, createAuthUser } from "./localdb.js";
import * as T from "./logic.js";

const DAY = 86400e3;
const HOUR = 3600e3;
const SEED_URL = new URL("../data/seed.json", import.meta.url);

/** Rempli par seed() — les pages attendent `ready` avant de l'afficher. */
export let DEMO_ACCOUNTS = { admin: [], scanner: [], super: [] };

const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const set = (path, data) => ({ op: "set", path, data });
const ts = (ms) => Timestamp.fromMillis(ms);

async function readSeedData() {
  // Navigateur : le JSON est servi par le serveur statique.
  if (typeof window !== "undefined" && typeof fetch === "function") {
    const res = await fetch(SEED_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`Données de démonstration introuvables : ${SEED_URL.pathname} (${res.status}).`);
    return res.json();
  }
  // Tests Node : lecture directe du fichier.
  const { readFile } = await import("node:fs/promises");
  return JSON.parse(await readFile(SEED_URL, "utf8"));
}

function validate(data) {
  if (!data || !Array.isArray(data.organisations) || !data.organisations.length) {
    throw new Error("seed.json : la liste « organisations » est absente ou vide.");
  }
  for (const org of data.organisations) {
    if (!org.nom || !org.plan || !org.proprietaire?.email) {
      throw new Error("seed.json : une organisation doit avoir « nom », « plan » et « proprietaire.email ».");
    }
    if (!T.PLANS[org.plan]) throw new Error(`seed.json : plan inconnu « ${org.plan} » pour ${org.nom}.`);
  }
}

/** Image de billet de démonstration (JPEG généré dans le navigateur). */
function ticketImage(spec) {
  if (typeof document === "undefined") return null;
  const W = 1000, H = 400, cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const g = cv.getContext("2d");
  const grad = g.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, spec.couleur1 || "#3a22a3");
  grad.addColorStop(1, spec.couleur2 || "#5b3bd8");
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  g.fillStyle = "rgba(255,255,255,.12)";
  for (let i = 0; i < 6; i++) {
    g.beginPath();
    g.arc(120 + i * 150, 330, 90, 0, 7);
    g.fill();
  }
  g.fillStyle = "#fff";
  g.font = "800 70px Arial";
  g.fillText(spec.titre || "", 50, 140);
  g.font = "700 40px Arial";
  g.fillStyle = "#ffbe3d";
  g.fillText(`${spec.type} · ${new Intl.NumberFormat("fr-FR").format(Number(spec.prix) || 0)} Ar`, 50, 215);
  g.fillStyle = "#fff";
  g.font = "400 28px Arial";
  g.fillText(spec.lieu || "", 50, 290);
  g.fillText(spec.mention || "Billet d'entrée · 1 personne", 50, 335);
  g.fillStyle = "#fff";
  g.fillRect(690, 70, 250, 250);
  return cv.toDataURL("image/jpeg", 0.8);
}

function makeOrg(ops, spec, nowMs, rnd) {
  const id = newId(), base = "Organisations/" + id;
  const created = nowMs - (spec.creeIlYA || 0) * DAY;
  const ownerEmail = String(spec.proprietaire.email).trim().toLowerCase();
  const ownerUid = createAuthUser(ownerEmail, spec.proprietaire.motDePasse || "demo123");

  const org = {
    Nom: spec.nom,
    Plan: spec.plan,
    PlanDemande: spec.demande || null,
    AccesFin: ts(nowMs + Number(spec.accesJoursRestants || 0) * DAY),
    Suspendu: !!spec.suspendu,
    ProprietaireUid: ownerUid,
    ProprietaireEmail: ownerEmail,
    DateCreation: ts(created),
  };
  if (spec.limitesPerso) org.LimitesPerso = spec.limitesPerso;
  ops.push(set(base, org));

  const members = [
    { email: ownerEmail, uid: ownerUid, role: "proprietaire" },
    ...(spec.equipe || []).map((m) => ({
      email: String(m.email).trim().toLowerCase(),
      uid: createAuthUser(String(m.email).trim().toLowerCase(), m.motDePasse || "demo123"),
      role: m.role || "agent",
    })),
  ];
  for (const m of members) {
    ops.push(set(`${base}/Membres/${m.uid}`, { Email: m.email, Role: m.role, DateAjout: ts(created) }));
    ops.push(set("Utilisateurs/" + m.uid, { OrgId: id, Role: m.role, Email: m.email }));
  }

  // Les identifiants des téléchargements sont créés avant les billets pour que
  // chaque billet puisse référencer le lot PDF qui l'a imprimé.
  const lotIds = {};
  for (const dl of spec.telechargements || []) lotIds[dl.cle] = newId();

  const eventsByKey = new Map();
  for (const evSpec of spec.evenements || []) {
    const evId = newId();
    const ev = { id: evId, nom: evSpec.nom };
    eventsByKey.set(evSpec.cle || evSpec.nom, ev);

    ops.push(set(`${base}/Evenements/${evId}`, {
      Nom: evSpec.nom,
      Date: iso(nowMs + Number(evSpec.dansJours || 0) * DAY),
      Lieu: evSpec.lieu || "",
      Description: evSpec.description || "",
      Capacite: Number(evSpec.capacite) || null,
      Categories: (evSpec.categories || []).map((c) => ({
        Type: c.type,
        Prix: Number(c.prix) || 0,
        Quota: c.quota === null || c.quota === undefined ? null : Number(c.quota),
      })),
      Actif: !!evSpec.actif,
      DateCreation: ts(nowMs - (evSpec.creeIlYA ?? 10) * DAY),
    }));

    if (evSpec.actif) {
      ops.push(set(`${base}/Config/scanner`, {
        EvenementId: evId,
        Maj: ts(nowMs - (evSpec.majIlYA ?? 2) * DAY),
      }));
    }

    for (const batch of evSpec.billets || []) {
      const total = Number(batch.quantite) || 0;
      const cancelled = Math.min(total, Number(batch.annules) || 0);
      const used = Math.min(total - cancelled, Number(batch.utilises) || 0);
      const downloaded = Math.min(total - cancelled, Number(batch.telecharges) || 0);
      const createdAt = nowMs - (batch.creeIlYA ?? 6) * DAY;
      const validatedAt = nowMs - (batch.utiliseIlYA ?? 0) * DAY;
      const downloadedAt = nowMs - (batch.telechargeIlYA ?? 5) * DAY;
      const lotId = (batch.lotTelechargement && lotIds[batch.lotTelechargement]) || "";

      for (let i = 0; i < total; i++) {
        const isCancelled = i >= total - cancelled;
        const isUsed = !isCancelled && i < used;
        const isDownloaded = !isCancelled && i < downloaded;
        const ticket = {
          Type: batch.categorie,
          Prix: Number(batch.prix) || 0,
          Evenement: evId,
          EvenementNom: evSpec.nom,
          Statut: isCancelled ? "Annulé" : isUsed ? "Utilisé" : "Valide",
          QrTelecharge: isDownloaded,
          DateCreation: ts(createdAt),
          DateValidation: isUsed ? ts(validatedAt - Math.floor(rnd() * 4 * HOUR)) : null,
        };
        if (isUsed) ticket.ValidePar = batch.validesPar || ownerEmail;
        if (isDownloaded) {
          ticket.DateTelechargement = ts(downloadedAt);
          ticket.TelechargePar = batch.telechargePar || ownerEmail;
          ticket.LotTelechargement = lotId;
        }
        ops.push(set(`${base}/Billets/${newId()}`, ticket));
      }
    }

    if (typeof document !== "undefined") {
      for (const modele of evSpec.modeles || []) {
        const image = ticketImage(modele);
        if (!image) continue;
        ops.push(set(`${base}/Modeles/${newId()}`, {
          Type: modele.type,
          Prix: Number(modele.prix) || 0,
          Image: image,
          W: 1000,
          H: 400,
          Qr: { x: 0.69, y: 0.175, s: 0.25, bg: true },
          Txt: { x: 0.815, y: 0.84, s: 0.03, color: "#000000" },
          SansTypePrix: false,
          ShowId: true,
          DateModif: ts(nowMs - (modele.modifieIlYA ?? 6) * DAY),
        }));
      }
    }
  }

  for (const dl of spec.telechargements || []) {
    const ev = eventsByKey.get(dl.evenementCle);
    if (!ev) continue;
    ops.push(set(`${base}/Telechargements/${lotIds[dl.cle] || newId()}`, {
      Evenement: ev.id,
      EvenementNom: ev.nom,
      Type: dl.type || "",
      Prix: Number(dl.prix) || 0,
      NbBillets: Number(dl.nbBillets) || 0,
      Billets: [],
      NomFichier: dl.nomFichier || "",
      Par: dl.par || ownerEmail,
      Date: ts(nowMs - (dl.ilYA ?? 5) * DAY),
      Format: dl.format || "A4",
      ParPage: Number(dl.parPage) || 6,
    }));
  }

  if (spec.usage) {
    ops.push(set(`${base}/Usage/${T.periodKey({ Plan: spec.plan }, nowMs)}`, {
      billets: Number(spec.usage.billets) || 0,
      ia: Number(spec.usage.ia) || 0,
      Maj: ts(nowMs),
    }));
  }
}

/** Charge les mock data JSON puis remplit la base locale. */
export async function seed() {
  const data = await readSeedData();
  validate(data);

  DEMO_ACCOUNTS = {
    admin: (data.comptesDemo?.admin || []).map((a) => [a.email, a.motDePasse, a.libelle]),
    scanner: (data.comptesDemo?.scanner || []).map((a) => [a.email, a.motDePasse, a.libelle]),
    super: (data.comptesDemo?.super || []).map((a) => [a.email, a.motDePasse, a.libelle]),
  };

  const nowMs = Date.now();
  let rs = Number(data.graine) || 20261207;
  const rnd = () => ((rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0) / 4294967296);
  const ops = [];

  for (const spec of data.organisations) makeOrg(ops, spec, nowMs, rnd);

  for (const s of data.superadmins || []) {
    const email = String(s.email).trim().toLowerCase();
    const uid = createAuthUser(email, s.motDePasse || "super123");
    ops.push(set("Superadmins/" + uid, {
      Email: email,
      Date: ts(nowMs - (s.creeIlYA ?? 100) * DAY),
    }));
  }

  db.apply(ops);
  return { organisations: data.organisations.length };
}
