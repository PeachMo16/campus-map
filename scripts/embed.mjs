// Keep the public module and single-file editor in sync. The original classroom model remains independent.
import {readFileSync,writeFileSync} from 'node:fs';
const file=name=>new URL(name,import.meta.url);
const page=file('../docs/route.html');
const html=readFileSync(page,'utf8');
const body=readFileSync(file('../lib/indoor.mjs'),'utf8').replace(/^export /gm,'');
const section=/<script id="indoor-engine">[\s\S]*?<\/script>/;
if(!section.test(html)) throw new Error('Missing indoor-engine element');
const style=readFileSync(file('../docs/yabbi-lake.css'),'utf8');
const sprite=/<style id="yabbi-lake">[\s\S]*?<\/style>/;
if(!sprite.test(html)) throw new Error('Missing Yabbi stylesheet');
const updated=html.replace(sprite,()=>'<style id="yabbi-lake">\n'+style+'</style>').replace(section,()=>'<script id="indoor-engine">\n'+body+'</script>');
if(process.argv.includes('--check')){
  if(html!==updated) throw new Error('Run node scripts/embed.mjs');
} else {
  writeFileSync(page,updated);
}
