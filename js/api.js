/**
 * « Serveur » local : reprend les anciennes Cloud Functions (limites des plans, capacités,
 * quotas, équipe, abonnements, super-admin) et les exécute dans le navigateur, sur la base locale.
 * Appel depuis les pages : `const r = await callable("createEvent")({...})` -> `r.data`.
 */
import { raw_ as db, Timestamp, fail, newId, currentUser, findAuthUser, createAuthUser, deleteAuthUser, verifyAuthPassword, setAuthPassword } from "./localdb.js";
import * as T from "./logic.js";
import { sanitizeDraft, computeStats, sanitizeInsights } from "./logic.js";

const ms = (t) => (t && t.toMillis ? t.toMillis() : Number(t) || 0);
const org$ = (id) => "Organisations/" + id;
const set = (path, data) => ({ op: "set", path, data });
const upd = (path, data) => ({ op: "update", path, data });
const del = (path) => ({ op: "delete", path });
const now = () => Timestamp.now();

const ROLE_LABEL = { manage: "gérer l'organisation", addAgent: "ajouter des agents", addOrganisateur: "ajouter des organisateurs", billing: "gérer l'abonnement" };
const ACCESS_MSG = {
  essai_expire: "Votre essai gratuit de 14 jours est terminé. Choisissez un abonnement dans « Abonnement ».",
  abonnement_expire: "Votre abonnement a expiré. Renouvelez-le dans « Abonnement ».",
  suspendu: "Cette organisation est suspendue. Contactez le support.",
};

/** Identifie l'appelant, son organisation et son rôle ; vérifie le rôle et l'abonnement. */
function ctx(req, action, { needOpen = true } = {}) {
  if (!req.auth) throw fail("unauthenticated", "Connexion requise.");
  const u = db.get("Utilisateurs/" + req.auth.uid);
  if (!u) throw fail("permission-denied", "Ce compte n'est rattaché à aucune organisation.");
  const org = db.get(org$(u.OrgId));
  if (!org) throw fail("not-found", "Organisation introuvable.");
  if (action && !T.can(u.Role, action)) throw fail("permission-denied", `Votre rôle ne permet pas de ${ROLE_LABEL[action] || "faire ceci"}.`);
  const state = T.accessState({ ...org, AccesFin: ms(org.AccesFin) }, Date.now());
  if (needOpen && !state.open) throw fail("failed-precondition", ACCESS_MSG[state.reason] || "Accès indisponible.");
  return { uid: req.auth.uid, email: req.auth.email, orgId: u.OrgId, role: u.Role, org, base: org$(u.OrgId), state, limits: T.limitsOf(org) };
}
function requireSuper(req) {
  if (!req.auth) throw fail("unauthenticated", "Connexion requise.");
  if (!db.get("Superadmins/" + req.auth.uid)) throw fail("permission-denied", "Réservé à l'administration de la plateforme.");
}

/** Réserve n unités d'un compteur (billets / ia) sous la limite du plan. Renvoie une fonction d'annulation. */
function reserve(c, field, n, limit, key) {
  const path = `${c.base}/Usage/${key}`;
  const cur = (db.get(path) || {})[field] || 0;
  const chk = T.checkLimit(limit, cur, n);
  if (!chk.ok) {
    const what = field === "ia" ? "requêtes IA ce mois-ci" : "billets sur la période";
    throw fail("resource-exhausted", `Limite de votre plan atteinte : ${limit} ${what}. Il en reste ${chk.restant}. Passez à un plan supérieur dans « Abonnement ».`);
  }
  db.apply([set(path, { ...(db.get(path) || {}), [field]: cur + n, Maj: now() })]);
  return () => db.apply([set(path, { ...(db.get(path) || {}), [field]: cur, Maj: now() })]);
}

const live = (rows) => rows.filter(([, t]) => t.Statut !== "Annulé");

const FUNCS = {
  /* ---------- Inscription d'une organisation (essai gratuit) ---------- */
  registerOrganisation(req) {
    if (!req.auth) throw fail("unauthenticated", "Créez d'abord votre compte.");
    const uid = req.auth.uid;
    const ex = db.get("Utilisateurs/" + uid);
    if (ex) return { orgId: ex.OrgId, deja: true };
    const nom = String(req.data?.nom || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (nom.length < 2) throw fail("invalid-argument", "Indiquez le nom de votre organisation.");
    const want = String(req.data?.planSouhaite || "");
    const id = newId(), accesFin = Date.now() + T.PLANS.essai.dureeJours * T.DAY;
    db.apply([
      set(org$(id), { Nom: nom, Plan: "essai", PlanDemande: T.PAID_PLANS.includes(want) ? want : null, AccesFin: Timestamp.fromMillis(accesFin), Suspendu: false, ProprietaireUid: uid, ProprietaireEmail: req.auth.email, DateCreation: now() }),
      set(`${org$(id)}/Membres/${uid}`, { Email: req.auth.email, Role: "proprietaire", DateAjout: now() }),
      set("Utilisateurs/" + uid, { OrgId: id, Role: "proprietaire", Email: req.auth.email }),
    ]);
    return { orgId: id, accesFin };
  },

  /* ---------- Événements et billets ---------- */
  createEvent(req) {
    const c = ctx(req, "manage");
    const ev = T.sanitizeEventInput(req.data);
    if (!ev.Nom) throw fail("invalid-argument", "Le nom de l'événement est obligatoire.");
    const n = db.count(c.base + "/Evenements");
    if (!T.checkLimit(c.limits.evenements, n, 1).ok) throw fail("resource-exhausted", `Limite de votre plan atteinte : ${c.limits.evenements} événement(s). Supprimez-en un ou passez à un plan supérieur.`);
    const id = newId(), first = n === 0;
    const ops = [set(`${c.base}/Evenements/${id}`, { ...ev, Actif: first, DateCreation: now() })];
    if (first) ops.push(set(`${c.base}/Config/scanner`, { EvenementId: id, Maj: now() }));
    db.apply(ops);
    return { id, actif: first };
  },

  duplicateEvent(req) {
    const c = ctx(req, "manage");
    const eventId = String(req.data?.eventId || "");
    const src = eventId ? db.get(`${c.base}/Evenements/${eventId}`) : null;
    if (!src) throw fail("not-found", "Événement source introuvable.");
    const n = db.count(c.base + "/Evenements");
    if (!T.checkLimit(c.limits.evenements, n, 1).ok) {
      throw fail("resource-exhausted", `Limite de votre plan atteinte : ${c.limits.evenements} événement(s).`);
    }
    const copy = T.duplicateEventPayload(src);
    const id = newId();
    db.apply([set(`${c.base}/Evenements/${id}`, { ...copy, Actif: false, DateCreation: now() })]);
    return { id, nom: copy.Nom };
  },

  createTickets(req) {
    const c = ctx(req, "manage");
    const eventId = String(req.data?.eventId || "");
    const t = T.sanitizeTicketInput(req.data);
    if (t.error) throw fail("invalid-argument", t.error);
    const ev = eventId ? db.get(`${c.base}/Evenements/${eventId}`) : null;
    if (!ev) throw fail("not-found", "Choisissez un événement existant.");
    const all = live(db.list(c.base + "/Billets")).filter(([, b]) => b.Evenement === eventId);
    const cap = Number(ev.Capacite) > 0 ? Number(ev.Capacite) : null;
    if (cap && all.length + t.quantite > cap) throw fail("failed-precondition", `Capacité dépassée : « ${ev.Nom} » accepte ${cap} billets et en compte déjà ${all.length}.`);
    const cat = (ev.Categories || []).find((x) => x.Type === t.type && Number(x.Prix) === t.prix && Number(x.Quota) > 0);
    if (cat) {
      const used = all.filter(([, b]) => b.Type === t.type && b.Prix === t.prix).length;
      if (used + t.quantite > Number(cat.Quota)) throw fail("failed-precondition", `Quota dépassé : la catégorie « ${t.type} » est prévue pour ${cat.Quota} billets et en compte déjà ${used}.`);
    }
    const undo = reserve(c, "billets", t.quantite, c.limits.billets, T.periodKey(c.org, Date.now()));
    try {
      const ids = [], ts = now();
      db.apply(Array.from({ length: t.quantite }, () => {
        const id = newId();
        ids.push(id);
        return set(`${c.base}/Billets/${id}`, { Type: t.type, Prix: t.prix, Evenement: eventId, EvenementNom: ev.Nom || "", Statut: "Valide", QrTelecharge: false, DateCreation: ts, DateValidation: null });
      }));
      return { created: ids.length, ids };
    } catch (e) {
      undo();
      throw e;
    }
  },

  /* ---------- Équipe ---------- */
  addMember(req) {
    const role = String(req.data?.role || "agent");
    if (!["agent", "organisateur"].includes(role)) throw fail("invalid-argument", "Rôle invalide.");
    const c = ctx(req, role === "organisateur" ? "addOrganisateur" : "addAgent");
    const email = String(req.data?.email || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw fail("invalid-argument", "E-mail invalide.");
    if (role === "agent") {
      const n = db.list(c.base + "/Membres").filter(([, m]) => m.Role === "agent").length;
      if (!T.checkLimit(c.limits.agents, n, 1).ok) throw fail("resource-exhausted", `Limite de votre plan atteinte : ${c.limits.agents} agent(s) de contrôle.`);
    }
    let user = findAuthUser(email), created = false;
    if (user) {
      const other = db.get("Utilisateurs/" + user.uid);
      if (other) throw fail("already-exists", other.OrgId === c.orgId ? "Cette personne fait déjà partie de votre équipe." : "Cet e-mail est déjà rattaché à une autre organisation.");
    } else {
      const pwd = String(req.data?.password || "");
      if (pwd.length < 6) throw fail("invalid-argument", "Mot de passe trop faible (6 caractères minimum).");
      user = { uid: createAuthUser(email, pwd) };
      created = true;
    }
    db.apply([
      set(`${c.base}/Membres/${user.uid}`, { Email: email, Role: role, DateAjout: now(), AjoutePar: c.email }),
      set("Utilisateurs/" + user.uid, { OrgId: c.orgId, Role: role, Email: email }),
    ]);
    return { uid: user.uid, created };
  },

  removeMember(req) {
    const c = ctx(req, "addAgent", { needOpen: false });
    const uid = String(req.data?.uid || "");
    const m = uid ? db.get(`${c.base}/Membres/${uid}`) : null;
    if (!m) throw fail("not-found", "Membre introuvable.");
    if (m.Role === "proprietaire") throw fail("failed-precondition", "Le propriétaire ne peut pas être retiré.");
    if (m.Role === "organisateur" && !T.can(c.role, "addOrganisateur")) throw fail("permission-denied", "Seul le propriétaire peut retirer un organisateur.");
    db.apply([del(`${c.base}/Membres/${uid}`), del("Utilisateurs/" + uid), del("_Auth/" + uid)]);
    return { ok: true };
  },

  /* ---------- Abonnement (le règlement se fait hors application) ---------- */
  requestPlan(req) {
    const c = ctx(req, "billing", { needOpen: false });
    const plan = String(req.data?.plan || "");
    if (!T.PAID_PLANS.includes(plan)) throw fail("invalid-argument", "Plan inconnu.");
    db.apply([upd(c.base, { PlanDemande: plan, PlanDemandeDate: now() })]);
    return { ok: true };
  },

  myUsage(req) {
    const c = ctx(req, null, { needOpen: false });
    const t = Date.now();
    return {
      evenements: db.count(c.base + "/Evenements"),
      agents: db.list(c.base + "/Membres").filter(([, m]) => m.Role === "agent").length,
      billets: (db.get(`${c.base}/Usage/${T.periodKey(c.org, t)}`) || {}).billets || 0,
      ia: (db.get(`${c.base}/Usage/${T.monthKey(t)}`) || {}).ia || 0,
    };
  },

  /* ---------- Profil & sécurité du compte ---------- */
  myProfile(req) {
    if (!req.auth) throw fail("unauthenticated", "Connexion requise.");
    const u = db.get("Utilisateurs/" + req.auth.uid);
    const sup = db.get("Superadmins/" + req.auth.uid);
    if (!u && !sup) throw fail("not-found", "Profil introuvable.");
    const t = Date.now();
    if (u) {
      const base = org$(u.OrgId);
      const org = db.get(base);
      const mem = db.get(`${base}/Membres/${req.auth.uid}`);
      const st = org ? T.accessState({ ...org, AccesFin: ms(org.AccesFin) }, t) : null;
      return {
        uid: req.auth.uid,
        email: req.auth.email,
        nom: u.Nom || mem?.Nom || "",
        telephone: u.Telephone || mem?.Telephone || "",
        poste: u.Poste || mem?.Poste || "",
        role: u.Role,
        isSuper: !!sup,
        org: org
          ? {
              id: u.OrgId,
              nom: org.Nom,
              plan: org.Plan,
              planDemande: org.PlanDemande || null,
              accesFin: ms(org.AccesFin),
              suspendu: !!org.Suspendu,
              etat: st.reason,
              joursRestants: st.joursRestants,
              limites: T.limitsOf(org),
              usage: {
                evenements: db.count(base + "/Evenements"),
                agents: db.list(base + "/Membres").filter(([, m]) => m.Role === "agent").length,
                billets: (db.get(`${base}/Usage/${T.periodKey(org, t)}`) || {}).billets || 0,
                ia: (db.get(`${base}/Usage/${T.monthKey(t)}`) || {}).ia || 0,
              },
            }
          : null,
      };
    }
    return {
      uid: req.auth.uid,
      email: req.auth.email,
      nom: sup.Nom || "",
      telephone: sup.Telephone || "",
      poste: sup.Poste || "Super-administrateur plateforme",
      role: "superadmin",
      isSuper: true,
      org: null,
    };
  },

  updateProfile(req) {
    if (!req.auth) throw fail("unauthenticated", "Connexion requise.");
    const u = db.get("Utilisateurs/" + req.auth.uid);
    const sup = db.get("Superadmins/" + req.auth.uid);
    if (!u && !sup) throw fail("not-found", "Profil introuvable.");
    const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
    const nom = clean(req.data?.nom, 80);
    const telephone = clean(req.data?.telephone, 30);
    const poste = clean(req.data?.poste, 80);
    const ops = [];
    let orgNomOut;
    if (u) {
      ops.push(upd("Utilisateurs/" + req.auth.uid, { Nom: nom, Telephone: telephone, Poste: poste }));
      if (db.get(`${org$(u.OrgId)}/Membres/${req.auth.uid}`)) {
        ops.push(upd(`${org$(u.OrgId)}/Membres/${req.auth.uid}`, { Nom: nom, Telephone: telephone, Poste: poste }));
      }
      if (req.data?.orgNom !== undefined) {
        if (u.Role !== "proprietaire") throw fail("permission-denied", "Seul le propriétaire peut renommer l'organisation.");
        const orgNom = clean(req.data.orgNom, 80);
        if (orgNom.length < 2) throw fail("invalid-argument", "Le nom de l'organisation doit contenir au moins 2 caractères.");
        ops.push(upd(org$(u.OrgId), { Nom: orgNom }));
        orgNomOut = orgNom;
      }
    }
    if (sup) {
      ops.push(upd("Superadmins/" + req.auth.uid, { Nom: nom, Telephone: telephone, Poste: poste }));
    }
    db.apply(ops);
    return { ok: true, nom, telephone, poste, orgNom: orgNomOut };
  },

  changePassword(req) {
    if (!req.auth) throw fail("unauthenticated", "Connexion requise.");
    const cur = String(req.data?.currentPassword || "");
    const next = String(req.data?.newPassword || "");
    if (!cur) throw fail("invalid-argument", "Indiquez votre mot de passe actuel.");
    if (!verifyAuthPassword(req.auth.uid, cur)) throw fail("permission-denied", "Mot de passe actuel incorrect.");
    if (next.length < 6) throw fail("invalid-argument", "Le nouveau mot de passe doit contenir au moins 6 caractères.");
    setAuthPassword(req.auth.uid, next);
    return { ok: true };
  },

  /* ---------- Assistant IA (simulé localement, sans appel externe) ---------- */
  aiEventDraft(req) {
    const c = ctx(req, "manage");
    const description = String(req.data?.description || "").trim();
    if (description.length < 10) throw fail("invalid-argument", "Décrivez votre événement en une ou deux phrases.");
    const undo = reserve(c, "ia", 1, c.limits.ia, T.monthKey(Date.now()));
    try {
      const draft = sanitizeDraft(mockDraft(description));
      if (!draft.nom) throw fail("unavailable", "L'assistant n'a pas trouvé de nom d'événement. Reformulez.");
      return { draft };
    } catch (e) { undo(); throw e; }
  },

  aiEventInsights(req) {
    const c = ctx(req, "manage");
    const eventId = String(req.data?.eventId || "");
    if (!eventId) throw fail("invalid-argument", "Événement manquant.");
    const ev = db.get(`${c.base}/Evenements/${eventId}`);
    if (!ev) throw fail("not-found", "Événement introuvable.");
    const tickets = db.list(c.base + "/Billets").map(([, b]) => b).filter((b) => b.Evenement === eventId);
    const stats = computeStats(ev, tickets);
    if (!stats.billets.total) throw fail("failed-precondition", "Cet événement n'a pas encore de billets à analyser.");
    const undo = reserve(c, "ia", 1, c.limits.ia, T.monthKey(Date.now()));
    try { return { stats: stats.billets, insights: sanitizeInsights(mockInsights(stats)) }; } catch (e) { undo(); throw e; }
  },

  /* ---------- Console super-admin ---------- */
  superOverview(req) {
    requireSuper(req);
    const t = Date.now();
    const orgs = db.list("Organisations").sort((a, b) => ms(b[1].DateCreation) - ms(a[1].DateCreation)).map(([p, o]) => {
      const st = T.accessState({ ...o, AccesFin: ms(o.AccesFin) }, t);
      return {
        id: p.split("/")[1], nom: o.Nom, plan: o.Plan, planDemande: o.PlanDemande || null, suspendu: !!o.Suspendu,
        proprietaire: o.ProprietaireEmail || "", creeLe: ms(o.DateCreation), accesFin: ms(o.AccesFin), etat: st.reason, joursRestants: st.joursRestants,
        limites: T.limitsOf(o), limitesPerso: o.LimitesPerso || {},
        evenements: db.count(p + "/Evenements"), billets: db.count(p + "/Billets"), membres: db.count(p + "/Membres"),
      };
    });
    return { orgs, plans: T.PLANS };
  },

  superUpdateOrg(req) {
    requireSuper(req);
    const orgId = String(req.data?.orgId || "");
    const o = orgId ? db.get(org$(orgId)) : null;
    if (!o) throw fail("not-found", "Organisation introuvable.");
    const r = T.applySuperOp({ ...o, AccesFin: ms(o.AccesFin) }, req.data, Date.now());
    if (r.error) throw fail("invalid-argument", r.error);
    const s = { ...r.set };
    if (s.AccesFin !== undefined) s.AccesFin = Timestamp.fromMillis(s.AccesFin);
    db.apply([upd(org$(orgId), s)]);
    return { ok: true };
  },
};

/** Équivalent d'un appel de fonction distante : renvoie `{ data }` après un court délai. */
export const callable = (name) => async (data) => {
  const fn = FUNCS[name];
  if (!fn) throw fail("not-found", "Fonction inconnue : " + name);
  await new Promise((r) => setTimeout(r, 120 + Math.random() * 160));
  const u = currentUser();
  return { data: fn({ data: data || {}, auth: u }) };
};

/* ---------- Assistant IA simulé ---------- */
const MOIS = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];
const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function mockDraft(text) {
  const t = text.replace(/\s+/g, " ").trim();
  let date = "";
  const dm = plain(t).match(/(\d{1,2})(?:er)?\s+(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)(?:\s+(\d{4}))?/);
  if (dm) {
    const today = new Date(), mo = MOIS.indexOf(dm[2]), d = Number(dm[1]);
    let y = dm[3] ? Number(dm[3]) : today.getFullYear();
    if (!dm[3] && new Date(y, mo, d) < new Date(today.getFullYear(), today.getMonth(), today.getDate())) y++;
    date = `${y}-${String(mo + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  const nameM = t.match(/^(.+?)(?:\s+(?:au|aux|à|a|le|la|dans|en|du|pour)\s|[,.]|$)/i);
  const nom = (nameM ? nameM[1] : t.split(" ").slice(0, 4).join(" ")).replace(/^(organiser|organise|un|une|le|la)\s+/i, "");
  const lieuM = t.match(/\b(?:au|aux|à la|à l'|à|dans le|dans la|dans l')\s+([^,.]+?)(?=\s+(?:le|du|vers|avec|environ|pour|prévu)\b|[,.]|$)/i);
  const capM = t.match(/(\d[\d\s]{1,6})\s*(?:personnes|places|participants|invités|invites|spectateurs|billets)/i);
  const capacite = capM ? Number(capM[1].replace(/\s/g, "")) : null;
  const vip = /vip|prestige|premium/i.test(t);
  const cats = vip
    ? [{ type: "Standard", prix: 15000, quota: capacite ? Math.round(capacite * 0.8) : null }, { type: "VIP", prix: 50000, quota: capacite ? capacite - Math.round(capacite * 0.8) : null }]
    : [{ type: "Standard", prix: 10000, quota: null }];
  return { nom: nom.charAt(0).toUpperCase() + nom.slice(1), date, lieu: lieuM ? lieuM[1] : "", description: t.slice(0, 300), capacite, categories: cats };
}

function mockInsights(s) {
  const b = s.billets, f = (n) => new Intl.NumberFormat("fr-FR").format(n);
  const best = [...s.parCategorie].sort((x, y) => y.crees * y.prix - x.crees * x.prix)[0];
  const points = [`${f(b.valables)} billets valables sur ${f(b.total)} créés (${b.annules} annulé(s)).`, `${f(b.entres)} entrées enregistrées : taux d'entrée de ${b.tauxEntreePct} %.`, `Recettes cumulées : ${f(b.recettesAr)} Ar.`];
  if (b.tauxRemplissagePct !== null) points.push(`Capacité remplie à ${b.tauxRemplissagePct} %.`);
  const reco = [];
  if (b.valables - b.telecharges > 0) reco.push(`Téléchargez les PDF des ${f(b.valables - b.telecharges)} billets pas encore imprimés.`);
  if (b.tauxRemplissagePct !== null && b.tauxRemplissagePct < 60) reco.push("Les ventes sont sous les 60 % de la capacité : relancez la communication ou proposez un tarif de dernière minute.");
  if (best) reco.push(`La catégorie « ${best.type} » rapporte le plus (${f(best.crees * best.prix)} Ar) : mettez-la en avant.`);
  reco.push("Ajoutez un agent de contrôle par entrée pour éviter la file à l'ouverture des portes.");
  return {
    resume: `${s.evenement.nom || "Cet événement"} compte ${f(b.valables)} billets valables pour ${f(b.recettesAr)} Ar de recettes. ${b.entres ? `${b.tauxEntreePct} % des porteurs sont déjà entrés.` : "Aucune entrée n'est encore enregistrée."} (Analyse générée localement à partir de vos chiffres.)`,
    points,
    recommandations: reco,
  };
}
