// srcdoc also works when the planner opens directly from Finder, with no file reads.
const editorMarkup=/* EDITOR_HTML */;
const modal=$('drawingDialog'),frame=$('drawingFrame');
const editorLink=$('editor');
editorLink.href='editor.html?lang='+(en?'en':'zh');
let previousPlan=null,session=null,applying=false;
function replacePlan(next){
  previousPlan=plan;
  plan=next;
  mapUI();
  $('undoMap').hidden=false;
}
$('undoMap').onclick=()=>{
  if(!previousPlan)return;
  const before=previousPlan;
  previousPlan=null;plan=before;
  $('undoMap').hidden=true;mapUI();
  set('fileStatus',tr('已恢复原来的路线。','Previous route restored.'));
  notify($('fileStatus').textContent);
};
function draftMessage(){
  set('draftNote',tr('草稿还在。重新打开编辑器就能接着画，刷新前记得保存。','Your draft is still here. Reopen the editor to continue. Save before reloading.'));
  $('draftNote').hidden=false;
}
function leaveEditor(){
  session.turn++;
  applying=false;
  draftMessage();
  modal.close();
  editorLink.focus({preventScroll:true});
}
function openDrawing(event){
  if(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !modal.showModal || !('srcdoc' in frame))return;
  event.preventDefault();
  if(!session){
    const token=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    session={token,turn:0,ready:false};
    const config={token,lang:en?'en':'zh',origin:location.protocol==='file:'?'null':location.origin,stepFree:plan.map.stepFree,map:plan.demo?null:plan.map};
    const safe=JSON.stringify(config).replaceAll('<','\\u003c');
    frame.srcdoc=editorMarkup.replace('id="context">null',()=>'id="context">'+safe);
  }
  session.turn++;
  $('editorLoading').hidden=session.ready;
  set('drawState',tr('正在打开编辑器…','Opening editor…'));
  modal.showModal();
  frame.focus();
}
editorLink.addEventListener('click',openDrawing);
$('leaveEditor').onclick=leaveEditor;
modal.addEventListener('cancel',event=>{event.preventDefault();leaveEditor();});
window.addEventListener('message',async event=>{
  // A sandboxed srcdoc has an opaque origin, including when served over HTTPS.
  // Ignore other windows, stale frame sessions and unsolicited messages.
  const data=event.data;
  if(!session || event.source!==frame.contentWindow || event.origin!=='null' ||
    !data || data.channel!=='seeya.editor.1' || data.token!==session.token)return;
  if(data.kind==='ready'){
    session.ready=true;
    $('editorLoading').hidden=true;
    return;
  }
  if(!modal.open || !session.ready)return;
  if(data.kind==='back'){leaveEditor();return;}
  if(data.kind!=='use'||applying)return;
  const turn=session.turn;
  applying=true;
  try{
    const map=readMap(data.map);
    if(!map.start || !map.end || map.start===map.end) throw Error('Endpoints');
    if(map.plan){
      const image=new Image();image.src=map.plan;await image.decode();
      if(!image.naturalHeight || image.naturalWidth*image.naturalHeight>24000000 ||
        Math.abs(map.aspect-image.naturalWidth/image.naturalHeight)>0.00001)throw Error('Invalid plan');
    }
    if(turn!==session.turn || !modal.open)return;
    const next={...plan,map,demo:false,walkMap:null,source:tr('我画的地图','My drawing'),edge:-1,mode:'normal',previous:null};
    replacePlan(next);
    set('fileStatus',tr('已打开画好的地图。','Drawing loaded.'));
    $('draftNote').hidden=true;
    modal.close();
    $('suggest').setAttribute('tabindex','-1');
    $('suggest').focus({preventScroll:true});
    $('suggest').scrollIntoView({block:'center'});
  }catch{
    if(turn===session.turn){
      $('editorLoading').hidden=false;
      set('drawState',tr('请检查起终点和底图。原路线仍在。','Check the endpoints and image. Your route is unchanged.'));
    }
  }finally{if(session.turn===turn)applying=false;}
});
