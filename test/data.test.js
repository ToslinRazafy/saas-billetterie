import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PLANS } from "../public/js/plans.js";

const readJson = async (name) =>
  JSON.parse(await readFile(new URL(`../public/data/${name}`, import.meta.url), "utf8"));

test("plans.json est identique à plans.js (source de vérité partagée)", async () => {
  assert.deepEqual(await readJson("plans.json"), PLANS);
});

test("seed.json : mock data complètes, cohérentes et référencées", async () => {
  const data = await readJson("seed.json");
  assert.equal(data.version, 1);
  assert.ok(Array.isArray(data.organisations));
  assert.ok(data.organisations.length >= 5, "il faut au moins les 5 organisations de démonstration");

  const emails = new Set();
  const orgNames = new Set();
  for (const org of data.organisations) {
    assert.ok(org.nom, "nom d'organisation manquant");
    assert.equal(orgNames.has(org.nom), false, `organisation en double : ${org.nom}`);
    orgNames.add(org.nom);
    assert.ok(PLANS[org.plan], `plan inconnu (${org.plan}) pour ${org.nom}`);
    assert.ok(org.proprietaire?.email, `propriétaire manquant pour ${org.nom}`);
    emails.add(org.proprietaire.email);
    for (const m of org.equipe || []) {
      assert.ok(m.email && ["agent", "organisateur"].includes(m.role), `membre invalide dans ${org.nom}`);
      emails.add(m.email);
    }

    const eventKeys = new Set();
    for (const ev of org.evenements || []) {
      assert.ok(ev.cle && ev.nom && ev.lieu, `événement incomplet dans ${org.nom}`);
      assert.equal(eventKeys.has(ev.cle), false, `clé d'événement en double : ${ev.cle}`);
      eventKeys.add(ev.cle);
      const categories = new Set();
      for (const c of ev.categories || []) {
        assert.ok(c.type, `catégorie sans type dans ${ev.nom}`);
        assert.ok(Number.isFinite(c.prix) && c.prix >= 0, `prix invalide dans ${ev.nom}`);
        assert.equal(categories.has(c.type), false, `catégorie en double dans ${ev.nom}`);
        categories.add(c.type);
      }
      for (const b of ev.billets || []) {
        assert.ok(categories.has(b.categorie), `lot ${b.categorie} sans catégorie dans ${ev.nom}`);
        assert.ok(Number.isInteger(b.quantite) && b.quantite >= 0, `quantité invalide dans ${ev.nom}`);
      }
      for (const m of ev.modeles || []) {
        assert.ok(categories.has(m.type), `modèle ${m.type} sans catégorie dans ${ev.nom}`);
      }
    }
    for (const dl of org.telechargements || []) {
      assert.ok(eventKeys.has(dl.evenementCle), `téléchargement ${dl.cle} lié à un événement inconnu`);
    }
  }

  for (const scope of ["admin", "scanner", "super"]) {
    assert.ok(Array.isArray(data.comptesDemo?.[scope]), `comptes de démo ${scope} manquants`);
    for (const a of data.comptesDemo[scope]) {
      assert.match(a.email, /^[^@\s]+@[^@\s]+\.[^@\s]+$/);
      assert.ok(a.motDePasse && a.libelle, `compte de démo incomplet : ${a.email}`);
    }
  }
  // Chaque compte proposé dans la boîte « admin » doit exister dans une organisation.
  for (const a of data.comptesDemo.admin) {
    assert.ok(emails.has(a.email), `compte admin de démo sans organisation : ${a.email}`);
  }
  for (const s of data.superadmins || []) assert.match(s.email, /@/);
});
