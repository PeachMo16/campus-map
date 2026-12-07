// The explanation page shows one live number, so a reader can see that the counting is real
// and how little it holds: how many times place cards have been opened, across everyone.
import { hasServer, shared } from "./space.js";

const el = document.getElementById("live");
try {
  const r = await (await fetch(await shared("/api/popular"))).json();
  if (r.ok && el) el.textContent = `Right now the only popularity figure the page keeps reads: ${r.total} place card(s) opened in the last 30 days. Nothing is called “popular” until there are ${r.minSample}.`;
} catch {
  /* opened as a file or from a static host: there is no counter to show */
}

// A copy served as plain files has no server behind it. Everything that runs on the phone works there;
// everything that would be sent in is switched off, and this page says so instead of promising it.
if (!(await hasServer())) {
  const note = document.getElementById("static-note");
  if (note) note.hidden = false;
  for (const link of document.querySelectorAll('a[href$="data.html"], a[href$="review.html"]')) link.replaceWith(document.createTextNode(link.textContent));
}
