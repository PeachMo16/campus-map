// The inside of a building on a Leaflet map: floors, rooms with their numbers, the selected room,
// the way in from the door, and a lift-panel floor selector. Knows nothing about the page it is on.
//
//   import { createIndoorView } from "./indoor-view.js";
//   const view = createIndoorView(map, L, { toLatLng, data: [INDOOR_UTM, INDOOR_UTSG], onRoom: (ref) => ... });
//   if (view.has(buildingId)) view.show(buildingId);            // the building's ground floor
//   const r = view.highlight("DH1070");                          // switches to its floor, lights it up
//   view.route(view.model.routeInside(buildingId, { to: "DH1070" }));   // the line from the door
//   view.stack(true);                                            // all mapped floors at once, tilted and stacked
//
// data: the model from src/seeya/campus/indoor.js, or what createIndoor() takes (generated modules,
// parsed hand-written files). toLatLng: page metres [x, y] -> [lat, lng]; the page's own projection.
// shortName(B): what the floor panel's header calls the building ("UC"); its code, else its name.
// Styles: indoor.css (works with the page's body.big and body.hc).

import { createIndoor, pageToLatLng, roomLabel } from "../../src/seeya/campus/indoor.js";

const EN = {
  floors: (name) => `Floors of ${name || "this building"}`,
  head: "Floor",
  floor: (label) => `Floor ${label}`,
  floorEmpty: (label) => `Floor ${label}, not mapped yet`,
  current: "current floor",
  notMapped: "Not mapped yet",
  emptyNote: (label) => `Floor ${label}: not mapped yet. Only its outline is in the data.`,
  sourceNote: (name, label, src) => `${name ? `${name}, ` : ""}floor ${label}. ${src.credit}${src.attribution && src.attribution !== src.credit ? ` (${src.attribution}${src.licence ? `, ${src.licence}` : ""})` : src.licence ? ` (${src.licence})` : ""}${src.newest ? `, last edit ${String(src.newest).slice(0, 10)}` : ""}.`,
  inferred: "Floor number worked out from the data.",
  assumed: "Some corridors have no floor in the data and are shown on the ground floor.",
  door: "Door",
  exit: "Way out",
  start: "Way in",
  stack: "Show all floors stacked",
  stackClose: "Back to one floor",
  north: "N",
};

const SVG = {
  stairs: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20h5v-5h5v-5h5V5h3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/></svg>',
  elevator: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 6l-3.5 4h7zM12 18l-3.5-4h7z" fill="currentColor"/></svg>',
  toilet: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="2.4" fill="currentColor"/><path d="M8 10h8l-1 6h-2v5h-2v-5H9z" fill="currentColor"/></svg>',
  entrance: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 4h6v16h-6" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M3 12h10M9 8l4 4-4 4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  door: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" fill="currentColor"/><circle cx="12" cy="12" r="3" fill="#fff"/></svg>',
  stack: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l9 4.5-9 4.5-9-4.5z" fill="currentColor"/><path d="M3 12l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
};

const SOLID = new Set(["room", "stairs", "elevator", "toilet"]);
let uid = 0;

export function createIndoorView(map, L, opts = {}) {
  const model = opts.data && typeof opts.data.routeInside === "function" ? opts.data : createIndoor(opts.data ?? []);
  const proj = opts.toLatLng ?? pageToLatLng;
  const S = { ...EN, ...(opts.strings ?? {}) };
  const ll = (p) => {
    const v = proj(p);
    return Array.isArray(v) ? v : [v.lat, v.lng];
  };
  const id = ++uid;
  const pane = (name, z) => {
    const n = `seeyaIndoor${name}${id}`;
    if (!map.getPane(n)) map.createPane(n).style.zIndex = String(z);
    return n;
  };
  const P = { base: pane("Base", 405), route: pane("Route", 430), labels: pane("Labels", 450), marks: pane("Marks", 460) };
  const renderer = L.svg({ pane: P.base, padding: 0.5 });
  const routeRenderer = L.svg({ pane: P.route, padding: 0.5 });
  const shapes = L.layerGroup();
  const labels = L.layerGroup();
  const routeLayer = L.layerGroup();
  const hatchId = `seeya-indoor-hatch-${id}`;

  const st = { b: null, level: null, selected: null, result: null, items: [], fixed: [], routeFixed: [], stacked: false };

  // ---- floor selector and note ------------------------------------------------------------------
  const panel = L.DomUtil.create("div", "indoor-floors leaflet-bar");
  panel.setAttribute("role", "group");
  L.DomEvent.disableClickPropagation(panel);
  L.DomEvent.disableScrollPropagation(panel);
  const FloorControl = L.Control.extend({ options: { position: "topright" }, onAdd: () => panel });
  const floorControl = new FloorControl();
  let note = opts.noteContainer ?? null;
  let noteControl = null;
  if (!note) {
    note = L.DomUtil.create("div", "indoor-note");
    const NoteControl = L.Control.extend({ options: { position: "bottomleft" }, onAdd: () => note });
    noteControl = new NoteControl();
  }
  note.classList.add("indoor-note");
  note.setAttribute("aria-live", "polite");

  // A button press here must never reach the map: the panel is redrawn while the click is still on its way,
  // and a click whose button has left the page no longer looks like it came from a control, so the map would
  // take it as a tap on whatever building lies under the button.
  const press = (el, fn) => L.DomEvent.on(el, "click", (ev) => { L.DomEvent.stop(ev); fn(); });
  let lastHead = null; // the building the header last named, kept across hide(), so a change of building shows
  function drawPanel() {
    const B = model.building(st.b);
    // the same building and the same view: only which floor is pressed changes, and the buttons (and focus) stay
    if (panel.dataset.building === B.id && panel.dataset.stacked === String(st.stacked) && panel.querySelector(".indoor-floor-btn")) {
      for (const btn of panel.querySelectorAll(".indoor-floor-btn")) btn.setAttribute("aria-pressed", String(btn.dataset.level === st.level));
      return;
    }
    panel.replaceChildren();
    panel.dataset.building = B.id;
    panel.dataset.stacked = String(st.stacked);
    panel.setAttribute("aria-label", S.floors(B.name));
    // the header: whose floors these are ("UC" over "Floor"); the group's own label says it in full for a screen reader
    const head = L.DomUtil.create("div", "indoor-floors-head", panel);
    head.setAttribute("aria-hidden", "true");
    const short = String(opts.shortName?.(B) ?? B.code ?? B.name ?? "").trim();
    head.title = B.name || short;
    const code = L.DomUtil.create("b", "indoor-floors-code", head);
    code.textContent = short || "·";
    const word = L.DomUtil.create("span", "indoor-floors-word", head);
    word.textContent = S.head;
    if (lastHead && lastHead !== B.id) {
      head.classList.add("is-new");
      setTimeout(() => head.classList.remove("is-new"), 1600);
    }
    lastHead = B.id;
    const levels = model.levels(B).slice().reverse(); // top floor at the top, like a lift
    if (levels.filter((l) => !l.empty).length >= 2) {
      const sb = L.DomUtil.create("button", "indoor-stack-btn", panel);
      sb.type = "button";
      sb.innerHTML = SVG.stack;
      sb.setAttribute("aria-pressed", String(st.stacked));
      sb.setAttribute("aria-label", st.stacked ? S.stackClose : S.stack);
      sb.title = st.stacked ? S.stackClose : S.stack;
      press(sb, () => stack(!st.stacked));
    }
    for (const lv of levels) {
      const btn = L.DomUtil.create("button", "indoor-floor-btn", panel);
      btn.type = "button";
      btn.textContent = lv.label;
      btn.dataset.level = lv.key;
      btn.setAttribute("aria-pressed", String(lv.key === st.level));
      btn.setAttribute("aria-label", lv.empty ? S.floorEmpty(lv.label) : S.floor(lv.label));
      if (lv.empty) btn.classList.add("is-empty");
      const b = st.b; // the floor of the building this panel was drawn for, whatever happens meanwhile
      press(btn, () => { if (st.b === b) { show(b, lv.key); opts.onFloor?.(b, lv.key); } });
    }
  }

  function drawNote() {
    const B = model.building(st.b);
    const lv = model.level(B, st.level);
    const parts = [];
    if (lv.empty) parts.push(S.emptyNote(lv.label));
    else parts.push(S.sourceNote(B.name, lv.label, lv.source));
    if (lv.empty && lv.source) parts.push(S.sourceNote("", lv.label, lv.source).replace(/^floor [^.]+\. /i, ""));
    if (lv.labelFrom === "osm level") parts.push(S.inferred);
    if (lv.assumed) parts.push(S.assumed);
    note.textContent = parts.join(" ");
    note.hidden = false;
  }

  // ---- drawing ----------------------------------------------------------------------------------
  const icon = (html, cls) => L.divIcon({ className: `indoor-mark ${cls}`, html, iconSize: null });

  function ensureHatch() {
    const svg = renderer._container;
    if (!svg || svg.querySelector(`#${hatchId}`)) return;
    const ns = "http://www.w3.org/2000/svg";
    const defs = document.createElementNS(ns, "defs");
    const pat = document.createElementNS(ns, "pattern");
    pat.setAttribute("id", hatchId);
    pat.setAttribute("patternUnits", "userSpaceOnUse");
    pat.setAttribute("width", "7");
    pat.setAttribute("height", "7");
    pat.setAttribute("patternTransform", "rotate(45)");
    const bg = document.createElementNS(ns, "rect");
    bg.setAttribute("width", "7");
    bg.setAttribute("height", "7");
    bg.setAttribute("class", "indoor-hatch-bg");
    const line = document.createElementNS(ns, "line");
    line.setAttribute("x1", "0"); line.setAttribute("y1", "0"); line.setAttribute("x2", "0"); line.setAttribute("y2", "7");
    line.setAttribute("class", "indoor-hatch-line");
    pat.append(bg, line);
    defs.append(pat);
    svg.prepend(defs);
  }

  function clearDrawing() {
    shapes.clearLayers();
    labels.clearLayers();
    routeLayer.clearLayers();
    st.items = [];
    st.fixed = [];
    st.routeFixed = [];
  }

  function draw() {
    clearDrawing();
    const B = model.building(st.b);
    const lv = model.level(B, st.level);
    const floor = L.polygon(lv.outline.map(ll), { renderer, className: `indoor-floor${lv.empty ? " is-empty" : ""}`, interactive: false });
    shapes.addLayer(floor);
    if (lv.empty) {
      labels.addLayer(L.marker(ll(B.centre), { pane: P.labels, interactive: false, keyboard: false, icon: icon(`<span class="indoor-empty-text">${esc(S.notMapped)}</span>`, "indoor-empty") }));
    }
    for (const r of lv.rooms) {
      if (SOLID.has(r.kind)) continue;
      shapes.addLayer(L.polygon(r.pts.map(ll), { renderer, className: "indoor-open", interactive: false }));
    }
    for (const c of lv.corridors) {
      shapes.addLayer(L.polyline(c.pts.map(ll), { renderer, className: `indoor-line${c.access ? " is-private" : ""}`, interactive: false }));
    }
    ensureHatch();
    for (const r of lv.rooms) {
      if (!SOLID.has(r.kind)) continue;
      const selected = st.selected && st.selected.id === r.id;
      const closed = r.use === "closed";
      const poly = L.polygon(r.pts.map(ll), { renderer, className: `indoor-room is-${r.kind}${closed ? " is-closed" : ""}${selected ? " is-selected" : ""}`, bubblingMouseEvents: false, interactive: !closed });
      if (r.kind === "stairs") poly.setStyle({ fillColor: `url(#${hatchId})` });
      poly.on("click", () => opts.onRoom?.(r.ref ?? r.name ?? r.id, r));
      shapes.addLayer(poly);
      if (selected) poly.bringToFront();
      const text = closed ? null : r.ref ?? r.name;
      if (r.kind !== "room" && SVG[r.kind]) {
        const m = L.marker(ll(r.at), { pane: P.labels, interactive: false, keyboard: false, icon: icon(`<span class="indoor-icon" title="${esc(roomLabel(r))}">${SVG[r.kind]}</span>`, `indoor-kind-${r.kind}`) });
        labels.addLayer(m);
        st.items.push({ marker: m, room: r, rank: selected ? 0 : 1, isIcon: true });
      } else if (text) {
        const m = L.marker(ll(r.at), { pane: P.labels, interactive: false, keyboard: false, icon: icon(`<span class="indoor-label-text">${esc(text)}</span>`, `indoor-label${selected ? " is-selected" : ""}`) });
        labels.addLayer(m);
        st.items.push({ marker: m, room: r, rank: selected ? 0 : 2 });
      }
    }
    for (const r of lv.rooms) {
      if (SOLID.has(r.kind) || !(r.name || r.ref)) continue;
      const m = L.marker(ll(r.at), { pane: P.labels, interactive: false, keyboard: false, icon: icon(`<span class="indoor-label-text">${esc(r.name ?? r.ref)}</span>`, "indoor-label is-open") });
      labels.addLayer(m);
      st.items.push({ marker: m, room: r, rank: 3 });
    }
    for (const d of lv.doors) {
      shapes.addLayer(L.circleMarker(ll(d.at), { renderer, radius: 2.5, className: "indoor-door", interactive: false }));
    }
    for (const e of B.entrances) {
      if (e.level !== lv.key) continue;
      const name = e.name ?? (e.kind === "main" ? "Main entrance" : "Entrance");
      const m = L.marker(ll(e.at), { pane: P.marks, interactive: false, keyboard: false, icon: icon(`<span class="indoor-icon" title="${esc(name)}">${SVG.entrance}</span>`, `indoor-entrance${e.public === false || e.kind === "emergency" || e.kind === "exit" ? " is-not-in" : ""}`) });
      labels.addLayer(m);
      st.fixed.push(m);
    }
    drawRoute();
  }

  function drawRoute() {
    routeLayer.clearLayers();
    st.routeFixed = [];
    const r = st.result;
    if (!r || r.building !== st.b) { layoutLabels(); return; }
    for (const seg of r.segments ?? []) {
      if (seg.level !== st.level) continue;
      const pts = seg.pts.map(ll);
      routeLayer.addLayer(L.polyline(pts, { renderer: routeRenderer, className: "indoor-route-casing", interactive: false }));
      routeLayer.addLayer(L.polyline(pts, { renderer: routeRenderer, className: `indoor-route${r.ok ? "" : " is-partial"}`, interactive: false }));
      // the end: a room's door, a way out of the building, or a stair or lift where the way changes floor
      const out = seg.to?.kind === "entrance";
      const end = L.marker(pts.at(-1), { pane: P.marks, interactive: false, keyboard: false, icon: icon(`<span class="indoor-icon" title="${esc(out ? S.exit : S.door)}">${out ? SVG.entrance : SVG.door}</span>`, `indoor-route-end${seg.to?.kind === "room" ? " is-door" : out ? " is-exit" : " is-change"}`) });
      // the start: the door one came in by, or the room one is leaving
      const start = L.marker(pts[0], { pane: P.marks, interactive: false, keyboard: false, icon: icon('<span class="indoor-dot"></span>', `indoor-route-start${seg.from?.kind === "room" ? " is-room" : ""}`) });
      routeLayer.addLayer(end);
      routeLayer.addLayer(start);
      st.routeFixed.push(end, start);
    }
    layoutLabels();
  }

  // Labels: shown only when they fit their room, sit wholly on the map, and do not overlap anything
  // already placed. Entrances and the route's ends are placed first and always shown; then the
  // selected room, symbols, and the larger rooms.
  function layoutLabels() {
    if (!st.b) return;
    const items = st.items.slice().sort((a, b) => a.rank - b.rank || b.room.area - a.room.area || a.room.id.localeCompare(b.room.id));
    const placed = [];
    for (const m of [...st.fixed, ...st.routeFixed]) {
      const el = m.getElement()?.firstElementChild;
      if (el) placed.push(el.getBoundingClientRect());
    }
    const frame = map.getContainer().getBoundingClientRect();
    for (const it of items) {
      const el = it.marker.getElement();
      if (!el) continue;
      const inner = el.firstElementChild;
      el.classList.remove("is-off");
      const box = inner.getBoundingClientRect();
      let ok = true;
      if (it.rank > 0) {
        const pts = it.room.pts.map((p) => map.latLngToContainerPoint(ll(p)));
        const w = Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x));
        const h = Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y));
        ok = box.width <= w * 1.1 + 2 && box.height <= h * 1.2 + 2;
        if (ok) ok = box.left >= frame.left && box.right <= frame.right && box.top >= frame.top && box.bottom <= frame.bottom;
      }
      if (ok) ok = !placed.some((q) => box.left < q.right + 2 && box.right > q.left - 2 && box.top < q.bottom + 2 && box.bottom > q.top - 2);
      if (ok) placed.push(box);
      else el.classList.add("is-off");
    }
  }
  map.on("zoomend moveend viewreset resize", layoutLabels);

  // ---- public ------------------------------------------------------------------------------------
  function groundOf(B) {
    const count = new Map();
    for (const e of B.entrances) if (B.levels.has(e.level) && e.public !== false) count.set(e.level, (count.get(e.level) ?? 0) + 1);
    const withEnt = [...count.keys()].sort((a, b) => count.get(b) - count.get(a) || Math.abs(Number(a)) - Math.abs(Number(b)));
    const mapped = B.levelKeys.filter((k) => !B.levels.get(k).empty);
    return withEnt.find((k) => !B.levels.get(k).empty) ?? (B.levels.has("0") ? "0" : mapped[0] ?? B.levelKeys[0]);
  }

  function show(buildingId, level, o = {}) {
    const B = model.building(buildingId);
    if (!B) return null;
    const changed = st.b !== B.id;
    if (changed) { st.selected = null; st.result = null; }
    if (st.stacked && !o.keepStack) closeStack();
    st.b = B.id;
    st.level = level != null && B.levels.has(String(level)) ? String(level) : changed || !B.levels.has(st.level) ? groundOf(B) : st.level;
    if (!map.hasLayer(shapes)) { shapes.addTo(map); labels.addTo(map); routeLayer.addTo(map); }
    if (!panel.parentNode) floorControl.addTo(map);
    if (noteControl && !note.parentNode) noteControl.addTo(map);
    drawPanel();
    drawNote();
    draw();
    if (o.fit) map.fitBounds(bounds(B.id), { padding: [24, 24], maxZoom: o.maxZoom ?? 20 });
    return { building: B.id, level: st.level };
  }

  function hide() {
    closeStack();
    clearDrawing();
    shapes.remove(); labels.remove(); routeLayer.remove();
    floorControl.remove();
    delete panel.dataset.building;
    if (noteControl) noteControl.remove();
    else { note.textContent = ""; note.hidden = true; }
    st.b = null; st.level = null; st.selected = null; st.result = null;
  }

  function highlight(ref) {
    if (!st.b) return null;
    if (ref == null) { st.selected = null; draw(); return null; }
    const hit = typeof ref === "string" ? model.findRoom(st.b, ref) : { level: ref.level, room: ref };
    if (!hit) { st.selected = null; draw(); return null; }
    st.selected = hit.room;
    if (hit.level !== st.level) show(st.b, hit.level);
    else draw();
    return { level: hit.level, room: hit.room };
  }

  function route(result) {
    st.result = result && result.segments ? result : null;
    if (st.result && st.b === st.result.building && st.result.segments.length && !st.result.segments.some((s) => s.level === st.level)) {
      show(st.b, st.result.segments[0].level);
    } else drawRoute();
    if (st.stacked) renderStack();
    return st.result ? [...new Set(st.result.segments.map((s) => s.level))] : [];
  }

  // ---- stacked floors -------------------------------------------------------------------------------
  // Every mapped floor at once, as tilted planes one above the other (lowest at the bottom): rooms drawn
  // lightly, the room looked for, the way in, and the stairs and lifts strong, the route on each floor it
  // uses and a vertical line where it changes floor. A preview to look at before walking; tapping a floor
  // goes back to the flat map on that floor. Plain SVG, projected here by hand.
  const stackEl = L.DomUtil.create("div", "indoor-stack");
  stackEl.hidden = true;
  stackEl.setAttribute("role", "region");
  L.DomEvent.disableClickPropagation(stackEl);
  L.DomEvent.disableScrollPropagation(stackEl);
  L.DomEvent.on(stackEl, "click", (ev) => {
    const hit = ev.target.closest?.("[data-level]");
    if (!hit) return;
    L.DomEvent.stop(ev); // the stack is emptied by this click; the map must not take it as a tap on a building
    const lv = hit.getAttribute("data-level");
    show(st.b, lv);
    opts.onFloor?.(st.b, lv);
  });
  const onKey = (ev) => { if (ev.key === "Escape" && st.stacked) { closeStack(); drawPanel(); } };

  function stack(open = !st.stacked) {
    if (!st.b) return false;
    const B = model.building(st.b);
    if (open && model.levels(B).filter((l) => !l.empty).length < 2) open = false;
    if (open) {
      st.stacked = true;
      if (!stackEl.parentNode) map.getContainer().appendChild(stackEl);
      stackEl.hidden = false;
      document.addEventListener("keydown", onKey);
      renderStack();
    } else closeStack();
    drawPanel();
    return st.stacked;
  }

  function closeStack() {
    st.stacked = false;
    stackEl.hidden = true;
    stackEl.replaceChildren();
    document.removeEventListener("keydown", onKey);
  }

  function renderStack() {
    const B = model.building(st.b);
    const levels = model.levels(B).filter((l) => !l.empty); // lowest first
    const size = map.getSize();
    const big = document.body.classList.contains("big");
    const padL = big ? 92 : 74, padR = 66, padT = 14, padB = big ? 40 : 32;
    const W = Math.max(120, size.x - padL - padR);
    const H = Math.max(160, size.y - padT - padB);
    const all = levels.flatMap((l) => l.outline);
    // turn the footprint so it is widest and shallowest, then a little more so the planes read as tilted
    let a0 = 0, best = Infinity;
    for (let a = 0; a < 180; a += 3) {
      const r = (a * Math.PI) / 180;
      let v0 = Infinity, v1 = -Infinity;
      for (const [x, y] of all) { const v = x * Math.sin(r) + y * Math.cos(r); if (v < v0) v0 = v; if (v > v1) v1 = v; }
      if (v1 - v0 < best) { best = v1 - v0; a0 = a; }
    }
    const phi = ((a0 + 18) * Math.PI) / 180;
    const K = 0.48; // how flat the planes look
    const rot = ([x, y]) => [x * Math.cos(phi) - y * Math.sin(phi), (x * Math.sin(phi) + y * Math.cos(phi)) * K];
    let u0 = Infinity, u1 = -Infinity, w0 = Infinity, w1 = -Infinity;
    for (const p of all) { const [u, w] = rot(p); u0 = Math.min(u0, u); u1 = Math.max(u1, u); w0 = Math.min(w0, w); w1 = Math.max(w1, w); }
    const n = levels.length;
    const RISE = 0.72; // each floor sits this share of a plane's depth above the one below
    let s = Math.min(W / (u1 - u0), H / ((w1 - w0) * (1 + RISE * (n - 1))));
    let gap = (w1 - w0) * s * RISE;
    const minGap = big ? 56 : 46; // room for a floor's label and a finger
    if (n > 1 && gap < minGap) { gap = minGap; s = Math.min(W / (u1 - u0), (H - gap * (n - 1)) / (w1 - w0)); }
    const depth = (w1 - w0) * s;
    const top = padT + (H - depth - gap * (n - 1)) / 2;
    const left = padL + (W - (u1 - u0) * s) / 2;
    const P = (p, i) => { const [u, w] = rot(p); return [left + (u - u0) * s, top + (n - 1 - i) * gap + (w - w0) * s]; };
    const pts = (list, i) => list.map((p) => P(p, i).map((v) => v.toFixed(1)).join(",")).join(" ");
    const r = st.result && st.result.building === B.id ? st.result : null;
    const dest = st.selected ?? (r ? levels.flatMap((l) => l.rooms).find((x) => x.id === r.to?.id) : null);
    const shafts = new Set(B.connectors.map((c) => c.room).filter(Boolean));
    let svg = "";
    levels.forEach((lv, i) => {
      let g = `<g class="stk-floor${lv.key === st.level ? " is-current" : ""}" data-level="${esc(lv.key)}" style="--i:${i}">`;
      g += `<polygon class="stk-plane" points="${pts(lv.outline, i)}"/>`;
      for (const room of lv.rooms) {
        if (!SOLID.has(room.kind)) continue;
        const isDest = dest && dest.id === room.id && dest.level === lv.key;
        const lift = room.kind === "elevator" || (room.kind === "stairs" && shafts.has(room.id));
        const cls = isDest ? "stk-dest" : lift ? `stk-${room.kind === "elevator" ? "lift" : "stairs"}` : room.kind === "stairs" ? "stk-steps" : room.use === "closed" ? "stk-closed" : "stk-room";
        g += `<polygon class="${cls}" points="${pts(room.pts, i)}"/>`;
      }
      for (const seg of r?.segments ?? []) {
        if (seg.level !== lv.key) continue;
        g += `<polyline class="stk-route-casing" points="${pts(seg.pts, i)}"/><polyline class="stk-route${r.ok ? "" : " is-partial"}" points="${pts(seg.pts, i)}"/>`;
      }
      if (r?.from && r.from.level === lv.key) {
        const [x, y] = P(r.from.at, i);
        g += `<circle class="stk-start" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${big ? 7 : 6}"/>`;
      }
      if (dest && dest.level === lv.key) {
        const [x, y] = P(dest.at, i);
        g += `<circle class="stk-dest-dot" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${big ? 6 : 5}"/>`;
      }
      svg += `${g}</g>`;
    });
    // where the way changes floor: a vertical line at the stair or lift
    const segs = r?.segments ?? [];
    for (let k = 1; k < segs.length; k += 1) {
      const ia = levels.findIndex((l) => l.key === segs[k - 1].level), ib = levels.findIndex((l) => l.key === segs[k].level);
      if (ia < 0 || ib < 0) continue;
      const a = P(segs[k - 1].pts.at(-1), ia), b = P(segs[k].pts[0], ib);
      svg += `<line class="stk-rise-casing" x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}"/><line class="stk-rise" x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}"/>`;
    }
    // which way is north, since the planes are turned
    const nv = [rot([0, -1])[0] * s, rot([0, -1])[1] * s];
    const nl = Math.hypot(nv[0], nv[1]) || 1;
    const nx = padL - 40, ny = size.y - padB - 4;
    const tip = [nx + (nv[0] / nl) * 16, ny + (nv[1] / nl) * 16];
    svg += `<g class="stk-north" aria-hidden="true"><line x1="${nx}" y1="${ny}" x2="${tip[0].toFixed(1)}" y2="${tip[1].toFixed(1)}"/><text x="${(nx + (nv[0] / nl) * 26).toFixed(1)}" y="${(ny + (nv[1] / nl) * 26 + 4).toFixed(1)}">${esc(S.north)}</text></g>`;
    const labels = levels.map((lv, i) => {
      const y = top + (n - 1 - i) * gap + depth / 2;
      const isDest = dest && dest.level === lv.key;
      const isStart = r?.from && r.from.level === lv.key;
      return `<button type="button" class="stk-label${isDest ? " is-dest" : ""}${isStart ? " is-start" : ""}${lv.key === st.level ? " is-current" : ""}" data-level="${esc(lv.key)}" style="top:${y.toFixed(1)}px" aria-label="${esc(S.floor(lv.label))}">${esc(lv.label)}</button>`;
    }).join("");
    const credits = [...new Set(levels.map((l) => l.source?.credit).filter(Boolean))].join(" · ");
    stackEl.setAttribute("aria-label", S.floors(B.name));
    stackEl.innerHTML = `<svg class="stk-svg" width="${size.x}" height="${size.y}" viewBox="0 0 ${size.x} ${size.y}" role="img" aria-label="${esc(S.floors(B.name))}">${svg}</svg>${labels}<p class="stk-credit">${esc(credits)}</p>`;
  }
  map.on("resize", () => { if (st.stacked) renderStack(); });

  function bounds(buildingId) {
    const B = model.building(buildingId);
    return B ? L.latLngBounds(B.outline.map(ll)) : null;
  }

  return {
    model,
    has: (buildingId) => model.has(buildingId),
    show,
    hide,
    highlight,
    route,
    bounds,
    levelsOf: (buildingId) => model.levels(buildingId).map((l) => ({ key: l.key, label: l.label, name: l.name ?? "", empty: l.empty, rooms: l.rooms.filter((r) => SOLID.has(r.kind)).length, source: l.source.credit })),
    current: () => (st.b ? { building: st.b, level: st.level, selected: st.selected ? st.selected.ref ?? st.selected.name ?? st.selected.id : null, stacked: st.stacked } : null),
    stack,
    isStacked: () => st.stacked,
    relayout: layoutLabels,
    destroy() { hide(); map.off("zoomend moveend viewreset resize", layoutLabels); },
  };
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
