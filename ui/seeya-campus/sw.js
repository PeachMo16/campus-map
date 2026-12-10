// The campus map's service worker: after one visit, the pages open and work with no signal
// (basements and stairwells are where people get lost, and where there is none).
//
// Where it lives, and what it covers. It sits in ui/seeya-campus/, so its scope is that folder:
// the pages it controls are the ones in it (the map, the explanation page, the convocation page,
// the standalone indoor page). Scope decides which pages are controlled, not which files: once a
// page is controlled, every request that page makes goes through this worker, including the
// modules it imports from ../../src/seeya/ and the map images from another site. So the worker
// does not need to sit at the site root and no Service-Worker-Allowed header is needed, which
// matters on a static host where no header can be set. Every path below is worked out from where
// this file is, so the same file works at the root of a site or in a sub-folder of one.
//
// What it keeps, in three drawers:
//   1. The page itself (HTML, JS, CSS, the campus extracts, indoor data, languages, the photo
//      list). Cache-first, in a drawer named after VERSION. An exported copy has VERSION set to a
//      hash of every file in the export and PRECACHE set to the files every page needs, by the
//      export script; a new release therefore has a new worker file, the browser installs it on
//      the next visit, it fetches the new files into a new drawer, and the old drawer is deleted
//      once no open page still runs the old code. Files not in PRECACHE (one campus's extract, one
//      language) are kept the first time a page uses them, and are carried into the next release.
//      In this repository VERSION is "dev": then the network is asked first (so an edit shows at
//      once) and the drawer is only what answers when the network does not.
//   2. Map images, from this site's own /tiles/osm/… or straight from OpenStreetMap: kept as they
//      are seen, shown from the drawer at once, refreshed in the background when a week old, at
//      most TILE_CAP of them, the least recently seen dropped first. One image is kept under one
//      name whichever of the two addresses it came from, so an image seen through the project's
//      server is still there when the page, offline, asks OpenStreetMap for it.
//   3. Building photos, the same way, at most PHOTO_CAP.
// Nothing under /api/ is ever kept: the worker does not even look at those requests.

const VERSION = "558e5d40f551e105";
const PRECACHE = ["../../src/seeya/campus/agent.js","../../src/seeya/campus/campuses.js","../../src/seeya/campus/classes.js","../../src/seeya/campus/convocation-uoft.js","../../src/seeya/campus/day.js","../../src/seeya/campus/directions.js","../../src/seeya/campus/exits.js","../../src/seeya/campus/find.js","../../src/seeya/campus/graph.js","../../src/seeya/campus/indoor.js","../../src/seeya/campus/inside.js","../../src/seeya/campus/official-read.js","../../src/seeya/campus/places.js","../../src/seeya/campus/routes-preset.js","../../src/seeya/campus/routes.js","../../src/seeya/campus/uni.js","../../src/seeya/campus/utm-codes.js","../../src/seeya/campus/utm-notes.js","../../src/seeya/campus/utsc-codes.js","../../src/seeya/campus/utsc-notes.js","../../src/seeya/campus/utsg-codes.js","../../src/seeya/campus/utsg-notes.js","../../src/seeya/campus/utsg-rooms.js","../../src/seeya/campus/utsg.js","../../src/seeya/i18n.js","../../src/seeya/share.js","./about.css","./about.html","./about.js","./app.js","./go-strings.js","./go.css","./go.js","./index.html","./indoor-view.js","./indoor.css","./inside.css","./inside.html","./inside.js","./map.html","./map.js","./offline.js","./osm-kcc-base.js","./photos.js","./ratings.js","./space.js","./strings.js","./style.css","./vendor/leaflet/leaflet.css","./vendor/leaflet/leaflet.js","./welcome-strings.js","../seeya/map.js"];

const TILE_CAP = 400;
const PHOTO_CAP = 150;
const REFRESH_AFTER = 7 * 86400 * 1000; // a week, in milliseconds
const NETWORK_WAIT = 4000; // in "dev", how long to wait for a slow network before answering from the drawer

const HERE = new URL("./", self.location.href); // this folder
const SITE = new URL("../../", HERE); // the top of the exported copy (or of the repository)
// several sites can share one origin (all of a person's pages on a static host do): every drawer is named after this scope
const PREFIX = `seeya-campus ${HERE.pathname} `;
const SHELL = `${PREFIX}shell ${VERSION}`;
const TILES = `${PREFIX}tiles`;
const PHOTOS = `${PREFIX}photos`;
const DEV = VERSION === "dev";

const isApi = (url) => url.origin === self.location.origin && url.pathname.startsWith("/api/");
/** [z, x, y] when the address is a map image this page uses, else null. */
function tileOf(url) {
  const m = url.origin === self.location.origin ? /\/tiles\/osm\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})\.png$/.exec(url.pathname)
    : /^(?:[abc]\.)?tile\.openstreetmap\.org$/.test(url.hostname) ? /^\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})\.png$/.exec(url.pathname) : null;
  return m ? [m[1], m[2], m[3]] : null;
}
const tileKey = ([z, x, y]) => new URL(`__tile/${z}/${x}/${y}.png`, HERE).href;
const isPhoto = (url) => url.origin === self.location.origin && url.pathname.startsWith(`${HERE.pathname}photos/`) && /\.(jpe?g|png|webp)$/i.test(url.pathname);
const isShell = (url) => url.origin === self.location.origin && url.pathname.startsWith(SITE.pathname) && !isApi(url) && !url.pathname.includes("/tiles/");
/** A page is kept under its address without "?campus=…", so map.html?campus=utm finds map.html. */
const pageKey = (url) => { const u = new URL(url); u.search = ""; u.hash = ""; return u.href; };
/** A response that came through a redirect cannot answer a page load; a plain copy can. */
const plain = (res) => (res.redirected ? new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers }) : res);
const isShellDrawer = (name) => name.startsWith(`${PREFIX}shell `);

// ---- install: fetch this release's files into its own drawer
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL);
    const must = PRECACHE.map((p) => new URL(p, HERE).href);
    // what a person used under the previous release (one campus, one language) comes along, fetched fresh
    const carried = [];
    for (const name of await caches.keys()) {
      if (!isShellDrawer(name) || name === SHELL) continue;
      for (const req of await (await caches.open(name)).keys()) carried.push(req.url);
    }
    const fetchInto = async (url) => {
      const res = await fetch(url, { cache: "reload", credentials: "same-origin" });
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      await shell.put(url, plain(res));
    };
    // every file every page needs, or the release is not installed at all (the old one keeps working)
    await Promise.all(must.map(fetchInto));
    await Promise.all([...new Set(carried)].filter((u) => !must.includes(u)).map((u) => fetchInto(u).catch(() => {})));
    await self.skipWaiting();
  })());
});

// ---- activate: take over, and remember which open pages still run the previous release
// Those pages keep getting the previous release's files for as long as they stay open, so a page never
// mixes two releases. The list is written down, because the browser stops an idle worker at will.
const META = `${PREFIX}meta`;
const OLDER = new URL("__older-pages", HERE).href;
let olderPages = null;
async function older() {
  if (!olderPages) {
    try { const r = await (await caches.open(META)).match(OLDER); olderPages = new Set(r ? await r.json() : []); } catch { olderPages = new Set(); }
  }
  return olderPages;
}
async function setOlder(ids) {
  olderPages = new Set(ids);
  await (await caches.open(META)).put(OLDER, new Response(JSON.stringify([...olderPages]), { headers: { "content-type": "application/json" } }));
}
const openPages = async () => new Set((await self.clients.matchAll({ type: "window", includeUncontrolled: true })).map((c) => c.id));
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    await setOlder(await openPages());
    await self.clients.claim();
    await sweep();
  })());
});
/** Deletes earlier releases' drawers once no open page is still running one of them. */
async function sweep() {
  const open = await openPages();
  const still = [...(await older())].filter((id) => open.has(id));
  if (still.length !== olderPages.size) await setOlder(still);
  if (still.length) return;
  for (const name of await caches.keys()) if (isShellDrawer(name) && name !== SHELL) await caches.delete(name);
}

// ---- answering requests
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.headers.has("range")) return;
  const url = new URL(req.url);
  if (isApi(url)) return; // never kept, never answered from a drawer
  const tile = tileOf(url);
  if (tile) return event.respondWith(fresh(event, TILES, tileKey(tile), TILE_CAP, () => fetchTile(req)));
  if (isPhoto(url)) return event.respondWith(fresh(event, PHOTOS, req.url, PHOTO_CAP, () => fetchSame(req.url)));
  if (!isShell(url)) return; // anything else from another site: left alone
  const nav = req.mode === "navigate";
  if (nav) event.waitUntil(sweep());
  event.respondWith(shell(event, nav ? pageKey(req.url) : req.url, nav));
});

/** Release files: from the drawer first (in "dev": from the network first), kept the first time they are used. */
async function shell(event, key, nav) {
  const req = event.request;
  const drawers = (await older()).has(event.clientId) ? [...(await caches.keys()).filter((n) => isShellDrawer(n) && n !== SHELL), SHELL] : [SHELL];
  const fromDrawer = async () => {
    for (const name of drawers) {
      const cache = await caches.open(name);
      const hit = (await cache.match(key)) ?? (nav && key.endsWith("/") ? await cache.match(`${key}index.html`) : undefined);
      if (hit) return hit;
    }
    return undefined;
  };
  const fromNetwork = async () => {
    const res = await fetch(req);
    if (res.ok && res.type === "basic") {
      const copy = plain(res.clone());
      event.waitUntil(caches.open(SHELL).then((c) => c.put(key, copy)).catch(() => {}));
    }
    return res;
  };
  if (!DEV) return (await fromDrawer()) ?? fromNetwork();
  // "dev": the network first, but not for ever: a phone with one bar of signal answers from the drawer
  const net = fromNetwork();
  event.waitUntil(net.catch(() => {})); // let it finish and be kept even when the drawer answered first
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_WAIT, "slow"));
  const first = await Promise.race([net.catch(() => "down"), timeout]);
  if (first !== "slow" && first !== "down") return first;
  const hit = await fromDrawer();
  if (hit) return hit;
  return net; // nothing kept: let the network answer, or fail, as it would without this worker
}

/** Map images and photos: from the drawer at once and refreshed when a week old; from the network when not yet kept. */
async function fresh(event, name, key, cap, get) {
  const cache = await caches.open(name);
  const hit = await cache.match(key);
  const refresh = async () => {
    const res = await get();
    if (!res) return null;
    await cache.put(key, res.clone());
    trim(name, cap);
    return res;
  };
  if (hit) {
    const saved = Number(hit.headers.get("x-saved")) || 0; // 0 for an image from another site kept without its headers
    if (Date.now() - saved > REFRESH_AFTER) event.waitUntil(refresh().catch(() => null));
    else event.waitUntil(cache.put(key, hit.clone()).catch(() => {})); // put again: it becomes the most recently seen
    return hit;
  }
  const res = await refresh().catch(() => null);
  return res ?? Response.error();
}

/** Stores a readable copy with the time it was kept, so its age can be told later. */
async function stamped(res) {
  const body = await res.blob();
  return new Response(body, { status: 200, headers: { "content-type": res.headers.get("content-type") || "image/png", "x-saved": String(Date.now()) } });
}
async function fetchSame(url) {
  const res = await fetch(url, { credentials: "same-origin" });
  return res.ok ? stamped(res) : null;
}
/** A map image. OpenStreetMap allows reading its images from other sites (CORS), which lets the image
 *  be kept as a normal readable file; without that a browser counts each kept image as several
 *  megabytes against the site's storage. If that is refused, the image is fetched the way the page
 *  asked for it and kept as it is. */
async function fetchTile(req) {
  const url = new URL(req.url);
  if (url.origin === self.location.origin) return fetchSame(req.url);
  try {
    const res = await fetch(req.url, { mode: "cors", credentials: "omit", referrerPolicy: "strict-origin-when-cross-origin" });
    return res.ok ? stamped(res) : null;
  } catch {
    const res = await fetch(req);
    return res.type === "opaque" || res.ok ? res : null;
  }
}

/** Keeps at most `cap` entries, dropping the least recently put first. One trim at a time per drawer. */
const trimming = new Map();
function trim(name, cap) {
  if (trimming.has(name)) { trimming.set(name, true); return; }
  trimming.set(name, false);
  (async () => {
    do {
      trimming.set(name, false);
      const cache = await caches.open(name);
      const keys = await cache.keys();
      for (const k of keys.slice(0, Math.max(0, keys.length - cap))) await cache.delete(k);
    } while (trimming.get(name));
  })().catch(() => {}).finally(() => trimming.delete(name));
}

// ---- what the page used before this worker was there to see it
// On the first visit the page loads before the worker is running, so nothing it loaded went through
// here. offline.js sends the list of what the page loaded; it is kept by the same rules as above.
self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "warm" || !Array.isArray(data.urls)) return;
  const port = event.ports?.[0];
  event.waitUntil((async () => {
    let kept = 0;
    const urls = [...new Set(data.urls.filter((u) => typeof u === "string").slice(0, 600))];
    const one = async (raw) => {
      let url;
      try { url = new URL(raw, HERE); } catch { return; }
      if (isApi(url)) return;
      const tile = tileOf(url);
      if (tile) {
        const cache = await caches.open(TILES);
        if (await cache.match(tileKey(tile))) return;
        const res = await fetchTile(new Request(url.href)).catch(() => null);
        if (res) { await cache.put(tileKey(tile), res); kept += 1; }
        return;
      }
      if (isPhoto(url)) {
        const cache = await caches.open(PHOTOS);
        if (await cache.match(url.href)) return;
        const res = await fetchSame(url.href).catch(() => null);
        if (res) { await cache.put(url.href, res); kept += 1; }
        return;
      }
      if (!isShell(url)) return;
      const key = pageKey(url.href) === data.page ? data.page : url.href;
      const cache = await caches.open(SHELL);
      if (await cache.match(key)) return;
      const res = await fetch(url.href, { credentials: "same-origin" }).catch(() => null);
      if (res?.ok) { await cache.put(key, plain(res)); kept += 1; }
    };
    for (let i = 0; i < urls.length; i += 6) await Promise.all(urls.slice(i, i + 6).map((u) => one(u).catch(() => {})));
    trim(TILES, TILE_CAP);
    trim(PHOTOS, PHOTO_CAP);
    port?.postMessage({ ok: true, version: VERSION, kept });
  })());
});
