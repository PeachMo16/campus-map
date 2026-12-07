// A small shared helper of the campus map.

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const path = (pts, close) => `M${pts.map((p) => `${p[0]} ${p[1]}`).join("L")}${close ? "Z" : ""}`;

export function viewsOf(pack) {
  if (pack.layout?.views) return pack.layout.views;
  const b = pack.base.bounds ?? null;
  const xs = pack.base.outline.map((p) => p[0]);
  const ys = pack.base.outline.map((p) => p[1]);
  const all = b && b.length === 4 ? [b[0] - 40, b[1] - 40, b[2] - b[0] + 80, b[3] - b[1] + 80] : [Math.min(...xs) - 40, Math.min(...ys) - 40, Math.max(...xs) - Math.min(...xs) + 80, Math.max(...ys) - Math.min(...ys) + 80];
  const hall = (pack.base.doors ?? []).filter((d) => d.level === (pack.layout?.hallLevel ?? 1)).map((d) => d.at);
  return { all, hall: hall.length ? fit(hall, { min: 250, pad: 70 }) : all };
}

export function fit(points, { min = 190, pad = 55 } = {}) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  let w = Math.max(min, Math.max(...xs) - Math.min(...xs) + pad * 2);
  let h = Math.max(min * 0.75, Math.max(...ys) - Math.min(...ys) + pad * 2);
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
  const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  if (h < w * 0.62) h = w * 0.62;
  if (w < h * 1.2) w = h * 1.2;
  return [Math.round(cx - w / 2), Math.round(cy - h / 2), Math.round(w), Math.round(h)];
}

let baseCache = null;
let baseOf = null;

function baseLayers(osm) {
  if (baseCache && baseOf === osm) return baseCache;
  baseOf = osm;
  const roads = osm.roads.map((r) => `<path d="${path(r.pts)}" class="m-road${r.kind === "service" ? " thin" : ""}"/>`).join("");
  const rail = osm.rail.map((r) => `<path d="${path(r.pts)}" class="m-rail"/>`).join("");
  const buildings = osm.buildings.map((b) => `<path d="${path(b.pts, true)}" class="m-bldg"/>`).join("");
  const bridges = osm.bridges.map((b) => `<path d="${path(b.pts)}" class="m-bridge"/>`).join("");
  const outline = `<path d="${path(osm.outline, true)}" class="m-t1"/>`;
  const floors = new Map();
  const indoor = (level) => {
    if (!floors.has(level)) floors.set(level, (osm.indoor[String(level)] ?? []).filter((w) => w.kind !== "steps").map((w) => `<path d="${path(w.pts, w.area)}" class="m-indoor${w.area ? " area" : ""}"/>`).join(""));
    return floors.get(level);
  };
  baseCache = { under: roads + rail + buildings, outline, bridges, indoor };
  return baseCache;
}

export function renderMap({ osm, lib, view, lang = "zh", mark, me, meAt = null, route, path: walk = null, trail = null, quiet = false, doors = [], places = true, level, attribution, approxLabel = "" }) {
  const b = baseLayers(osm);
  const H = lib.layout.hallLevel;
  const G = lib.layout.groundLevel;
  if (level === undefined || level === null) level = H;
  const [x, y, w, h] = view;
  const k = w / 390; // metres per CSS pixel at phone width; sizes below are screen units × k
  const wide = w > 600;
  const zh = lang === "zh";
  const out = [`<svg class="map" viewBox="${x} ${y} ${w} ${h}" data-view="${view.join(",")}" role="group" aria-label="${esc(lib.layout.label || "map")}" preserveAspectRatio="xMidYMid meet">`];
  out.push(b.under, b.outline, b.bridges);
  if (!wide) out.push(b.indoor(level));

  const markPlace = mark ? lib.get(mark.id) : null;
  const mePlace = me && lib.get(me.id) ? (meAt ? { ...lib.get(me.id), at: meAt, approx: false } : lib.get(me.id)) : null;

  if (lib.layout.label) {
    const cx = osm.outline.reduce((sum, p) => sum + p[0], 0) / osm.outline.length;
    const cy = osm.outline.reduce((sum, p) => sum + p[1], 0) / osm.outline.length;
    out.push(`<text x="${Math.round(cx)}" y="${Math.round(cy)}" class="m-name" font-size="${(wide ? 20 : 15) * k}" aria-hidden="true">${esc(lib.layout.label)}</text>`);
  }
  for (const bld of osm.buildings) {
    if (bld.kind !== "parking") continue;
    const xs = bld.pts.map((p) => p[0]);
    const ys = bld.pts.map((p) => p[1]);
    out.push(`<text x="${(Math.min(...xs) + Math.max(...xs)) / 2}" y="${(Math.min(...ys) + Math.max(...ys)) / 2}" class="m-name small" font-size="${13 * k}" aria-hidden="true">Ⓟ</text>`);
  }

  if (wide) {
    const piers = {};
    for (const g of osm.gates) {
      const letter = g.ref[0];
      if (!/[A-Z]/.test(letter)) continue;
      out.push(`<circle cx="${g.at[0]}" cy="${g.at[1]}" r="${2.2 * k}" class="m-gdot"/>`);
      (piers[letter] ??= []).push(g.at);
    }
    for (const [letter, pts] of Object.entries({ ...piers })) {
      const xs = pts.map((p) => p[0]).sort((a, b) => a - b);
      let gap = 0;
      let cut = null;
      for (let i = 1; i < xs.length; i += 1) if (xs[i] - xs[i - 1] > gap) { gap = xs[i] - xs[i - 1]; cut = (xs[i] + xs[i - 1]) / 2; }
      if (gap > 120) { piers[letter] = pts.filter((p) => p[0] <= cut); piers[`${letter}2`] = pts.filter((p) => p[0] > cut); }
    }
    for (const [key, pts] of Object.entries(piers)) {
      const cx = pts.reduce((sum, p) => sum + p[0], 0) / pts.length;
      const cy = pts.reduce((sum, p) => sum + p[1], 0) / pts.length;
      out.push(`<text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" class="m-pier" font-size="${26 * k}" aria-hidden="true">${key[0]}</text>`);
    }
  } else {
    for (const g of osm.gates) {
      if (g.at[0] < x || g.at[0] > x + w || g.at[1] < y || g.at[1] > y + h) continue;
      out.push(`<text x="${g.at[0]}" y="${g.at[1]}" class="m-gate" font-size="${9 * k}" aria-hidden="true">${esc(g.ref.split("/")[0])}</text>`);
    }
  }

  if (places && !wide && lib.layout.airsideLevels.includes(level)) {
    const perGate = new Map();
    for (const p of lib.airside()) {
      const n = perGate.get(p.gate) ?? 0;
      perGate.set(p.gate, n + 1);
      if (p.id === mark?.id) continue;
      const ang = (n * 137.5 * Math.PI) / 180;
      const rr = (8 + 5 * Math.floor(n / 5)) * k * 1.4;
      const [px, py] = [p.at[0] + Math.cos(ang) * rr, p.at[1] + Math.sin(ang) * rr];
      out.push(`<g class="m-poi ok" data-place="${esc(p.id)}" tabindex="0" role="button" aria-label="${esc(p.names.en)}"><circle cx="${px}" cy="${py}" r="${7 * k}"/><text x="${px}" y="${py + 0.5 * k}" class="m-ic" font-size="${8 * k}" aria-hidden="true">${p.icon}</text></g>`);
    }
  }
  if (places && !wide && level !== H && !lib.layout.airsideLevels.includes(level)) {
    for (const p of lib.onLevel(level)) {
      if (p.kind !== "place" || p.id === mark?.id || p.id === me?.id || (quiet && p.basis !== "official" && p.basis !== "imdf")) continue;
      const name = (p.names[lang] ?? p.names.en ?? "").split(" (")[0];
      out.push(`<g class="m-poi ok" data-place="${esc(p.id)}" tabindex="0" role="button" aria-label="${esc(name)}"><circle cx="${p.at[0]}" cy="${p.at[1]}" r="${9 * k}"/><text x="${p.at[0]}" y="${p.at[1] + 0.6 * k}" class="m-ic" font-size="${10 * k}" aria-hidden="true">${p.icon}</text><text x="${p.at[0]}" y="${p.at[1] + 19 * k}" class="m-lab" font-size="${9.5 * k}" aria-hidden="true">${esc(name)}</text></g>`);
    }
  }
  if (places && !wide && level === H) {
    let lastRight = -Infinity;
    let row = 0;
    for (const p of lib.hallPlaces()) {
      if (p.kind !== "place" || p.id === mark?.id || p.id === me?.id || !(p.osm || p.facility || p.basis === "contributed")) continue;
      if (quiet && p.basis !== "official" && p.basis !== "imdf") continue;
      const official = p.basis === "official" || p.basis === "map" || p.basis === "contributed" || p.basis === "imdf";
      const named = p.basis === "official" || p.basis === "imdf";
      let label = "";
      const crowded = [markPlace, mePlace].some((q) => q?.at && Math.hypot(q.at[0] - p.at[0], q.at[1] - p.at[1]) < 26 * k);
      if (named && !crowded) {
        const name = (osm.meta.source === "imdf" ? p.names[lang] ?? p.names.en ?? "" : p.names.en ?? "").split(" (")[0];
        const half = name.length * 0.29 * 9.5 * k;
        row = p.at[0] - half < lastRight + 3 * k ? (row + 1) % 2 : 0;
        lastRight = Math.max(lastRight, p.at[0] + half);
        label = `<text x="${p.at[0]}" y="${p.at[1] + (19 + row * 11) * k}" class="m-lab" font-size="${9.5 * k}" aria-hidden="true">${esc(name)}</text>`;
      }
      out.push(`<g class="m-poi${official ? " ok" : ""}" data-place="${esc(p.id)}" tabindex="0" role="button" aria-label="${esc(p.names[lang] ?? p.names.zh)}">` +
        `<circle cx="${p.at[0]}" cy="${p.at[1]}" r="${(official ? 9 : 5) * k}"/>` +
        (official ? `<text x="${p.at[0]}" y="${p.at[1] + 0.6 * k}" class="m-ic" font-size="${10 * k}" aria-hidden="true">${p.icon}</text>` : "") +
        `${label}</g>`);
    }
  }

  const ground = level === G;
  for (const d of osm.doors) {
    if (d.level !== H && !(ground && d.level === G)) continue;
    const hot = doors.includes(d.ref);
    const minor = ground && d.level === H;
    const r = (wide ? 9 : 11) * k * (hot ? 1.25 : 1) * (minor ? 0.62 : 1);
    const cy = d.at[1] - (minor ? 34 : 12) * k;
    out.push(`<g class="m-door${hot ? " hot" : ""}${minor ? " minor" : ""}" data-place="door-${esc(d.ref)}" tabindex="0" role="button" aria-label="${esc(lib.get(`door-${d.ref}`)?.names[zh ? "zh" : "en"] ?? d.ref)}">` +
      `<circle cx="${d.at[0]}" cy="${cy}" r="${r}"/><text x="${d.at[0]}" y="${cy}" font-size="${r * 1.25}" aria-hidden="true">${esc(d.ref)}</text></g>`);
  }

  if (!wide) {
    for (const p of lib.places.values()) {
      if (p.zone !== "leave" || p.kind !== "place" || !p.at || p.approx || p.at[0] < x || p.at[0] > x + w || p.at[1] < y || p.at[1] > y + h) continue;
      out.push(`<text x="${p.at[0]}" y="${p.at[1]}" class="m-note" font-size="${10 * k}" aria-hidden="true">${p.icon} ${esc((p.names.en ?? "").replace(/ platform$/i, ""))}</text>`);
    }
  }

  const pin = (place, cls, label) => {
    if (!place?.at) return "";
    const [px, py] = place.at;
    const inHall = place.zone === "hall" || place.zone === "leave";
    const r = place.approx ? Math.max(wide ? 55 : inHall ? 22 : 34, place.spread ?? 0) : 0;
    const ring = place.approx && cls === "mark" ? `<circle cx="${px}" cy="${py}" r="${r}" class="m-approx"/><text x="${px}" y="${py - r - 5 * k}" class="m-note" text-anchor="middle" font-size="${9.5 * k}" aria-hidden="true">${esc(approxLabel)}</text>` : "";
    const ringed = place.approx && cls === "mark";
    const ly = cls === "me" && inHall ? py - 16 * k : inHall ? py + (ringed ? r + 14 * k : 31 * k) : py - (ringed ? r + 18 * k : 16 * k);
    const text = label ? `<g class="m-bubble ${cls}"><text x="${px}" y="${ly}" font-size="${12.5 * k}" text-anchor="middle">${esc(label)}</text></g>` : "";
    const off = typeof place.level === "number" && place.level !== level && !place.airside && place.kind !== "gate" ? " other" : "";
    return `${ring}<g class="m-pin ${cls}${off}"><circle class="halo" cx="${px}" cy="${py}" r="${20 * k}"/><circle class="dot" cx="${px}" cy="${py}" r="${8.5 * k}"/></g>${text}`;
  };

  if (walk?.length) {
    for (const leg of walk) {
      if (leg.change) {
        out.push(`<g class="m-change"><circle cx="${leg.at[0]}" cy="${leg.at[1]}" r="${9 * k}"/><text x="${leg.at[0]}" y="${leg.at[1]}" font-size="${10 * k}" aria-hidden="true">${leg.change === "l" ? "🛗" : "↕"}</text></g>`);
        continue;
      }
      const here = leg.level === level;
      out.push(here ? `<path d="${path(leg.pts)}" class="m-route-halo" stroke-width="${7 * k}"/><path d="${path(leg.pts)}" class="m-route" stroke-width="${3.6 * k}"/>` : `<path d="${path(leg.pts)}" class="m-route other" stroke-width="${2.6 * k}"/>`);
    }
  } else if (route && markPlace?.at && mePlace?.at && typeof markPlace.s === "number" && typeof mePlace.s === "number") {
    const lo = Math.min(markPlace.s, mePlace.s);
    const hi = Math.max(markPlace.s, mePlace.s);
    const mid = lib.hallPlaces().filter((p) => p.kind === "door" && p.s > lo && p.s < hi).map((p) => [p.at[0], p.at[1] + 14]);
    const ends = mePlace.s <= markPlace.s ? [mePlace.at, markPlace.at] : [markPlace.at, mePlace.at];
    const pts = [ends[0], ...mid, ends[1]];
    out.push(`<path d="${path(pts)}" class="m-route-halo" stroke-width="${7 * k}"/><path d="${path(pts)}" class="m-route" stroke-width="${3.6 * k}"/>`);
  }
  if (trail?.length) {
    const here = trail.filter((p) => p.level === level || p.level === null);
    if (here.length > 1) out.push(`<path d="${path(here.map((p) => p.at))}" class="m-trail" stroke-width="${2.6 * k}"/>`);
    for (const p of here) out.push(`<g class="m-step"><circle cx="${p.at[0]}" cy="${p.at[1]}" r="${8 * k}"/><text x="${p.at[0]}" y="${p.at[1]}" font-size="${8.5 * k}" aria-hidden="true">${p.n}</text></g>`);
  }
  out.push(pin(mePlace, "me", me?.label), pin(markPlace, "mark", mark?.label));
  out.push(`</svg>`);
  if (attribution) out.push(osm.meta.source === "OpenStreetMap" ? `<a class="map-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">${esc(attribution)}</a>` : `<span class="map-credit">${esc(attribution)}</span>`);
  return out.join("");
}

export function enablePanZoom(svg) {
  if (!svg || svg.dataset.pz) return;
  svg.dataset.pz = "1";
  let [vx, vy, vw, vh] = svg.dataset.view.split(",").map(Number);
  const home = [vx, vy, vw, vh];
  const pointers = new Map();
  let lastDist = 0;
  const apply = () => svg.setAttribute("viewBox", `${vx} ${vy} ${vw} ${vh}`);
  const scale = () => vw / svg.getBoundingClientRect().width;
  const zoom = (factor, cx, cy) => {
    const rect = svg.getBoundingClientRect();
    const fx = cx === undefined ? 0.5 : (cx - rect.left) / rect.width;
    const fy = cy === undefined ? 0.5 : (cy - rect.top) / rect.height;
    const nw = Math.max(90, Math.min(1400, vw * factor));
    const nh = (nw * vh) / vw;
    vx += (vw - nw) * fx;
    vy += (vh - nh) * fy;
    vw = nw;
    vh = nh;
    apply();
  };
  svg.addEventListener("pointerdown", (e) => {
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    lastDist = 0;
  });
  svg.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 1) {
      const s = scale();
      vx -= (e.clientX - prev[0]) * s;
      vy -= (e.clientY - prev[1]) * s;
      apply();
    } else if (pointers.size === 2) {
      const [a, b2] = [...pointers.values()];
      const d = Math.hypot(a[0] - b2[0], a[1] - b2[1]);
      if (lastDist) zoom(lastDist / d, (a[0] + b2[0]) / 2, (a[1] + b2[1]) / 2);
      lastDist = d;
    }
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    lastDist = 0;
  };
  svg.addEventListener("pointerup", end);
  svg.addEventListener("pointercancel", end);
  svg.addEventListener("pointerleave", end);
  svg.addEventListener("wheel", (e) => {
    e.preventDefault();
    zoom(e.deltaY > 0 ? 1.15 : 0.87, e.clientX, e.clientY);
  }, { passive: false });
  return {
    zoomIn: () => zoom(0.75),
    zoomOut: () => zoom(1.33),
    reset: () => {
      [vx, vy, vw, vh] = home;
      apply();
    },
  };
}
