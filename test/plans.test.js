import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../public/js/logic.js";

const NOW = Date.UTC(2026, 11, 1, 10, 0, 0);
const DAY = 86400e3;

test("l'essai dure 14 jours et ouvre l'accès", () => {
  assert.equal(T.PLANS.essai.dureeJours, 14);
  const org = { Plan: "essai", AccesFin: NOW + 14 * DAY };
  const s = T.accessState(org, NOW);
  assert.equal(s.open, true);
  assert.equal(s.joursRestants, 14);
});

test("l'essai expiré ferme l'accès avec le bon motif", () => {
  const s = T.accessState({ Plan: "essai", AccesFin: NOW - 1 }, NOW);
  assert.deepEqual([s.open, s.reason], [false, "essai_expire"]);
  const p = T.accessState({ Plan: "pro", AccesFin: NOW - 1 }, NOW);
  assert.equal(p.reason, "abonnement_expire");
});

test("une organisation suspendue est fermée même si l'abonnement court", () => {
  const s = T.accessState({ Plan: "pro", AccesFin: NOW + 10 * DAY, Suspendu: true }, NOW);
  assert.deepEqual([s.open, s.reason], [false, "suspendu"]);
});

test("limites : plan + dérogations, null = illimité", () => {
  assert.equal(T.limitsOf({ Plan: "starter" }).billets, 2000);
  assert.equal(T.limitsOf({ Plan: "business" }).billets, null);
  assert.equal(T.limitsOf({ Plan: "starter", LimitesPerso: { billets: 9 } }).billets, 9);
  assert.equal(T.limitsOf({ Plan: "inconnu" }).evenements, T.PLANS.essai.limites.evenements);
});

test("checkLimit", () => {
  assert.deepEqual(T.checkLimit(100, 90, 10), { ok: true, restant: 10 });
  assert.deepEqual(T.checkLimit(100, 90, 11), { ok: false, restant: 10 });
  assert.equal(T.checkLimit(null, 1e9, 1e9).ok, true);
});

test("clés de période : essai = une seule période, payant = mois (heure de Madagascar)", () => {
  assert.equal(T.periodKey({ Plan: "essai" }, NOW), "essai");
  assert.equal(T.periodKey({ Plan: "pro" }, NOW), "2026-12");
  // 31 déc. 22:00 UTC = 1er janv. 01:00 à Madagascar
  assert.equal(T.periodKey({ Plan: "pro" }, Date.UTC(2026, 11, 31, 22, 0, 0)), "2027-01");
});

test("rôles", () => {
  assert.equal(T.can("agent", "manage"), false);
  assert.equal(T.can("agent", "scan"), true);
  assert.equal(T.can("organisateur", "manage"), true);
  assert.equal(T.can("organisateur", "billing"), false);
  assert.equal(T.can("organisateur", "addOrganisateur"), false);
  assert.equal(T.can("proprietaire", "billing"), true);
});

test("sanitizeTicketInput", () => {
  assert.equal(T.sanitizeTicketInput({ type: " ", prix: 1, quantite: 1 }).error !== undefined, true);
  assert.equal(T.sanitizeTicketInput({ type: "VIP", prix: -1, quantite: 1 }).error !== undefined, true);
  assert.equal(T.sanitizeTicketInput({ type: "VIP", prix: 1000, quantite: 0 }).error !== undefined, true);
  assert.deepEqual(T.sanitizeTicketInput({ type: "VIP", prix: 1000.4, quantite: 99999 }), { type: "VIP", prix: 1000, quantite: 2000 });
});

test("sanitizeEventInput", () => {
  const e = T.sanitizeEventInput({
    Nom: "  Gala  ", Date: "pas une date", Capacite: "300",
    Categories: [{ Type: "VIP", Prix: 5000, Quota: 10 }, { Type: "vip", Prix: 1 }, { Type: "", Prix: 1 }],
  });
  assert.equal(e.Nom, "Gala");
  assert.equal(e.Date, "");
  assert.equal(e.Capacite, 300);
  assert.equal(e.Categories.length, 1);
});

test("super-admin : activer un plan, prolonger l'essai, suspendre", () => {
  const org = { Plan: "essai", AccesFin: NOW + 2 * DAY, PlanDemande: "pro" };
  const a = T.applySuperOp(org, { op: "activer", plan: "pro", mois: 1 }, NOW);
  assert.equal(a.set.Plan, "pro");
  assert.equal(a.set.AccesFin, NOW + 2 * DAY + 30 * DAY); // le temps restant n'est pas perdu
  assert.equal(a.set.PlanDemande, null);
  assert.ok(T.applySuperOp(org, { op: "activer", plan: "essai", mois: 1 }, NOW).error);
  assert.ok(T.applySuperOp(org, { op: "activer", plan: "pro", mois: 99 }, NOW).error);
  assert.equal(T.applySuperOp({ AccesFin: NOW - DAY }, { op: "prolongerEssai", jours: 7 }, NOW).set.AccesFin, NOW + 7 * DAY);
  assert.equal(T.applySuperOp(org, { op: "suspendre" }, NOW).set.Suspendu, true);
  assert.deepEqual(T.applySuperOp(org, { op: "limites", limites: { billets: 5, ia: null } }, NOW).set.LimitesPerso, { billets: 5, ia: null });
  assert.ok(T.applySuperOp(org, { op: "nimporte" }, NOW).error);
});

