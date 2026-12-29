// jsdom does not load srcdoc or implement dialogs. Exercise each actual document
// in a distinct window and emulate only the delivery and dialog boundaries.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {JSDOM,VirtualConsole}=require(process.argv[2]?resolve(process.argv[2]):'jsdom');
const read=f=>readFileSync(new URL(f,import.meta.url),'utf8');
for(const lang of ['zh','en']){
  const errors=[],events=new VirtualConsole();
  events.on('jsdomError',e=>errors.push(e.message));
  const conf={runScripts:'dangerously',virtualConsole:events};
  const page=new JSDOM(read('index.html'),{...conf,url:'file:///test/index.html?lang='+lang,
    beforeParse(w){
      w.HTMLElement.prototype.scrollIntoView=()=>{};
      w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
      w.HTMLDialogElement.prototype.close=function(){this.open=false;};
    }});
  const w=page.window, get=id=>w.document.getElementById(id);
  assert.deepEqual(errors,[]);
  get('late').click();get('note').value='Question A';get('note').dispatchEvent(new w.Event('input'));
  get('editor').click();
  const dialog=get('drawingDialog'),frame=get('drawingFrame');
  assert.equal(dialog.open,true);
  const messages=[];
  const bridge={postMessage(payload,target){
    assert.equal(target,'*');messages.push(payload);
    dispatch(payload);
  }};
  function dispatch(data,source=frame.contentWindow,origin='null'){
    w.dispatchEvent(new w.MessageEvent('message',{data,source,origin}));
  }
  const pane=new JSDOM(frame.srcdoc,{...conf,url:'about:srcdoc',beforeParse(c){
    c.HTMLElement.prototype.scrollIntoView=()=>{};
    Object.defineProperty(c,'parent',{value:bridge});
  }});
  const child=pane.window, ed=id=>child.document.getElementById(id);
  assert.deepEqual(errors,[]);
  assert.equal(child.document.documentElement.lang,lang==='en'?'en':'zh-CN');
  assert.equal(ed('demo'),null);assert.equal(messages[0].kind,'ready');
  assert.equal(get('editorLoading').hidden,true);
  const back={...messages[0],kind:'back'};
  dispatch(back,w);
  dispatch(back,frame.contentWindow,'https://example.org');
  dispatch({...back,token:'bad'});
  assert.equal(dialog.open,true);
  dispatch({...back,kind:'use',map:{format:'invalid'}});
  assert.equal(dialog.open,true);
  assert.match(get('suggest').textContent,/09:50/);
  ed('apply').click();assert.ok(ed('notice').textContent);
  const press=key=>ed('pad').dispatchEvent(new child.KeyboardEvent('keydown',{key,bubbles:true,shiftKey:true}));
  press('Enter');assert.equal(ed('pins').childElementCount,1);
  ed('back').click();
  assert.equal(dialog.open,false);
  assert.equal(get('draftNote').hidden,false);
  assert.match(get('suggest').textContent,/09:50/);
  get('sample').click();
  assert.match(get('suggest').textContent,/09:55/);
  assert.equal(get('plans').hidden,true);
  get('sample').click();
  assert.equal(get('plans').hidden,false);
  assert.equal(get('note').value,'Question A');
  get('editor').click();
  assert.equal(dialog.open,true);
  assert.equal(ed('pins').childElementCount,1);
  press('ArrowRight');press('Enter');
  ed('pointName').value='</script><b>Label</b>';
  ed('pointName').dispatchEvent(new child.Event('change'));
  ed('apply').click();
  assert.equal(dialog.open,false);
  assert.match(get('source').textContent,/我画的地图|My drawing/);
  assert.equal(get('note').value,'Question A');
  assert.ok(get('course').textContent.includes('</script><b>Label</b>'));
  assert.equal(get('course').querySelector('b'),null);
  get('undoMap').click();
  assert.match(get('suggest').textContent,/09:50/);
  assert.equal(get('note').value,'Question A');
  get('editor').click();
  const cancel=new w.Event('cancel',{cancelable:true});dialog.dispatchEvent(cancel);
  assert.equal(dialog.open,false);assert.equal(cancel.defaultPrevented,true);
  assert.deepEqual(errors,[]);
  pane.window.close();page.window.close();
  const standalone=new JSDOM(read('editor.html'),{...conf,url:'file:///test/editor.html?lang='+lang});
  assert.equal(standalone.window.document.documentElement.lang,lang==='en'?'en':'zh-CN');
  assert.equal(standalone.window.document.getElementById('apply').hidden,true);
  assert.deepEqual(errors,[]);standalone.window.close();
  console.log(lang+' editor DOM OK');
}
