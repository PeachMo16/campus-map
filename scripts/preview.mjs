// Build the README's before/after illustration from the same cutaway and route as the offline page.
import { readFileSync, writeFileSync } from 'node:fs';
const read = file => readFileSync(new URL(file,import.meta.url),'utf8');
const html = read('../docs/route.html');
const model = html.match(/<script id="model-code">([\s\S]+?)<\/script>/)[1];
const { trip, defaults, points, clock } = Function(model + '\nreturn {trip, defaults, points, clock};')();
const drawing = html.match(/<svg class="scene"[^>]+>([\s\S]+?)<\/svg>/)[1];
const styles = html.split('\n').filter(line => line.startsWith('.scene')).join('\n').replace(/animation:[^}]+/g,'')
  .replace('var(--ink)','#172b55').replace('var(--mono)','monospace');
function panel(failed) {
  const { route, arrival } = trip({...defaults(),westOut:failed});
  const path = 'M'+route.nodes.map(id=>points[id].join(' ')).join('L');
  const line = ['cut','','dots'].map(cls=>`<path d="${path}" class="mainPath ${cls}"/>`).join('');
  const scene = drawing.replace('<g id="route"></g>',line)
    .replace('id="west"', failed ? 'id="west" class="off"' : 'id="west"')
    .replaceAll('href="#','xlink:href="#')
    .replace('id="steps"', 'id="steps" class="disabled"')
    .replace(/id="([^"]+)"/g,`id="${failed ? 'e' : 'w'}-$1"`)
    .replace(/(href="|url\()#/g,`$1#${failed ? 'e' : 'w'}-`);
  const label = failed ? 'West lift closed' : 'Both lifts running';
  return `<g transform="translate(${failed ? 782 : 10} 10)">
    <g class="scene">${scene}</g>
    <rect width="752" y="480" height="86" fill="#1b3973"/>
    <text x="25" y="535" fill="#f5f8ff">${label}</text>
    <text x="723" y="535" text-anchor="end" fill="${failed ? '#ffb29d' : '#ffda80'}">${clock(defaults().now)} → ${clock(arrival)}</text>
  </g>`;
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1544" height="586" viewBox="0 0 1544 586" role="img">
<title>Room 204 by the west entrance and by the east entrance</title>
<style>text{font-family:Arial,sans-serif}svg{font:bold 33px Arial,sans-serif}
${styles}
</style>
<rect width="1544" height="586" fill="#f5f8ff"/>
${panel(false)}
${panel(true)}
</svg>\n`;
if(process.argv.includes('--check')){
  if(read('../docs/preview.svg')!==svg) throw new Error('Run node scripts/preview.mjs to update the preview.');
} else {
  writeFileSync(new URL('../docs/preview.svg',import.meta.url),svg);
}
