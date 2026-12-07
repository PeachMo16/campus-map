// Two questions every page of the campus edition asks once, before it does anything else.
//
// 1. Is there a server behind this page at all? On a static host (files only) there is none: the
//    map, the search, the routes and the walk recorder all run on the phone, but nothing can be
//    sent in, so the page does not offer to.
// 2. If there is, does it keep the campus edition's counters, rooms and reports in a drawer of
//    their own (called "uoft"), apart from any other site it serves? Then calls carry "a=uoft".
const SPACE = "a=uoft";
const ping = /^https?:$/.test(location.protocol)
  ? fetch(`/api/ping?${SPACE}`).then((r) => r.json()).then((j) => ({ up: typeof j === "object" && j !== null, own: j.airport === "uoft" })).catch(() => ({ up: false, own: false }))
  : Promise.resolve({ up: false, own: false });

/** True when a server answers behind this page. False on a static host or when opened as a file. */
export const hasServer = async () => (await ping).up;
/** True when that server keeps the campus's numbers apart. The data page says so. */
export const hasOwnDrawer = async () => (await ping).own;
/** The address of a shared-API call, in the campus's own drawer when there is one. Not for /api/campus/…, which is the campus's own already. */
export async function shared(path) {
  return (await ping).own ? `${path}${path.includes("?") ? "&" : "?"}${SPACE}` : path;
}
