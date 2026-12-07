// Seeya campus page: the picture. Drawn from OpenStreetMap geometry
// (osm-kcc-base.js) and Seeya's own place notes. No university artwork.

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const d = (pts, close) => `M${pts.map((p) => `${p[0]} ${p[1]}`).join("L")}${close ? "Z" : ""}`;
const centre = (pts) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];

// Buildings a visitor has to tell apart. The words are the ones on the
// buildings themselves, so they stay in English in every language.
const KEY = {
  w330718925: "Convocation Hall",
  w23433615: "Medical Sciences",
  w13403180: "Sandford Fleming",
  w10336055: "Simcoe Hall",
  w8032167: "University College",
  w23433584: "C. David Naylor Bldg",
  w8033824: "Knox College",
  w12874564: "Gerstein",
};

let cache = null;

function layers(base) {
  if (cache) return cache;
  const kinds = base.net.kinds;
  const green = base.green.map((g) => `<path d="${d(g.pts, true)}" class="c-green"/>`).join("");
  const roads = `<path d="${base.roads.map((r) => d(r.pts)).join("")}" class="c-road"/>`;
  const foot = `<path d="${base.net.edges.filter((e) => e[3] === kinds.foot).map((e) => d(e[4])).join("")}" class="c-path"/>`;
  const steps = `<path d="${base.net.edges.filter((e) => e[3] === kinds.steps).map((e) => d(e[4])).join("")}" class="c-steps"/>`;
  const plain = base.buildings.filter((b) => !KEY[b.id]).map((b) => `<path d="${d(b.pts, true)}" class="c-bldg"/>`).join("");
  const key = base.buildings.filter((b) => KEY[b.id]).map((b) => `<path d="${d(b.pts, true)}" class="c-bldg key"/>`).join("");
  cache = { under: green + roads + foot + steps + plain + key };
  return cache;
}

/**
 * @param {object} o
 * @param {object} o.base            OSM_KCC
 * @param {number[]} o.view          [x, y, w, h] in metres
 * @param {Array<{at:number[], cls:string, label?:string, approx?:boolean}>} [o.pins]
 * @param {{pts:number[][], open?:boolean}} [o.line]   the walk to draw
 * @param {string} [o.approxLabel]
 * @param {string} [o.aria]
 * @param {string} [o.credit]
 */
export function drawMap({ base, view, pins = [], line = null, approxLabel = "", aria = "", credit = "" }) {
  const [x, y, w, h] = view;
  const k = w / 390; // metres per CSS pixel at phone width
  const out = [`<svg class="c-map" viewBox="${x} ${y} ${w} ${h}" data-view="${view.join(",")}" role="group" aria-label="${esc(aria)}" preserveAspectRatio="xMidYMid meet">`];
  out.push(layers(base).under);

  // A building's own name is left out where a pin's label already sits on it,
  // and where it would run into a name that is already drawn.
  const taken = pins.filter((p) => p?.at && p.label).map((p) => ({ x: p.at[0], y: p.at[1] - 14 * k, half: p.label.length * 5 * k }));
  for (const b of base.buildings) {
    if (!KEY[b.id]) continue;
    const [cx, cy] = centre(b.pts);
    if (cx < x || cx > x + w || cy < y || cy > y + h) continue;
    const half = KEY[b.id].length * 3.1 * k;
    if (taken.some((o) => Math.abs(o.y - cy) < 26 * k && Math.abs(o.x - cx) < o.half + half)) continue;
    taken.push({ x: cx, y: cy, half });
    out.push(`<text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" class="c-lab" font-size="${10.5 * k}" aria-hidden="true">${esc(KEY[b.id])}</text>`);
  }
  for (const t of base.transit) {
    if (t.kind !== "subway_entrance") continue;
    out.push(`<text x="${t.at[0]}" y="${t.at[1]}" class="c-ic" font-size="${13 * k}" aria-hidden="true">🚇</text>`);
  }

  if (line?.pts?.length > 1) {
    out.push(`<path d="${d(line.pts)}" class="c-route-halo" stroke-width="${7 * k}"/>`);
    out.push(`<path d="${d(line.pts)}" class="c-route${line.open ? " open" : ""}" stroke-width="${3.6 * k}"${line.open ? ` stroke-dasharray="${6 * k} ${6 * k}"` : ""}/>`);
  }

  for (const pin of pins) {
    if (!pin?.at) continue;
    const [px, py] = pin.at;
    if (pin.approx) {
      out.push(`<circle cx="${px}" cy="${py}" r="${24 * k}" class="c-approx"/>`);
      if (approxLabel && pin.cls !== "dim") out.push(`<text x="${px}" y="${py + 36 * k}" class="c-note" font-size="${9.5 * k}" aria-hidden="true">${esc(approxLabel)}</text>`);
    }
    out.push(`<g class="c-pin ${esc(pin.cls)}"><circle class="halo" cx="${px}" cy="${py}" r="${17 * k}"/><circle class="dot" cx="${px}" cy="${py}" r="${7.5 * k}"/></g>`);
    if (pin.label) out.push(`<text x="${px}" y="${py - 14 * k}" class="c-bubble ${esc(pin.cls)}" font-size="${12 * k}">${esc(pin.label)}</text>`);
  }
  out.push("</svg>");
  if (credit) out.push(`<a class="c-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">${esc(credit)}</a>`);
  return out.join("");
}
