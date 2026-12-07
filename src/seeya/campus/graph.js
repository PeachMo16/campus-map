// Seeya campus page: walking distances over the mapped path network.
//
// The base file (ui/seeya-campus/osm-kcc-base.js) carries every footway, path,
// plaza and street OpenStreetMap volunteers have drawn around King's College
// Circle, cut where they meet. A walk between two places is the shortest way
// through that network, so the metres shown are metres of mapped path, not a
// straight line across lawns and buildings.
//
// What this cannot know: whether a door is open, whether a path is fenced off
// for the ceremony, how crowded it is. The page says so next to every number.

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Cumulative distance at each vertex of a polyline. */
function measure(pts) {
  const at = [0];
  for (let i = 1; i < pts.length; i += 1) at.push(at[i - 1] + dist(pts[i - 1], pts[i]));
  return at;
}

/** The part of a polyline between two distances from its start (from may exceed to: the piece comes back reversed). */
export function slice(pts, from, to) {
  if (from > to) return slice(pts, to, from).reverse();
  const at = measure(pts);
  const point = (d) => {
    for (let i = 1; i < pts.length; i += 1) {
      if (d <= at[i] || i === pts.length - 1) {
        const len = at[i] - at[i - 1];
        const t = len === 0 ? 0 : Math.max(0, Math.min(1, (d - at[i - 1]) / len));
        return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
      }
    }
    return pts[0];
  };
  const out = [point(from)];
  for (let i = 1; i < pts.length - 1; i += 1) if (at[i] > from && at[i] < to) out.push(pts[i]);
  out.push(point(to));
  return out;
}

/**
 * @param {object} base  the generated OSM_KCC base
 */
export function buildGraph(base) {
  const { nodes, edges, kinds } = base.net;
  // An edge's drawn line is simplified, so its drawn length can be a little
  // shorter than the surveyed length stored with it. Positions along an edge
  // are kept as fractions and multiplied by the surveyed length.
  const drawn = edges.map((e) => measure(e[4]).at(-1) || 1);
  const adj = nodes.map(() => []);
  edges.forEach((e, i) => {
    adj[e[0]].push({ to: e[1], i });
    adj[e[1]].push({ to: e[0], i });
  });

  // Volunteers sometimes draw a short path that touches nothing else. A place
  // must never be attached to one of those islands, or every walk from it
  // would come back "no way through". Only the one big connected piece counts.
  const piece = new Int32Array(nodes.length).fill(-1);
  let main = -1;
  let mainSize = 0;
  for (let start = 0, id = 0; start < nodes.length; start += 1) {
    if (piece[start] !== -1 || !adj[start].length) continue;
    let size = 0;
    const queue = [start];
    piece[start] = id;
    while (queue.length) {
      const u = queue.pop();
      size += 1;
      for (const { to } of adj[u]) if (piece[to] === -1) { piece[to] = id; queue.push(to); }
    }
    if (size > mainSize) { mainSize = size; main = id; }
    id += 1;
  }

  // Buildings, for "can you walk straight there": a quad or a plaza is open
  // ground even where nobody has drawn a path across it.
  const walls = base.buildings.map((b) => b.pts);
  const crosses = (p, q, a, b) => {
    const d = (q[0] - p[0]) * (b[1] - a[1]) - (q[1] - p[1]) * (b[0] - a[0]);
    if (d === 0) return false;
    const t = ((a[0] - p[0]) * (b[1] - a[1]) - (a[1] - p[1]) * (b[0] - a[0])) / d;
    const u = ((a[0] - p[0]) * (q[1] - p[1]) - (a[1] - p[1]) * (q[0] - p[0])) / d;
    return t > 0 && t < 1 && u > 0 && u < 1;
  };
  const within = (p, ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const a = ring[i];
      const b = ring[j];
      if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  };
  /** True when no mapped building stands between two points. */
  function openBetween(p, q) {
    const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    for (const ring of walls) {
      if (within(mid, ring)) return false;
      for (let i = 1; i < ring.length; i += 1) if (crosses(p, q, ring[i - 1], ring[i])) return false;
    }
    return true;
  }

  /** Nearest point on the network to a position. Steps are skipped when the caller avoids them. */
  function snap(p, { avoidSteps = false } = {}) {
    let best = null;
    edges.forEach((e, i) => {
      if (piece[e[0]] !== main) return;
      if (avoidSteps && e[3] === kinds.steps) return;
      const pts = e[4];
      let walked = 0;
      for (let k = 1; k < pts.length; k += 1) {
        const a = pts[k - 1];
        const b = pts[k];
        const len = dist(a, b);
        const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len)));
        const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const off = dist(p, q);
        if (!best || off < best.off) best = { i, f: (walked + len * t) / drawn[i], at: q, off };
        walked += len;
      }
    });
    return best;
  }

  /**
   * Shortest walk between two positions.
   * @returns {{ok: true, metres: number, pts: number[][], steps: number, off: number} | {ok: false, reason: string}}
   *   metres  along the network plus the two short hops from each position to its nearest path
   *   steps   how many mapped flights of steps the walk uses
   *   off     the longer of those two hops; a large value means a place is far from any mapped path
   */
  function route(from, to, opts = {}) {
    const along = alongPaths(from, to, opts);
    // Across open ground: only for short hops, and only when the map shows no
    // building in the way. Counted a little longer than the straight line,
    // because nobody walks one.
    const straight = dist(from, to);
    if (straight <= OPEN_MAX && openBetween(from, to)) {
      const metres = Math.max(1, Math.round(straight * OPEN_FACTOR));
      if (!along.ok || metres < along.metres) return { ok: true, metres, pts: [from, to], steps: 0, off: 0, via: "open" };
    }
    return along.ok ? { ...along, via: "paths" } : along;
  }

  function alongPaths(from, to, { avoidSteps = false } = {}) {
    const a = snap(from, { avoidSteps });
    const b = snap(to, { avoidSteps });
    if (!a || !b) return { ok: false, reason: "no_network" };
    const hop = a.off + b.off;
    const off = Math.max(a.off, b.off);
    const len = (i) => edges[i][2];
    if (a.i === b.i) {
      const along = Math.abs(a.f - b.f) * len(a.i);
      return { ok: true, metres: Math.round(along + hop), pts: [from, ...slice(edges[a.i][4], a.f * drawn[a.i], b.f * drawn[a.i]), to], steps: edges[a.i][3] === kinds.steps ? 1 : 0, off: Math.round(off) };
    }
    // Dijkstra from both ends of the starting edge.
    const best = new Float64Array(nodes.length).fill(Infinity);
    const prev = new Int32Array(nodes.length).fill(-1); // edge index used to reach a node
    const heap = [];
    const push = (d, n) => {
      heap.push([d, n]);
      let k = heap.length - 1;
      while (k > 0) {
        const up = (k - 1) >> 1;
        if (heap[up][0] <= heap[k][0]) break;
        [heap[up], heap[k]] = [heap[k], heap[up]];
        k = up;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let k = 0;
        for (;;) {
          const l = k * 2 + 1;
          const r = l + 1;
          let m = k;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === k) break;
          [heap[m], heap[k]] = [heap[k], heap[m]];
          k = m;
        }
      }
      return top;
    };
    const ea = edges[a.i];
    best[ea[0]] = a.f * len(a.i);
    best[ea[1]] = (1 - a.f) * len(a.i);
    prev[ea[0]] = -2; // reached straight from the start
    prev[ea[1]] = -2;
    push(best[ea[0]], ea[0]);
    push(best[ea[1]], ea[1]);
    while (heap.length) {
      const [d, u] = pop();
      if (d > best[u]) continue;
      for (const { to: v, i } of adj[u]) {
        if (avoidSteps && edges[i][3] === kinds.steps) continue;
        const nd = d + len(i);
        if (nd < best[v]) {
          best[v] = nd;
          prev[v] = i;
          push(nd, v);
        }
      }
    }
    const eb = edges[b.i];
    const viaStart = best[eb[0]] + b.f * len(b.i);
    const viaEnd = best[eb[1]] + (1 - b.f) * len(b.i);
    const total = Math.min(viaStart, viaEnd);
    if (!Number.isFinite(total)) return { ok: false, reason: "not_connected" };

    // Walk back from the destination to draw the line and count steps.
    let node = viaStart <= viaEnd ? eb[0] : eb[1];
    const tail = slice(eb[4], (node === eb[0] ? 0 : 1) * drawn[b.i], b.f * drawn[b.i]);
    const pieces = [tail];
    let steps = eb[3] === kinds.steps ? 1 : 0;
    while (prev[node] >= 0) {
      const e = edges[prev[node]];
      if (e[3] === kinds.steps) steps += 1;
      const forward = e[1] === node; // walked from e[0] to e[1]
      pieces.push(forward ? e[4] : [...e[4]].reverse());
      node = forward ? e[0] : e[1];
    }
    if (ea[3] === kinds.steps) steps += 1;
    pieces.push(slice(ea[4], a.f * drawn[a.i], (node === ea[0] ? 0 : 1) * drawn[a.i]));
    const pts = [from];
    for (const piece of pieces.reverse()) for (const p of piece) if (dist(p, pts.at(-1)) > 0.05) pts.push(p);
    pts.push(to);
    return { ok: true, metres: Math.round(total + hop), pts, steps, off: Math.round(off) };
  }

  return { route, snap, openBetween, size: { nodes: nodes.length, edges: edges.length, connected: mainSize } };
}

// "Across open ground" applies to hops no longer than this, counted this much
// longer than the straight line.
export const OPEN_MAX = 150;
export const OPEN_FACTOR = 1.15;

// Conservative on purpose: someone in a gown, with
// family, on a crowded day. An estimate that is too long costs a minute; one
// that is too short costs trust.
export const PACE = { slow: 40, usual: 70 }; // metres per minute

export const minutes = (metres, pace = "slow") => Math.max(1, Math.ceil(metres / (PACE[pace] ?? PACE.slow)));
