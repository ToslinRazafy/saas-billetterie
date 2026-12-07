/**
 * PWA & mode terrain — Billetterie QR
 * - Enregistre le service worker (cache de l'app shell).
 * - Affiche l'état hors-ligne et les mises à jour disponibles.
 * - Laisse les boutons « Installer l'app » existants gérer l'invite native.
 */

const SW_URL = new URL("../sw.js", import.meta.url);
const SCOPE = new URL("../", import.meta.url);

const style = document.createElement("style");
style.textContent = `
  .pwa-toast {
    position: fixed;
    left: 50%;
    bottom: calc(16px + env(safe-area-inset-bottom));
    z-index: 9999;
    display: flex;
    align-items: center;
    gap: 12px;
    max-width: min(92vw, 520px);
    padding: 11px 14px;
    border-radius: 14px;
    background: #0f172a;
    color: #f8fafc;
    font: 500 .88rem/1.35 Hind, system-ui, -apple-system, "Segoe UI", sans-serif;
    box-shadow: 0 18px 44px -18px rgba(15, 23, 42, .65);
    transform: translateX(-50%);
  }
  .pwa-toast[data-kind="offline"] { background: #7f1d1d; }
  .pwa-toast[data-kind="online"] { background: #065f46; }
  .pwa-toast[hidden] { display: none !important; }
  .pwa-toast button {
    flex: none;
    padding: 5px 10px;
    border: 1px solid rgba(255, 255, 255, .3);
    border-radius: 8px;
    background: rgba(255, 255, 255, .12);
    color: inherit;
    font: 600 .82rem Hind, system-ui, sans-serif;
    cursor: pointer;
  }
  .pwa-toast button:hover { background: rgba(255, 255, 255, .2); }
`;
document.head.append(style);

const toast = document.createElement("div");
toast.className = "pwa-toast";
toast.hidden = true;
toast.setAttribute("role", "status");
toast.setAttribute("aria-live", "polite");
document.body.append(toast);

let hideTimer = 0;

function hideToast() {
  toast.hidden = true;
}

function showToast(message, { kind = "info", action, onAction, ms = 0 } = {}) {
  clearTimeout(hideTimer);
  const text = document.createElement("span");
  text.textContent = message;
  toast.replaceChildren(text);
  toast.dataset.kind = kind;

  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action;
    button.addEventListener("click", () => {
      onAction?.();
      hideToast();
    });
    toast.append(button);
  }

  toast.hidden = false;
  if (ms) hideTimer = setTimeout(hideToast, ms);
}

function showUpdate(worker) {
  showToast("Nouvelle version disponible.", {
    action: "Recharger",
    onAction: () => worker.postMessage("SKIP_WAITING"),
  });
}

function syncNetwork() {
  if (!navigator.onLine) {
    showToast("Hors-ligne · vos données restent dans le navigateur.", { kind: "offline" });
  } else {
    showToast("Connexion rétablie.", { kind: "online", ms: 3500 });
  }
}

addEventListener("offline", syncNetwork);
addEventListener("online", syncNetwork);

if (!navigator.onLine) syncNetwork();

if ("serviceWorker" in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;

  const register = async () => {
    try {
      const registration = await navigator.serviceWorker.register(SW_URL, {
        scope: SCOPE.pathname,
      });

      if (registration.waiting) showUpdate(registration.waiting);

      registration.addEventListener("updatefound", () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) {
            showUpdate(worker);
          }
        });
      });

      navigator.serviceWorker.addEventListener("controllerchange", () => {
        // Ne pas recharger lors de la première installation : uniquement
        // lorsqu'un service worker existant est remplacé par une nouvelle version.
        if (!hadController || reloading) return;
        reloading = true;
        location.reload();
      });
    } catch {
      /* L'application reste utilisable en ligne sans service worker. */
    }
  };

  if (document.readyState === "complete") register();
  else addEventListener("load", register, { once: true });
}
