/**
 * Base de données locale : tout est stocké dans le localStorage du navigateur.
 * - Documents organisés en collections/sous-collections (chemin "Organisations/xx/Billets/yy").
 * - Écoute en direct (onSnapshot), lots d'écritures, transactions, tris et filtres.
 * - Synchronisation entre onglets (l'admin et le scanner voient les changements en direct).
 * - Règles de sécurité appliquées aux écritures faites depuis l'interface (voir `check`).
 * - Authentification locale : comptes e-mail / mot de passe, une session par application
 *   (admin, scanner, super) pour pouvoir être connecté à plusieurs en même temps.
 * Aucun serveur, aucun réseau : c'est une démonstration (les mots de passe ne sont pas chiffrés).
 */
const KEY = "tb_db_v1";
const SKEY = "tb_session_";
export const DB_KEY = KEY;

/* ---------- Horodatages ---------- */
export class Timestamp {
  constructor(ms) { this.ms = ms; }
  static now() { return new Timestamp(Date.now()); }
  static fromMillis(ms) { return new Timestamp(ms); }
  toMillis() { return this.ms; }
  toDate() { return new Date(this.ms); }
  get seconds() { return Math.floor(this.ms / 1000); }
  toJSON() { return { __ts: this.ms }; }
}
const SERVER_TS = { __server: true };
export const serverTimestamp = () => SERVER_TS;
const revive = (_k, v) => (v && typeof v === "object" && "__ts" in v ? new Timestamp(v.__ts) : v);
const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v), revive));
const resolve = (v) => {
  if (v === SERVER_TS) return Timestamp.now();
  if (Array.isArray(v)) return v.map(resolve);
  if (v && typeof v === "object" && !(v instanceof Timestamp)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolve(x)]));
  return v;
};

export function fail(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

/* ---------- Stockage ---------- */
let docs = null, raw = null;
const listeners = new Set();

function load() {
  const s = localStorage.getItem(KEY);
  if (docs && s === raw) return;
  raw = s;
  docs = s ? JSON.parse(s, revive) : {};
}
function persist() {
  try {
    raw = JSON.stringify(docs);
    localStorage.setItem(KEY, raw);
  } catch {
    raw = null;
    load(); // annule : on revient à l'état enregistré
    throw fail("resource-exhausted", "Le stockage du navigateur est plein (environ 5 Mo). Supprimez des modèles ou des billets, ou réinitialisez la démonstration.");
  }
}
export const isEmpty = () => (load(), Object.keys(docs).length === 0);
export function resetAll() {
  localStorage.removeItem(KEY);
  Object.keys(localStorage).filter((k) => k.startsWith(SKEY)).forEach((k) => localStorage.removeItem(k));
  docs = raw = null;
}

const newIdChars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export function newId() {
  const a = new Uint32Array(20);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => newIdChars[n % 62]).join("");
}

/* ---------- Règles de sécurité (écritures venant de l'interface) ---------- */
const orgOpen = (org) => {
  const o = docs["Organisations/" + org];
  return !!o && o.Suspendu !== true && (o.AccesFin?.toMillis?.() || 0) > Date.now();
};
function check(op, path, before, after) {
  const deny = (m) => { throw fail("permission-denied", m || "Opération refusée par les règles de sécurité."); };
  const me = currentUser();
  if (!me) deny("Connexion requise.");
  const s = path.split("/");
  if (s[0] !== "Organisations" || s.length < 4) deny(); // comptes, organisations : réservés à l'API interne
  const [, org, coll] = s;
  const role = docs[`Organisations/${org}/Membres/${me.uid}`]?.Role;
  if (!role) deny("Ce compte n'appartient pas à cette organisation.");
  const manager = role === "proprietaire" || role === "organisateur";
  const open = orgOpen(org);
  if (["Config", "Modeles", "Telechargements"].includes(coll)) return manager && open ? null : deny();
  if (coll === "Evenements") return op !== "create" && manager && open ? null : deny();
  if (coll === "Billets") {
    if (op === "create") deny();
    if (op === "delete") return manager && open ? null : deny();
    if (manager && open && (before?.Evenement ?? null) === (after?.Evenement ?? null)) return null;
    const active = docs[`Organisations/${org}/Config/scanner`]?.EvenementId;
    const keys = Object.keys(after || {}).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before?.[k]));
    const scan = open && before?.Statut === "Valide" && after?.Statut === "Utilisé" && before.Evenement && before.Evenement === active &&
      keys.every((k) => ["Statut", "DateValidation", "ValidePar"].includes(k));
    return scan ? null : deny();
  }
  deny();
}

/** Applique une liste d'opérations de façon atomique. internal = appel de l'API interne (pas de règles). */
export function applyOps(ops, { internal = false } = {}) {
  load();
  const next = { ...docs };
  for (const o of ops) {
    const before = next[o.path];
    let after;
    if (o.op === "delete") after = undefined;
    else if (o.op === "update") {
      if (!before) throw fail("not-found", "Document introuvable : " + o.path);
      after = { ...before, ...resolve(o.data) };
    } else after = o.merge && before ? { ...before, ...resolve(o.data) } : resolve(o.data);
    if (!internal) {
      docs = next;
      try { check(o.op === "set" ? (before ? "update" : "create") : o.op, o.path, before, after); }
      finally { docs = null; load(); }
    }
    if (after === undefined) delete next[o.path];
    else next[o.path] = after;
  }
  docs = next;
  persist();
  notify();
}

/* ---------- Références, requêtes, instantanés ---------- */
export const getDb = () => ({ type: "db" });
const segsOf = (a) => a.flatMap((x) => String(x).split("/")).filter(Boolean);
export function collection(_db, ...segs) {
  return { type: "col", path: segsOf(segs).join("/"), filters: [], orders: [], lim: null };
}
export function doc(a, ...segs) {
  if (a && a.type === "col") return docRef(a.path + "/" + newId());
  return docRef(segsOf(segs).join("/"));
}
const docRef = (path) => ({ type: "doc", path, id: path.split("/").pop() });
export const where = (field, op, value) => ({ k: "where", field, op, value });
export const orderBy = (field, dir = "asc") => ({ k: "order", field, dir });
export const limit = (n) => ({ k: "limit", n });
export function query(col, ...cs) {
  const q = { ...col, filters: [...col.filters], orders: [...col.orders] };
  for (const c of cs) {
    if (c.k === "where") q.filters.push(c);
    else if (c.k === "order") q.orders.push(c);
    else q.lim = c.n;
  }
  return q;
}

const val = (v) => (v && v.toMillis ? v.toMillis() : v);
const cmp = (a, b) => (a === b ? 0 : a === null || a === undefined ? -1 : b === null || b === undefined ? 1 : a < b ? -1 : 1);
const matchF = (d, { field, op, value }) => {
  const x = val(d[field]), y = val(value);
  switch (op) {
    case "==": return (x ?? null) === (y ?? null);
    case "!=": return (x ?? null) !== (y ?? null);
    case "<": return x < y;
    case "<=": return x <= y;
    case ">": return x > y;
    case ">=": return x >= y;
    case "in": return value.includes(x);
    case "array-contains": return Array.isArray(x) && x.includes(y);
    default: return false;
  }
};
const docSnap = (path, d) => ({
  id: path.split("/").pop(),
  ref: docRef(path),
  exists: () => d !== undefined,
  data: () => clone(d),
});
function runQuery(q) {
  load();
  const pre = q.path + "/";
  let rows = [];
  for (const p in docs) if (p.startsWith(pre) && p.indexOf("/", pre.length) < 0) rows.push([p, docs[p]]);
  for (const f of q.filters) rows = rows.filter(([, d]) => matchF(d, f));
  for (const o of [...q.orders].reverse()) rows.sort((a, b) => cmp(val(a[1][o.field]), val(b[1][o.field])) * (o.dir === "desc" ? -1 : 1));
  if (q.lim) rows = rows.slice(0, q.lim);
  return rows;
}
function snapshotOf(ref) {
  if (ref.type === "doc") return (load(), docSnap(ref.path, docs[ref.path]));
  const ds = runQuery(ref).map(([p, d]) => docSnap(p, d));
  return { docs: ds, empty: ds.length === 0, size: ds.length, forEach: (f) => ds.forEach(f) };
}
const signature = (ref) => {
  if (ref.type === "doc") return JSON.stringify(docs[ref.path] ?? null);
  return JSON.stringify(runQuery(ref));
};

export const getDoc = async (ref) => snapshotOf(ref);
export const getDocs = async (q) => snapshotOf(q);

/* ---------- Écoute en direct ---------- */
export function onSnapshot(ref, next, onError) {
  const l = { ref, next, onError, sig: null, on: true };
  listeners.add(l);
  setTimeout(() => fire(l, true), 0);
  return () => { l.on = false; listeners.delete(l); };
}
function fire(l, first) {
  if (!l.on) return;
  try {
    load();
    const sig = signature(l.ref);
    if (!first && sig === l.sig) return;
    l.sig = sig;
    l.next(snapshotOf(l.ref));
  } catch (e) {
    l.onError ? l.onError(e) : console.error(e);
  }
}
let pending = false;
function notify() {
  if (pending) return;
  pending = true;
  setTimeout(() => {
    pending = false;
    [...listeners].forEach((l) => fire(l, false));
    emitAuth();
  }, 0);
}

/* ---------- Écritures ---------- */
export const setDoc = async (ref, data, opts = {}) => applyOps([{ op: "set", path: ref.path, data, merge: !!opts.merge }]);
export const updateDoc = async (ref, data) => applyOps([{ op: "update", path: ref.path, data }]);
export const deleteDoc = async (ref) => applyOps([{ op: "delete", path: ref.path }]);
export function writeBatch() {
  const ops = [];
  const b = {
    set: (ref, data, opts = {}) => (ops.push({ op: "set", path: ref.path, data, merge: !!opts.merge }), b),
    update: (ref, data) => (ops.push({ op: "update", path: ref.path, data }), b),
    delete: (ref) => (ops.push({ op: "delete", path: ref.path }), b),
    commit: async () => applyOps(ops),
  };
  return b;
}
/** Transaction : si un document lu a changé (autre onglet) avant la validation, on recommence. */
export async function runTransaction(_db, fn) {
  for (let attempt = 0; attempt < 4; attempt++) {
    load();
    const reads = new Map(), ops = [];
    const tx = {
      get: async (ref) => (reads.set(ref.path, JSON.stringify(docs[ref.path] ?? null)), docSnap(ref.path, docs[ref.path])),
      set: (ref, data) => (ops.push({ op: "set", path: ref.path, data }), tx),
      update: (ref, data) => (ops.push({ op: "update", path: ref.path, data }), tx),
      delete: (ref) => (ops.push({ op: "delete", path: ref.path }), tx),
    };
    const result = await fn(tx);
    load();
    if ([...reads].every(([p, s]) => s === JSON.stringify(docs[p] ?? null))) {
      applyOps(ops);
      return result;
    }
  }
  throw fail("aborted", "Trop de modifications simultanées : réessayez.");
}

/* ---------- API interne (utilisée par api.js et seed.js, sans règles de sécurité) ---------- */
export const raw_ = {
  get: (p) => (load(), clone(docs[p])),
  list: (colPath) => runQuery({ path: colPath, filters: [], orders: [] }).map(([p, d]) => [p, clone(d)]),
  count: (colPath, filter) => runQuery({ path: colPath, filters: filter || [], orders: [] }).length,
  apply: (ops) => applyOps(ops, { internal: true }),
};

/* ---------- Authentification locale ---------- */
let SCOPE = "admin";
const hash = (s) => { // empreinte simple (démonstration) : cyrb53
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
};
export const findAuthUser = (email) => {
  load();
  const e = String(email || "").trim().toLowerCase();
  const p = Object.keys(docs).find((k) => k.startsWith("_Auth/") && docs[k].Email === e);
  return p ? { uid: p.slice(6), ...docs[p] } : null;
};
export function createAuthUser(email, password) {
  const e = String(email || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw fail("auth/invalid-email", "Adresse e-mail invalide.");
  if (String(password || "").length < 6) throw fail("auth/weak-password", "Mot de passe trop faible (6 caractères minimum).");
  if (findAuthUser(e)) throw fail("auth/email-already-in-use", "Cet e-mail a déjà un compte.");
  const uid = newId();
  applyOps([{ op: "set", path: "_Auth/" + uid, data: { Email: e, Hash: hash(password) } }], { internal: true });
  return uid;
}
export const deleteAuthUser = (uid) => applyOps([{ op: "delete", path: "_Auth/" + uid }], { internal: true });
export function verifyAuthPassword(uid, password) {
  load();
  const u = docs["_Auth/" + uid];
  return !!u && u.Hash === hash(String(password ?? ""));
}
export function setAuthPassword(uid, newPassword) {
  load();
  if (!docs["_Auth/" + uid]) throw fail("not-found", "Compte d'authentification introuvable.");
  const pwd = String(newPassword || "");
  if (pwd.length < 6) throw fail("auth/weak-password", "Mot de passe trop faible (6 caractères minimum).");
  applyOps([{ op: "update", path: "_Auth/" + uid, data: { Hash: hash(pwd) } }], { internal: true });
}

const authObj = {};
Object.defineProperty(authObj, "currentUser", { get: () => currentUser() });
export function currentUser() {
  load();
  const uid = localStorage.getItem(SKEY + SCOPE);
  const u = uid && docs["_Auth/" + uid];
  return u ? { uid, email: u.Email } : null;
}
export const getAuth = (scope) => (scope && (SCOPE = scope), authObj);
const authL = new Set();
let lastUid;
function emitAuth() {
  const u = currentUser();
  if ((u?.uid ?? null) === lastUid) return;
  lastUid = u?.uid ?? null;
  authL.forEach((cb) => cb(u));
}
export function onAuthStateChanged(_a, cb) {
  authL.add(cb);
  setTimeout(() => { lastUid = currentUser()?.uid ?? null; cb(currentUser()); }, 0);
  return () => authL.delete(cb);
}
export async function signInWithEmailAndPassword(_a, email, password) {
  const u = findAuthUser(email);
  if (!u || u.Hash !== hash(String(password ?? ""))) throw fail("auth/invalid-credential", "E-mail ou mot de passe incorrect.");
  localStorage.setItem(SKEY + SCOPE, u.uid);
  emitAuth();
  return { user: { uid: u.uid, email: u.Email } };
}
export async function createUserWithEmailAndPassword(_a, email, password) {
  const uid = createAuthUser(email, password);
  localStorage.setItem(SKEY + SCOPE, uid);
  emitAuth();
  return { user: { uid, email: String(email).trim().toLowerCase() } };
}
export async function signOut() {
  localStorage.removeItem(SKEY + SCOPE);
  emitAuth();
}

/* Synchronisation entre onglets */
addEventListener("storage", (e) => {
  if (e.key === KEY) { load(); notify(); }
  else if (e.key && e.key.startsWith(SKEY)) emitAuth();
});
