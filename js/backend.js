/**
 * Point d'entrée unique du backend local : base, authentification, API, données de démo.
 * Les pages font simplement :  import { ... } from "../js/backend.js";
 *
 * Les mock data sont dans `data/seed.json` et sont chargées au premier
 * chargement. Les pages doivent attendre `ready` avant d'afficher les comptes
 * de démonstration ou de lire la base :
 *
 *   import { ready, ... } from "../js/backend.js";
 *   await ready;
 */
import { isEmpty, resetAll } from "./localdb.js";
import { seed, DEMO_ACCOUNTS } from "./seed.js";

export * from "./localdb.js";
export { callable } from "./api.js";
export { PLANS as PLANS_DATA } from "./plans.js";
export { DEMO_ACCOUNTS };

/**
 * Prêt quand la base contient les données de démonstration.
 * (Au premier chargement, `seed()` lit le JSON puis écrit dans localStorage.)
 * Le verrou Web Locks évite que deux onglets créent les données en même temps.
 */
async function runExclusive(fn) {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    return navigator.locks.request("billetterie-demo-seed", fn);
  }
  return fn();
}

export const ready = runExclusive(async () => {
  if (isEmpty()) await seed();
});

/** Efface tout (comptes, organisations, billets…) et recrée les données JSON. */
export async function resetDemo() {
  await runExclusive(async () => {
    resetAll();
    await seed();
  });
}

/**
 * Ajoute sous un formulaire de connexion la liste des comptes de démonstration :
 * un clic remplit l'e-mail et le mot de passe et se connecte.
 */
export function mountDemoHint(scope, form) {
  if (!form || form.dataset.demo) return;
  form.dataset.demo = "1";
  const box = document.createElement("details");
  box.style.cssText = "margin-top:14px;padding:10px 12px;border:1px dashed #8a82ad;border-radius:10px;font:14px/1.4 system-ui,sans-serif;color:inherit";
  box.innerHTML = "<summary style='cursor:pointer;font-weight:600'>Comptes de démonstration</summary>";
  const list = document.createElement("div");
  list.style.cssText = "display:grid;gap:6px;margin-top:8px";
  for (const [email, pwd, label] of DEMO_ACCOUNTS[scope] || []) {
    const b = document.createElement("button");
    b.type = "button";
    b.style.cssText = "text-align:left;padding:8px 10px;border-radius:8px;border:1px solid #c9c2e6;background:#fff;color:#1b1340;cursor:pointer;font:inherit;min-height:0;width:100%";
    b.innerHTML = `<b>${label}</b><br><small>${email} · ${pwd}</small>`;
    b.onclick = () => {
      const e = form.querySelector('input[type="email"]'), p = form.querySelector("#pwd") || form.querySelector('input[type="password"]');
      if (e) e.value = email;
      if (p) p.value = pwd;
      form.requestSubmit();
    };
    list.append(b);
  }
  const resetWrap = document.createElement("div");
  resetWrap.style.cssText = "margin-top:10px;display:flex;flex-wrap:wrap;gap:8px;align-items:center";
  const reset = document.createElement("button");
  reset.type = "button";
  reset.textContent = "Réinitialiser les données de démo";
  reset.style.cssText = "background:none;border:0;padding:0;font:inherit;font-size:13px;color:inherit;text-decoration:underline;cursor:pointer;min-height:0";
  const confirmReset = document.createElement("button");
  confirmReset.type = "button";
  confirmReset.textContent = "Confirmer la réinitialisation";
  confirmReset.hidden = true;
  confirmReset.style.cssText = "padding:4px 10px;border-radius:7px;border:1px solid #c0261b;background:#fde6e3;color:#c0261b;font:600 12px/1.2 inherit;cursor:pointer;min-height:0";
  const cancelReset = document.createElement("button");
  cancelReset.type = "button";
  cancelReset.textContent = "Annuler";
  cancelReset.hidden = true;
  cancelReset.style.cssText = "background:none;border:0;padding:4px 6px;font:inherit;font-size:12px;color:inherit;cursor:pointer;min-height:0";
  const resetMsg = document.createElement("span");
  resetMsg.style.cssText = "font-size:12px;color:#c0261b";
  reset.onclick = () => {
    reset.hidden = true;
    confirmReset.hidden = cancelReset.hidden = false;
  };
  cancelReset.onclick = () => {
    reset.hidden = false;
    confirmReset.hidden = cancelReset.hidden = true;
    resetMsg.textContent = "";
  };
  confirmReset.onclick = async () => {
    confirmReset.disabled = cancelReset.disabled = true;
    confirmReset.textContent = "Réinitialisation…";
    resetMsg.textContent = "";
    try {
      await resetDemo();
      location.reload();
    } catch (e) {
      confirmReset.disabled = cancelReset.disabled = false;
      confirmReset.textContent = "Confirmer la réinitialisation";
      resetMsg.textContent = e.message || "Réinitialisation impossible.";
    }
  };
  resetWrap.append(reset, confirmReset, cancelReset, resetMsg);
  box.append(list, resetWrap);
  form.after(box);
}
