// Reuse the editor and the matching routing library without its old demo or navigation.
import {readFileSync} from 'node:fs';
const read=f=>readFileSync(new URL(f,import.meta.url),'utf8');
function between(s,a,b) {
  const start=s.indexOf(a),end=s.indexOf(b,start+a.length);
  if(start<0 || end<0)throw Error('Editor markup changed at '+a);
  return s.slice(start+a.length,end);
}
export function editorHTML(){
  const old=read('../docs/route.html');
  const css=between(old,'<style>','</style>');
  const markup=between(old,'<section id="editor" hidden>','</section>')
    .replace('<button class="mapBtn" id="back"></button>','<div class="mapButtons"><button class="mapBtn" id="back"></button><button class="mapBtn primary" id="apply"></button></div>')
    .replace('<p id="privacy"', '<p id="draftHint" class="hint"></p><p id="privacy"');
  const edit=between(old,'<script id="indoor-engine">','  function switchView(editing) {').split('<script>').at(-1)
    .replace(/^    text\('(?:back|openEditor)',.*$/gm,'');
  const lib=read('../lib/indoor.mjs').replace(/^export /gm,'');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">
<title>Seeya · 路线编辑器</title>
<style>
${css}
[hidden]{display:none!important}
#editor{padding-top:0}
nav{min-height:50px}
.studioHead{position:sticky;top:0;z-index:10;background:var(--paper);padding:8px 0;margin:0 0 4px}
#editTitle{font:650 clamp(17px,3vw,24px)/1.25 system-ui;letter-spacing:0}
#privacy{margin-top:4px}
#draftHint{color:var(--ink);margin-top:8px}
#editor .mapBtn,#editor .studioMode,#editor select,#editor input:not([type=checkbox]){min-height:42px}
#editor select,#editor input:not([type=checkbox]){font-size:16px;max-width:100%}
#editor .actions{margin:0}
@media(max-width:560px){
#editTitle{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
.studioHead .mapButtons{width:100%;justify-content:space-between}
.studioHead .mapBtn{flex:1}
}
${read('theme.css')}
:root{--pine:#066457;--sub:#416362;--lime:#ffdc79;--red:#a63430}
</style>
</head>
<body>
<nav><div class="brand">Seeya</div><div class="tools"><button id="en" lang="en">EN</button><button id="zh" lang="zh">中文</button></div></nav>
<main><section id="editor">${markup}</section></main>
<script type="application/json" id="context">null</script>
<script>
'use strict';
const host=JSON.parse(document.getElementById('context').textContent);
const $=id=>document.getElementById(id);
let zh=(host?.lang??new URLSearchParams(location.search).get('lang'))!=='en';
const t=(en,cn)=>zh?cn:en;
const text=(id,en,cn)=>$(id).textContent=t(en,cn);
const mins=n=>n+t(' min',' 分钟'),secs=n=>n+t(' s',' 秒'),metres=n=>n+t(' m',' 米');
${lib}
${edit}
${read('editor-controls.js')}
</script>
</body>
</html>
`;
}
