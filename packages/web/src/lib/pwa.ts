/**
 * Service worker registration (production builds only; see pwa-plugin.ts). A new version
 * installs in the background and waits; `onUpdateReady` gets a function that switches to it
 * and reloads, which the app offers as a button.
 */
export function registerServiceWorker(onUpdateReady: (apply: () => void) => void) {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  let applying = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // Also fires when the very first worker takes control; only reload for an update.
    if (applying) location.reload();
  });
  const offer = (worker: ServiceWorker) =>
    onUpdateReady(() => {
      applying = true;
      worker.postMessage("skipWaiting");
    });
  navigator.serviceWorker
    .register("./sw.js")
    .then((reg) => {
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener("updatefound", () => {
        const worker = reg.installing;
        worker?.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) offer(worker);
        });
      });
    })
    .catch(() => {
      // Offline support is a bonus; the app works without it.
    });
}
