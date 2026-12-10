// Lets a page of the campus map open and work with no signal after one visit, by registering the
// service worker next to it (sw.js; what it keeps and why is written there).
//
//   import { enableOffline } from "./offline.js";
//   enableOffline().then((s) => { /* s.ok: show "ready offline" */ });
//
// Never throws. Does nothing, and says so, where a browser cannot do it: no service workers (some
// in-app browsers, private windows in some browsers), or a page not served over https or from this
// computer (localhost), or a page outside the folder the worker covers.

const WORKER = new URL("./sw.js", import.meta.url);

/**
 * @returns {Promise<{ ok: boolean, status: "ready" | "unavailable", label: string, reason?: string, version?: string, kept?: number }>}
 *   label is short English for the page to show or translate: "ready offline" or "not available here".
 */
export async function enableOffline({ timeoutMs = 30000 } = {}) {
  const no = (reason) => ({ ok: false, status: "unavailable", label: "not available here", reason });
  try {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator) || typeof caches === "undefined") return no("unsupported");
    if (!/^https?:$/.test(location.protocol) || !window.isSecureContext) return no("needs https");
    const scope = new URL("./", WORKER).href;
    if (!location.href.startsWith(scope)) return no("outside the worker's folder");
    // the resource list is short by default; the page's own files come first, so a larger one is only for map images
    try { performance.setResourceTimingBufferSize?.(1000); } catch { /* not needed */ }
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms, null));
    const reg = await navigator.serviceWorker.register(WORKER.href, { scope });
    const ready = await Promise.race([navigator.serviceWorker.ready, wait(timeoutMs)]);
    const worker = ready?.active ?? reg.active;
    if (!worker) return no("the worker did not start");
    // On the first visit the page loaded before the worker was running: hand it the list of what
    // the page loaded, so this campus's data and the map images on screen are kept too.
    // images still on their way (the first map images usually are) are not in that list yet: take them from the page
    const images = [...document.images].map((i) => i.currentSrc || i.src);
    const urls = [location.href, ...performance.getEntriesByType("resource").map((e) => e.name), ...images].filter((u) => /^https?:/.test(u));
    const reply = await Promise.race([
      new Promise((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = (ev) => resolve(ev.data);
        worker.postMessage({ type: "warm", page: new URL(location.href).href.split(/[?#]/)[0], urls }, [channel.port2]);
      }),
      wait(timeoutMs),
    ]);
    if (!reply?.ok) return no("the worker did not answer");
    return { ok: true, status: "ready", label: "ready offline", version: reply.version, kept: reply.kept };
  } catch (err) {
    return no(String(err?.message ?? err).slice(0, 120));
  }
}
