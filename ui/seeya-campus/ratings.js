// Stars and "order this" for places to eat, as the page asks for them. Every call returns plain
// data and never throws. On a static host (no server behind the page) nothing is asked and nothing
// is sent: loadRatings gives an empty object and rate says why it did nothing.
//
//   const ratings = await loadRatings(["uoft-p-n123", "uoft-p-n456"]);
//   ratings["uoft-p-n123"]  → { n: 7, enough: true, stars: 4.3, dishes: [{ text: "beef noodle soup", n: 3 }] }
//                             { n: 2, enough: false, minSample: 5 }   (too few to say anything yet)
//   await rate("uoft-p-n123", 5, "beef noodle soup") → { ok: true, replaced: false, dish: "pending" }

import { hasServer } from "./space.js";

/** The longest dish name the server takes. Use it as the input's maxlength. */
export const DISH_MAX = 40;
const BATCH = 60; // the server answers for at most this many places per call

/**
 * The rating summary of each place that has one, keyed by place id. Places the server does not
 * know are left out. An empty object when there is no server or it cannot be reached.
 * @param {string[]} placeIds
 * @returns {Promise<Record<string, { n: number, enough: boolean, stars?: number, dishes?: { text: string, n: number }[] }>>}
 */
export async function loadRatings(placeIds) {
  const out = {};
  try {
    const ids = [...new Set((Array.isArray(placeIds) ? placeIds : [placeIds]).filter((id) => typeof id === "string" && id))];
    if (!ids.length || !(await hasServer())) return out;
    for (let i = 0; i < ids.length; i += BATCH) {
      const q = ids.slice(i, i + BATCH).map(encodeURIComponent).join(",");
      const res = await fetch(`/api/campus/ratings/top?ids=${q}`, { headers: { accept: "application/json" } });
      const data = await res.json();
      if (data?.ok && data.places && typeof data.places === "object") Object.assign(out, data.places);
    }
  } catch { /* offline, or the server is gone: show no stars rather than an error */ }
  return out;
}

/**
 * Sends one rating. Stars count at once; a dish name is shown only after a person has read it.
 * Rating the same place again within 30 days replaces the earlier rating.
 * @param {string} place
 * @param {number} stars   a whole number from 1 to 5
 * @param {string} [dish] what to order, at most DISH_MAX characters
 * @returns {Promise<{ ok: true, replaced: boolean, dish: null | "pending" | "approved" | "not_kept" } | { ok: false, error: string }>}
 *   errors: "no_server", "offline", "bad_place", "bad_stars", "bad_dish", "long_dish", "slow_down", "full"
 */
export async function rate(place, stars, dish) {
  try {
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) return { ok: false, error: "bad_stars" };
    const name = typeof dish === "string" ? dish.trim() : "";
    if (name.length > DISH_MAX) return { ok: false, error: "long_dish" };
    if (!(await hasServer())) return { ok: false, error: "no_server" };
    const res = await fetch("/api/campus/ratings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(name ? { place, stars, dish: name } : { place, stars }) });
    const data = await res.json().catch(() => null);
    if (data && typeof data.ok === "boolean") return data;
    return { ok: false, error: res.status === 429 ? "slow_down" : "failed" };
  } catch {
    return { ok: false, error: "offline" };
  }
}
