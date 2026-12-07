// Tests du backend local : node --test test/
import test from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  get length() { return store.size; },
  key: (i) => [...store.keys()][i],
};
globalThis.addEventListener = () => {};
// Object.keys(localStorage) doit lister les clés comme dans un navigateur
globalThis.localStorage = new Proxy(globalThis.localStorage, { ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });

const B = await import("../public/js/backend.js");
await B.ready;
const { getAuth, signInWithEmailAndPassword, signOut, createUserWithEmailAndPassword, callable, getDb, collection, doc, query, where, orderBy, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, runTransaction, onSnapshot } = B;
const auth = getAuth("admin");
const login = (e, p = "demo123") => signInWithEmailAndPassword(auth, e, p);
const db = getDb();
const me = async () => (await getDoc(doc(db, "Utilisateurs", auth.currentUser.uid))).data();

test("connexion : mauvais mot de passe refusé, bon mot de passe accepté", async () => {
  await assert.rejects(login("demo@billetterie.mg", "xxx"), { code: "auth/invalid-credential" });
  await login("demo@billetterie.mg");
  assert.equal(auth.currentUser.email, "demo@billetterie.mg");
});

test("règles : un client ne peut pas créer d'événement ni de billet directement", async () => {
  await login("demo@billetterie.mg");
  const { OrgId } = await me();
  await assert.rejects(setDoc(doc(db, "Organisations", OrgId, "Billets", "x"), { Statut: "Valide" }), { code: "permission-denied" });
  await assert.rejects(updateDoc(doc(db, "Organisations", OrgId), { Plan: "business" }), { code: "permission-denied" });
});

test("createEvent + createTickets : capacité, quota et limites respectés", async () => {
  await login("demo@billetterie.mg");
  const { OrgId } = await me();
  const ev = (await callable("createEvent")({ Nom: "Test", Capacite: 10, Categories: [{ Type: "A", Prix: 1000, Quota: 6 }] })).data;
  assert.ok(ev.id);
  const r = await callable("createTickets")({ eventId: ev.id, type: "A", prix: 1000, quantite: 6 });
  assert.equal(r.data.created, 6);
  await assert.rejects(callable("createTickets")({ eventId: ev.id, type: "A", prix: 1000, quantite: 1 }), { code: "failed-precondition" }); // quota
  await assert.rejects(callable("createTickets")({ eventId: ev.id, type: "B", prix: 500, quantite: 5 }), { code: "failed-precondition" }); // capacité
  const q = await getDocs(query(collection(db, "Organisations", OrgId, "Billets"), where("Evenement", "==", ev.id), orderBy("DateCreation", "desc")));
  assert.equal(q.size, 6);
});

test("scanner : seule la validation d'un billet VALIDE de l'événement actif passe, une seule fois", async () => {
  await login("demo@billetterie.mg");
  const { OrgId } = await me();
  const act = await getDocs(query(collection(db, "Organisations", OrgId, "Evenements"), where("Actif", "==", true)));
  const evId = act.docs[0].id;
  const [t] = (await getDocs(query(collection(db, "Organisations", OrgId, "Billets"), where("Evenement", "==", evId), where("Statut", "==", "Valide")))).docs;
  const [other] = (await getDocs(query(collection(db, "Organisations", OrgId, "Billets"), where("Evenement", "!=", evId), where("Statut", "==", "Valide")))).docs;
  await signOut(auth);
  await login("agent@billetterie.mg");
  const validate = (id) => runTransaction(db, async (tx) => {
    const ref = doc(db, "Organisations", OrgId, "Billets", id);
    const s = await tx.get(ref);
    if (s.data().Statut !== "Valide") throw new Error("Ce billet a déjà été utilisé.");
    tx.update(ref, { Statut: "Utilisé", DateValidation: B.serverTimestamp(), ValidePar: auth.currentUser.email });
  });
  await assert.rejects(validate(other.id), { code: "permission-denied" }); // autre événement
  await validate(t.id);
  await assert.rejects(validate(t.id), /déjà été utilisé/);
  const after = (await getDoc(doc(db, "Organisations", OrgId, "Billets", t.id))).data();
  assert.equal(after.Statut, "Utilisé");
  assert.equal(after.ValidePar, "agent@billetterie.mg");
  assert.ok(after.DateValidation.toMillis() > 0);
  // un agent ne peut ni annuler ni supprimer
  await assert.rejects(deleteDoc(doc(db, "Organisations", OrgId, "Billets", t.id)), { code: "permission-denied" });
  await assert.rejects(callable("createEvent")({ Nom: "X" }), { code: "permission-denied" });
});

test("essai expiré : lecture seule", async () => {
  await signOut(auth);
  await login("soa@billetterie.mg");
  await assert.rejects(callable("createEvent")({ Nom: "Nouveau" }), { code: "failed-precondition" });
  const { OrgId } = await me();
  const evs = await getDocs(collection(db, "Organisations", OrgId, "Evenements"));
  await assert.rejects(updateDoc(evs.docs[0].ref, { Nom: "Modifié" }), { code: "permission-denied" });
});

test("équipe : ajout / retrait d'un agent, limite du plan Essai (2 agents)", async () => {
  await signOut(auth);
  await login("jazz@billetterie.mg");
  await callable("addMember")({ email: "a1@x.mg", password: "secret1", role: "agent" });
  await callable("addMember")({ email: "a2@x.mg", password: "secret1", role: "agent" });
  await assert.rejects(callable("addMember")({ email: "a3@x.mg", password: "secret1", role: "agent" }), { code: "resource-exhausted" });
  await assert.rejects(callable("addMember")({ email: "a1@x.mg", role: "agent" }), { code: "resource-exhausted" });
  const team = await getDocs(collection(db, "Organisations", (await me()).OrgId, "Membres"));
  const a1 = team.docs.find((d) => d.data().Email === "a1@x.mg");
  await callable("removeMember")({ uid: a1.id });
  await assert.rejects(login("a1@x.mg", "secret1"), { code: "auth/invalid-credential" });
});

test("inscription : nouvelle organisation en essai de 14 jours", async () => {
  await signOut(auth);
  await createUserWithEmailAndPassword(auth, "nouveau@x.mg", "motdepasse");
  const r = await callable("registerOrganisation")({ nom: "Ma boîte", planSouhaite: "pro" });
  assert.ok(r.data.orgId);
  const o = (await getDoc(doc(db, "Organisations", r.data.orgId))).data();
  assert.equal(o.Plan, "essai");
  assert.equal(o.PlanDemande, "pro");
  const jours = Math.round((o.AccesFin.toMillis() - Date.now()) / 86400e3);
  assert.equal(jours, 14);
  await assert.rejects(createUserWithEmailAndPassword(auth, "nouveau@x.mg", "motdepasse"), { code: "auth/email-already-in-use" });
});

test("limite du plan Essai : 200 billets maximum, refus clair au-delà", async () => {
  await signOut(auth);
  await login("nouveau@x.mg", "motdepasse");
  const ev = (await callable("createEvent")({ Nom: "Gros événement" })).data;
  await callable("createTickets")({ eventId: ev.id, type: "Standard", prix: 1000, quantite: 150 });
  await assert.rejects(callable("createTickets")({ eventId: ev.id, type: "Standard", prix: 1000, quantite: 100 }), /Limite de votre plan atteinte : 200/);
  assert.equal((await callable("myUsage")({})).data.billets, 150); // la réservation refusée n'est pas comptée
  await callable("createTickets")({ eventId: ev.id, type: "Standard", prix: 1000, quantite: 50 });
});

test("super-admin : vue d'ensemble, activation d'un plan, suspension", async () => {
  await signOut(auth);
  await assert.rejects(callable("superOverview")({}), { code: "unauthenticated" });
  await login("jazz@billetterie.mg");
  await assert.rejects(callable("superOverview")({}), { code: "permission-denied" });
  await signOut(auth);
  await login("super@billetterie.mg", "super123");
  const { orgs } = (await callable("superOverview")({})).data;
  assert.ok(orgs.length >= 6);
  const soa = orgs.find((o) => o.nom === "Collectif Soa");
  assert.equal(soa.etat, "essai_expire");
  await callable("superUpdateOrg")({ orgId: soa.id, op: "activer", plan: "pro", mois: 2 });
  const after = (await callable("superOverview")({})).data.orgs.find((o) => o.id === soa.id);
  assert.equal(after.plan, "pro");
  assert.equal(after.etat, "ok");
  await callable("superUpdateOrg")({ orgId: soa.id, op: "suspendre" });
  assert.equal((await callable("superOverview")({})).data.orgs.find((o) => o.id === soa.id).etat, "suspendu");
});

test("IA simulée : brouillon d'événement et analyse, avec quota décompté", async () => {
  await signOut(auth);
  await login("demo@billetterie.mg");
  const d = (await callable("aiEventDraft")({ description: "Concert de Noël au Palais des sports de Mahamasina le 24 décembre, environ 800 personnes, des places standard et des places VIP." })).data.draft;
  assert.equal(d.nom, "Concert de Noël");
  assert.equal(d.lieu, "Palais des sports de Mahamasina");
  assert.equal(d.capacite, 800);
  assert.match(d.date, /^\d{4}-12-24$/);
  assert.deepEqual(d.categories.map((c) => c.type), ["Standard", "VIP"]);
  const { OrgId } = await me();
  const evId = (await getDocs(query(collection(db, "Organisations", OrgId, "Evenements"), where("Actif", "==", true)))).docs[0].id;
  const r = (await callable("aiEventInsights")({ eventId: evId })).data;
  assert.ok(r.insights.points.length >= 2);
  assert.equal((await callable("myUsage")({})).data.ia, 5);
});

test("écoute en direct et réinitialisation de la démo", async () => {
  await signOut(auth);
  await login("demo@billetterie.mg");
  const { OrgId } = await me();
  const seen = [];
  const un = onSnapshot(collection(db, "Organisations", OrgId, "Modeles"), (s) => seen.push(s.size));
  await new Promise((r) => setTimeout(r, 20));
  await setDoc(doc(db, "Organisations", OrgId, "Modeles", "m1"), { Type: "Z", Prix: 1, Image: "x" });
  await new Promise((r) => setTimeout(r, 20));
  un();
  assert.equal(seen.at(-1), seen[0] + 1);
  await B.resetDemo();
  await assert.rejects(login("a1@x.mg", "secret1"));
  await login("demo@billetterie.mg");
});
