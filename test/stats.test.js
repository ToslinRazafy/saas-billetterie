import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeDraft, computeStats, sanitizeInsights, buildIcsEvent, duplicateEventPayload } from "../js/logic.js";

test("sanitizeDraft : valide, borne et dédoublonne", () => {
  const d = sanitizeDraft({
    nom: "  Concert   de Noël ",
    date: "pas une date",
    lieu: "x".repeat(200),
    capacite: "500",
    categories: [
      { type: "Standard", prix: "15000.4", quota: 400 },
      { type: "standard", prix: 1 },
      { type: "VIP", prix: -5, quota: 0 },
      { type: "", prix: 10 },
      null,
    ],
  });
  assert.equal(d.nom, "Concert de Noël");
  assert.equal(d.date, "");
  assert.equal(d.lieu.length, 80);
  assert.equal(d.capacite, 500);
  assert.deepEqual(d.categories, [
    { type: "Standard", prix: 15000, quota: 400 },
    { type: "VIP", prix: 0, quota: null },
  ]);
  assert.deepEqual(sanitizeDraft(null).categories, []);
  assert.equal(sanitizeDraft({ date: "2026-12-24" }).date, "2026-12-24");
});


test("computeStats : comptes, taux, recettes, heures, annulés exclus", () => {
  const ms = (iso) => ({ toMillis: () => Date.parse(iso) });
  const tickets = [
    { Type: "Standard", Prix: 10000, Statut: "Utilisé", QrTelecharge: true, DateValidation: ms("2026-12-24T15:30:00Z"), ValidePar: "a@x.mg" },
    { Type: "Standard", Prix: 10000, Statut: "Valide", QrTelecharge: true },
    { Type: "VIP", Prix: 50000, Statut: "Utilisé", DateValidation: ms("2026-12-24T16:10:00Z"), ValidePar: "a@x.mg" },
    { Type: "VIP", Prix: 50000, Statut: "Annulé" },
  ];
  const s = computeStats({ Nom: "E", Capacite: 8 }, tickets);
  assert.equal(s.billets.total, 4);
  assert.equal(s.billets.annules, 1);
  assert.equal(s.billets.valables, 3);
  assert.equal(s.billets.entres, 2);
  assert.equal(s.billets.restants, 1);
  assert.equal(s.billets.tauxEntreePct, 67);
  assert.equal(s.billets.tauxRemplissagePct, 38);
  assert.equal(s.billets.recettesAr, 70000);
  assert.deepEqual(s.entreesParHeure, { 18: 1, 19: 1 }); // UTC+3
  assert.deepEqual(s.entreesParScanner, { "a@x.mg": 2 });
  assert.equal(s.parCategorie.length, 2);
  assert.equal(computeStats({ Nom: "E" }, []).billets.tauxEntreePct, 0);
  assert.equal(computeStats({ Nom: "E" }, []).billets.tauxRemplissagePct, null);
});

test("sanitizeInsights : listes bornées", () => {
  const r = sanitizeInsights({ resume: "ok", points: ["a", "", "b", "c", "d", "e"], recommandations: "non" });
  assert.equal(r.points.length, 4);
  assert.deepEqual(r.recommandations, []);
});

test("buildIcsEvent : génère un agenda iCalendar valide", () => {
  const ics = buildIcsEvent(
    { Nom: "Gala, Jacaranda", Date: "2026-12-24", Lieu: "Tana; Palais", Description: "Soirée\nVIP" },
    "ev1",
  );
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261224/);
  assert.match(ics, /DTEND;VALUE=DATE:20261225/);
  assert.match(ics, /SUMMARY:Gala\\, Jacaranda/);
  assert.match(ics, /LOCATION:Tana\\; Palais/);
  assert.match(ics, /DESCRIPTION:Soirée\\nVIP/);
  assert.match(ics, /END:VCALENDAR$/);
});

test("duplicateEventPayload : ajoute (copie) et conserve les catégories", () => {
  const dup = duplicateEventPayload({
    Nom: "Festival Tana",
    Date: "2026-10-12",
    Lieu: "Antananarivo",
    Capacite: 300,
    Categories: [{ Type: "VIP", Prix: 50000, Quota: 50 }],
  });
  assert.equal(dup.Nom, "Festival Tana (copie)");
  assert.equal(dup.Capacite, 300);
  assert.deepEqual(dup.Categories, [{ Type: "VIP", Prix: 50000, Quota: 50 }]);
  assert.equal(duplicateEventPayload({ Nom: "Festival Tana (copie)" }).Nom, "Festival Tana (copie)");
});
