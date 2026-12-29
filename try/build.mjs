import {readFileSync,writeFileSync} from 'node:fs';
import {editorHTML} from './make-editor.mjs';
const url=f=>new URL(f,import.meta.url);
const read=f=>readFileSync(url(f),'utf8');
const editor=editorHTML();
const code=['../lib/indoor.mjs','planner.mjs','labels.js','ui.js','edit-host.js'].map(read).join('\n')
  .replace(/^import .*;$/gm,'').replace(/^export /gm,'');
if (/<\/script/i.test(code)) throw Error('Unexpected script end');
const literal=JSON.stringify(editor).replaceAll('<','\\u003c');
const output=read('page.html')
  .replace('</style>', () => read('theme.css') + '</style>').replace('/* APP */',()=>code.replace('/* EDITOR_HTML */',()=>literal));
for (const [file,content] of [['editor.html',editor],['index.html',output]]){
  if(process.argv.includes('--check')) {
    if(read(file)!==content) throw Error('Run node build.mjs to update '+file);
  } else writeFileSync(url(file),content);
}
