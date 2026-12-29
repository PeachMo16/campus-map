const clockText=v=>en?timeOf(v).replace('前日 ','Prev. day ').replace('次日 ','Next day ').replace('天 ',' days '):timeOf(v);
const $=id=>document.getElementById(id);
const set=(id,v)=>$(id).textContent=v;
const el=(tag,val)=>Object.assign(document.createElement(tag),{textContent:val});
let alertTimer;
function notify(message){
  clearTimeout(alertTimer); set('msg',message); $('msg').hidden=false;
  alertTimer=setTimeout(()=>$('msg').hidden=true,3700);
}
function localGet(key,otherwise){
  try { return JSON.parse(localStorage.getItem('seeya.try.v1.'+key)) ?? otherwise; }
  catch { return otherwise; }
}
function localSave(key,value){
  try { localStorage.setItem('seeya.try.v1.'+key,JSON.stringify(value)); return true; }
  catch { return false; }
}
let plan;
const saved=localGet('plan',null);
try{plan=validatePlan(saved??defaultPlan());}catch{plan=defaultPlan();}
// A fresh campus rehearsal keeps the user's actual route, undo slot and drawing in place.
// Only the interactive example lives in memory. No personal map is duplicated in storage.
let parked=null,undoVisible=false;
const onCampus=()=>plan.demo&&plan.map.end===12;
const isOriginal=()=>plan.demo && plan.map.start===1 && plan.map.end===12 &&
  plan.mode==='normal' && plan.edge===8 && plan.leave===594 && plan.bell===600 &&
  plan.buffer===0 && plan.map.stepFree && !plan.note && !plan.previous && !plan.map.links.some(l=>l.closed);
if(location.hash==='#demo' && saved && !isOriginal()){
  parked=plan;plan=defaultPlan();
}
let trials=localGet('walks',[]);
if(!Array.isArray(trials))trials=[];
let run=localGet('timer',null);
let trialOK=true;
function persist(){
  if(parked){
    $('persist').classList.remove('warn');
    set('persist',tr('仅试走示例，原计划已保留。','Example only. Your plan is unchanged.'));
    return;
  }
  const ok=localSave('plan',plan);
  $('persist').classList.toggle('warn',!ok);
  set('persist',ok?tr('路线和偏好已保存到本机。',"Route and preferences saved on this device."):tr('浏览器存不下当前计划，请在下方导出。',"No storage available. Export your plan below."));
}
function saveFile(file,object){
  const href=URL.createObjectURL(new Blob([JSON.stringify(object,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=href;a.download=file;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(href),2500);
}
const kindsCN={level:tr('步行',"Walk"),ramp:tr('坡道',"Ramp"),stairs:tr('楼梯',"Stairs"),unknown:tr('未核实',"Unverified"),lift:tr('电梯',"Lift")};
const displayPoint=p=>en && plan.demo ? labels[p.label] : p.label;
const nameOf=id=>displayPoint(plan.map.points.find(p=>id===p.id));
const sourceName=()=>plan.demo && en ? labels["虚构校园"] : plan.source;
const endpoints=()=>nameOf(plan.map.start)+' → '+nameOf(plan.map.end);
function edgeName(index){
  if(plan.demo && index===8) return tr('西梯',"West lift");
  if(plan.demo && index===9) return tr('东梯',"East lift");
  const edge=plan.map.links[index];
  return nameOf(edge.from)+' ↔ '+nameOf(edge.to)+' · '+kindsCN[edge.kind];
}
const straight=route=>route.nodes.map(nameOf).join(' → ');
const duration=seconds=>Math.floor(seconds/60)+tr(' 分 '," min ")+String(Math.round(seconds%60)).padStart(2,'0')+tr(' 秒'," s");
const mins=route=>Math.ceil(route.seconds/60);
const target=()=>plan.bell-plan.buffer;
const latest=route=>target()-mins(route);
const tryDetour=()=>plan.mode==='normal' && focus?.late && plan.leave<=latest(route);
const proposal=()=>latest(tryDetour()?focus.late:route);
const prefer=risks=>risks.find(r=>r.leg.kind==='lift') || risks[0];
let test,focus,route,schedule,brief;
function mapUI(){
  const m=plan.map;
  // Keep an imported plan's identity, but don't merge drawings or raw files
  // with identical names. No floor plan image is needed in the walk history.
  if(!plan.demo && !plan.walkMap){
    plan.walkMap=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  }
  for (const sel of ['from','to']) {
    $(sel).replaceChildren(...m.points.map(p=>new Option(displayPoint(p),p.id)));
  }
  $('obstacles').replaceChildren(...m.links.map((l,index)=>{
    const label=el('label',''); label.className='row';
    const check=document.createElement('input');check.type='checkbox';check.checked=l.closed;
    check.onchange=()=>changeClosure(index,check.checked);
    label.append(check,document.createTextNode(edgeName(index)));return label;
  }));
  $('lifts').hidden=!plan.demo;
  $('note').value=plan.note;
  $('memo').hidden=$('plans').hidden=$('snapshot').hidden=!!parked;
  $('myMap').hidden=!parked;
  $('language').href=tr('?lang=en','?lang=zh')+(parked?'#demo':'');
  if(!Array.from($('buffer').options).some(o=>+o.value===plan.buffer)) $('buffer').add(new Option(plan.buffer+tr(' 分钟'," min"),plan.buffer));
  update(true);
}
function changeClosure(index,closed){
  plan.map.links[index].closed=closed;
  $('obstacles').querySelectorAll('input')[index].checked=closed;
  plan.mode='normal';plan.edge=-1;update(true);
}
function switched(){
  plan.mode='normal';plan.edge=-1;update(true);
}
function setup(){
  const m=plan.map;
  $('from').value=m.start;$('to').value=m.end;
  $('stepFree').checked=m.stepFree;
  $('leave').value=clockText(plan.leave);$('bell').value=clockText(plan.bell);
  $('buffer').value=plan.buffer;
  if(plan.demo){ $('west').checked=m.links[8].closed; $('east').checked=m.links[9].closed; }
  set('source',sourceName());
  $('sample').hidden=!parked&&isOriginal();
  set('sample',parked?tr('回到我的计划','Resume my trip'):tr('重试上课示例','Try class example'));
  const classTrip=onCampus();
  set('setTitle',classTrip?tr('这节课','My class'):tr('这段路','My trip'));
  set('bellLabel',classTrip?tr('上课时间','Class starts'):tr('最晚到达','Arrive by'));
  set('course',clockText(plan.bell)+(classTrip?tr(' 上课 · '," class · "):tr(' 前到 · '," arrival · "))+endpoints());
  set('memoTitle',tr('记下还没解决的事',"Follow-up notes")+(plan.note.trim()?tr('（有待办）'," (saved)"):''));
}
function update(recalc=false){
  if(recalc){
    test=stressTest(plan.map);
    $('edge').replaceChildren(...test.risks.map(r=>new Option(edgeName(r.leg.index),r.leg.index)));
  }
  const base=test.route;
  focus=test.risks.find(r=>r.leg.index===plan.edge);
  if(!focus){ focus=prefer(test.risks);plan.edge=focus?.leg.index ?? -1;plan.mode='normal'; }
  setup();
  $('edge').value=plan.edge;
  const mode=plan.mode;
  for(const key of ['normal','early','late']){
    const button=$(key),limit=button.querySelector('b');
    button.setAttribute('aria-pressed',String(mode===key));
    const way=key==='normal'?base:focus?.[key];
    const time=way?clockText(latest(way)):tr('走不通','No route');
    limit.textContent=time;
    limit.classList.toggle('long',!way||time.length>5);
    button.setAttribute('aria-label',button.querySelector('span').textContent+
      (way?tr('，最晚出发 ', ', leave by '):' · ')+time);
  }
  const late=mode==='late', taken=late?focus.position:0;
  route=mode==='normal'?base:focus[mode];
  schedule=planClock(route,plan.leave,plan.bell);
  $('simulate').hidden=!focus;
  $('weak').hidden=!test.risks.length;
  $('steps').hidden=!route;
  $('blocked').hidden=!!route;
  const line=route && route.nodes.length>1;
  $('accept').hidden=!line || proposal()<0 || proposal()>=plan.leave;
  const reserve=plan.buffer?tr('，留 '," \u00b7 early by ")+plan.buffer+tr(' 分钟'," min"):'';
  const warning=!route || schedule.spare<plan.buffer;
  $('suggest').classList.toggle('warn',warning);
  const chosen=plan.map.stepFree?tr('无台阶',"step-free "):'';
  if(!route){
    set('suggest',tr('图上没有可走的',"No mapped ")+chosen+tr('路线',"route"));
    set('outcome',late?tr('到',"Blocked at ")+nameOf(focus.leg.from)+tr('才发现封路，从这里也绕不过去。',". No alternative from here."):tr('检查封路或改起终点。',"Check closures or change your endpoints."));
    set('routeLine',plan.map.stepFree?tr('仍然避开楼梯和未核实路段。',"Stairs and unverified links are still excluded."):tr('只考虑图中标为可通行的路段。',"Only mapped, open links are considered."));
    set('blocked',!base?tr('可在「标记已知的封路」检查路线。',"Review \u201cMark known closures\u201d below."):tr('点「正常通行」结束这次模拟。',"Choose Open to end the simulation."));
  } else if(!line) {
    set('suggest',tr('已经在目的地',"Already there"));set('outcome',tr('起点和终点相同。',"Your start and destination are the same."));set('routeLine',tr('不用走。',"No walk needed."));
  } else {
    set('suggest',tr('最晚 ',"Leave by ")+clockText(latest(route))+tr(' 出发',"")+reserve);
    const spare=schedule.spare;
    const result=spare<0?tr('迟到 ',"late by ")+(-spare)+tr(' 分钟'," min"):spare===0?tr('正好赶上',"right on time"):tr('提前 ',"early by ")+spare+tr(' 分钟'," min");
    set('outcome',clockText(plan.leave)+tr(' 走，'," start, ")+clockText(schedule.arrive)+tr(' 到，'," arrival, ")+result+tr('。',"."));
    set('accept',tryDetour()?tr('试试 ',"Try ")+clockText(proposal())+tr(' 出发'," departure"):tr('改成 ',"Leave at ")+clockText(proposal())+tr(' 出发',""));
    const first=late?focus.alternative:route;
    const via=first.nodes.filter((id,i)=>i===0 || i===first.nodes.length-1 ||
      (plan.demo && [4,5].includes(id)) || ['stairs','lift'].includes(first.legs[i]?.kind));
    const labels=via.map(nameOf);
    const short=labels.length<=5 ? labels.join(' → ') : labels.slice(0,2).join(' → ')+' → … → '+labels.at(-1);
    const returning=late && taken && focus.alternative.nodes[1]===base.nodes[taken-1];
    set('routeLine',(returning?tr('折返 · ','Backtrack · '):late?tr('改道 · ','Detour · '):'')+short+(route.legs.some(l=>l.kind==='unknown')?tr('（有未核实路段）'," (includes unverified links)"):''));
  }
  if(focus){
    const name=edgeName(focus.leg.index),discovered=nameOf(focus.leg.from);
    let tip='';
    if(!focus.early)tip=tr('这段是必经之路。封闭后，图上没有符合要求的备选路线。',"You need this link. The map shows no alternative that fits your needs.");
    else if(mode==='normal'){
      const detour=planClock(focus.late,plan.leave,plan.bell);
      const result=detour.spare<0?tr('，迟到 ', ', late by ')+(-detour.spare)+tr(' 分钟。',' min.'):
        detour.spare<plan.buffer?tr('，赶得上，但没留够时间。',', on time but short of your buffer.'):
        tr('，来得及。',', still on time.');
      tip=tr('走到','If you find out at ')+discovered+tr('才发现封路，预计 ', ', you arrive at ')+clockText(detour.arrive)+tr(' 到','')+result;
    }
    else if(!late)tip=tr('出发前避开',"Start out avoiding ")+name+tr('。如果到',". Finding out at ")+discovered+tr('才发现，要再多留 '," would cost another ")+(mins(focus.late)-mins(focus.early))+tr(' 分钟。'," min.");
    else {
      const reversed=focus.position && focus.alternative.nodes[1]===base.nodes[focus.position-1];
      tip=tr('已走 ',"Walked ")+duration(Math.round(focus.walked))+tr(' 到'," to ")+discovered+tr('，',", ")+(reversed?tr('先折返到',"backtrack to "):tr('改走',"continue to "))+nameOf(focus.alternative.nodes[1])+tr('。全程约 ',". Total about ")+mins(focus.late)+tr(' 分钟。'," min.");
    }
    set('contingency',tip);
  }
  let detail=route?route.legs.map((leg,i)=>el('li',(i<taken?tr('已走 · ',"Walked \u00b7 "):'')+nameOf(leg.from)+' → '+nameOf(leg.to)+' · '+kindsCN[leg.kind]+' '+(leg.metres?Math.round(leg.metres)+tr(' 米，'," m, "):'')+Math.ceil(leg.seconds)+tr(' 秒'," s"))):[];
  $('legs').replaceChildren(...detail);
  set('totals',route?tr('全程 ',"Total ")+Math.round(route.metres)+tr(' 米，约 '," m, about ")+duration(Math.round(route.seconds))+tr('。',"."):'');
  const blocked=test.risks.filter(r=>!r.early);
  const slow=test.risks.find(r=>r.early);
  const riskText=blocked.length?tr('有 ',"Essential links \u00b7 ")+blocked.length+tr(' 段断了就走不通，先确认「',". Check \u201c")+edgeName(blocked[0].leg.index)+tr('」。',"\u201d first. "):tr('每段都有绕行方案。',"Every link has a detour. ");
  const slowText=slow?tr('到跟前才发现封路，最耽误时间的是「',"Biggest delay if discovered on site \u00b7 \u201c")+edgeName(slow.leg.index)+tr('」。最晚 ',"\u201d. Leave by ")+clockText(latest(slow.late))+tr(' 出发。',"."):'';
  set('critical',riskText+slowText);
  $('risks').replaceChildren(...test.risks.map(r=>{
    const item=el('li',''),btn=el('button',edgeName(r.leg.index));
    btn.onclick=()=>{plan.edge=r.leg.index;plan.mode='late';update();$('suggest').scrollIntoView({block:'center'});$('late').focus({preventScroll:true});};
    item.append(btn,el('p',r.early?tr('提前知道 ',"If known early, leave by ")+clockText(latest(r.early))+tr(' 出发，走到才知道 ',". If found on site, leave by ")+clockText(latest(r.late))+tr(' 出发。',"."):tr('没有备选路线。',"No alternative.")));
    return item;
  }));
  const closures=plan.map.links.flatMap((l,i)=>l.closed?[edgeName(i)]:[]);
  brief=endpoints()+tr('，',", ")+clockText(plan.bell)+(onCampus()?tr(' 上课，'," class, "):tr(' 前到，',' arrival, '))+(plan.map.stepFree?tr('只走无台阶',"step-free"):tr('可走楼梯',"stairs allowed"))+
    (closures.length?tr('，封路 ',", closures \u00b7 ")+closures.join('、'):'')+
    (mode==='normal'?'':tr('，',", ")+(late?tr('走到才知道',"discovered on site \u00b7 "):tr('提前知道',"known in advance \u00b7 "))+edgeName(plan.edge)+tr(' 不通'," closed"))+
    tr('。',".")+$('suggest').textContent+tr('。',".")+$('outcome').textContent;
  $('comparison').hidden=!plan.previous;
  if(plan.previous) set('comparison',tr('上次（',"Saved (")+plan.previous.at+tr('）',") ")+plan.previous.brief+' '+(plan.previous.brief===brief?tr('本次相同。',"No changes."):tr('本次已变，见上方。',"See the new result above.")));
  draw();persist();renderTrial();
}
function draw(){
  const svg=$('paths'),m=plan.map;
  const width=400,height=plan.demo?190:Math.max(100,Math.min(450,width/m.aspect));
  const w=plan.demo?width:Math.min(width,height*m.aspect),h=plan.demo?height:w/m.aspect;
  const X=(width-w)/2,Y=(height-h)/2;
  const pos=id=>{
    const p=m.points.find(p=>p.id===id);
    return [X+p.x*w,Y+p.y*h];
  };
  svg.replaceChildren();svg.setAttribute('viewBox','-8 -5 416 '+(height+10));
  function make(tag,attrs={},content){
    const node=document.createElementNS(svg.namespaceURI,tag);
    for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
    if(content)node.textContent=content;
    svg.append(node);return node;
  }
  const selectedClosure=plan.mode!=='normal'?edgeName(plan.edge)+tr(' 不通',' closed'):'';
  const alt=[selectedClosure,route?straight(route):tr('没有符合要求的路线','No matching route')].filter(Boolean).join(' · ');
  make('title',{},alt);
  svg.setAttribute('aria-label',alt);
  if(m.plan)make('image',{href:m.plan,x:X,y:Y,width:w,height:h,opacity:.7,preserveAspectRatio:'none'});
  const base=test.route,late=plan.mode==='late';
  const closed=m.links.map((l,i)=>l.closed || plan.mode!=='normal' && plan.edge===i);
  const named=closed.flatMap((v,i)=>v?[edgeName(i)]:[]);
  $('legend').hidden=!named.length;
  $('walked').hidden=!(late&&focus.position);
  $('ahead').hidden=!route||!route.legs.length;
  set('closure',selectedClosure||(named.length===1?named[0]+tr(' 不通',' closed'):tr('封路 ','Closures · ')+named.length+tr(' 处','')));
  if(plan.demo){
    make('rect',{x:69,y:6,width:290,height:111,rx:8,fill:'#fdfcf4',stroke:'#d6dfd4'});
    make('rect',{x:69,y:58,width:290,height:2,fill:'#e2ece4'});
    for (const [label,x,y] of [['2F',80,35],['1F',80,104],[tr('楼梯',"Stairs"),173,64]]) make('text',{x,y,'font-size':12},label);
  }
  m.links.forEach((l,i)=>{
    const [x1,y1]=pos(l.from),[x2,y2]=pos(l.to);
    make('line',{x1,y1,x2,y2,stroke:closed[i]?'#cb7960':l.kind==='unknown'?'#846342':'#afc1b8','stroke-width':plan.demo?5:3,'stroke-dasharray':closed[i]||l.kind==='stairs'?'5 5':'none'});
  });
  function path(ids,colour,line,dash='none'){
    make('polyline',{points:ids.map(i=>pos(i).join(',')).join(' '),stroke:colour,fill:'none','stroke-linejoin':'round','stroke-linecap':'round','stroke-width':line,'stroke-dasharray':dash});
  }
  if(late)path(base.nodes.slice(0,focus.position+1),'#a14e14',12,'5 7');
  if(route){
    const next=late?focus.alternative:route;
    path(next.nodes,'#087764',plan.demo?6:4);
    for(const leg of next.legs){
      const [x1,y1]=pos(leg.from),[x2,y2]=pos(leg.to);
      const dx=x2-x1,dy=y2-y1;
      if(Math.hypot(dx,dy)<(plan.demo?31:56))continue;
      const transform='translate('+((x1+x2)/2)+' '+((y1+y2)/2)+') rotate('+Math.atan2(dy,dx)*180/Math.PI+')';
      make('path',{transform,d:'M-4 -5L3 0L-4 5',fill:'none',stroke:'#087764','stroke-width':5,'stroke-linecap':'round','stroke-linejoin':'round'});
      make('path',{transform,d:'M-4 -5L3 0L-4 5',fill:'none',stroke:'#fffef5','stroke-width':2.5,'stroke-linecap':'round','stroke-linejoin':'round'});
    }
  }
  const suffixes={1:tr('电车站',"Tram stop"),4:tr('西门',"West"),5:tr('东门',"East"),6:tr('西梯',"West lift"),7:tr('东梯',"East lift"),12:tr('204 教室',"Room 204")};
  for(const p of m.points) {
    const [x,y]=pos(p.id),isEnd=[m.start,m.end].includes(p.id),here=late && focus.leg.from===p.id;
    make('circle',{cx:x,cy:y,r:isEnd||here?6:plan.demo?3:2,fill:here?'#a64b18':isEnd?'#0d5f50':'#667d71',stroke:'white','stroke-width':isEnd||here?2:1});
    if(plan.demo && suffixes[p.id]){
      const up=p.id===12;
      const tx=p.id===4||p.id===6?x-33:p.id===5||p.id===7?x+33:x;
      make('text',{x:tx,y:up?y-12:p.id===1?y+22:y+6,'text-anchor':'middle','font-size':en?12:14},suffixes[p.id]);
    }else if(isEnd){
      const label=plan.demo?displayPoint(p):p.id===m.start?tr('起点',"Start"):tr('终点',"End");
      make('text',{x:Math.max(25,Math.min(375,x)),y:y<25?y+21:y-11,'font-size':13,'text-anchor':'middle'},label);
    }
  }
  m.links.forEach((l,i)=>{
    if(!closed[i])return;
    const a=pos(l.from),b=pos(l.to),x=(a[0]+b[0])/2,y=(a[1]+b[1])/2;
    make('circle',{cx:x,cy:y,r:10,fill:'#992c15',stroke:'#fffef5','stroke-width':2});
    make('path',{d:'M'+(x-3.5)+' '+(y-3.5)+'l7 7m-7 0l7 -7',stroke:'white','stroke-width':2.6,'stroke-linecap':'round'});
  });
}
$('from').onchange=e=>{plan.map.start=+e.target.value;switched();};
$('to').onchange=e=>{plan.map.end=+e.target.value;switched();};
$('swap').onclick=()=>{const m=plan.map;[m.start,m.end]=[m.end,m.start];switched();};
$('stepFree').onchange=e=>{plan.map.stepFree=e.target.checked;switched();};
for(const id of ['leave','bell'])$(id).onchange=e=>{
  try{plan[id]=readMinutes(e.target.value);update();}
  catch{e.target.value=clockText(plan[id]);notify(tr('请填写完整的小时和分钟。',"Enter both hours and minutes."));}
};
$('buffer').onchange=e=>{plan.buffer=+e.target.value;update();};
$('edge').onchange=e=>{plan.edge=+e.target.value;update();};
$('west').onchange=e=>changeClosure(8,e.target.checked);
$('east').onchange=e=>changeClosure(9,e.target.checked);
for(const mode of ['normal','early','late']) $(mode).onclick=()=>{plan.mode=mode;update();};
$('edit').onclick=()=>{$('settings').scrollIntoView({block:'center'});$('from').focus({preventScroll:true});};
$('accept').onclick=()=>{
  const detour=tryDetour();
  plan.leave=proposal();
  if(detour)plan.mode='late';
  update();
  $('suggest').focus({preventScroll:true});
  $('suggest').scrollIntoView({block:'nearest'});
};
$('snapshot').onclick=()=>{
  plan.previous={at:new Date().toLocaleString(tr('zh-CN','en-CA')),brief};update();notify(tr('已记下。改时间或封路就能对比。',"Saved. Change a time or closure to compare."));
};
$('note').oninput=e=>{plan.note=e.target.value;persist();set('memoTitle',tr('记下还没解决的事',"Follow-up notes")+(plan.note.trim()?tr('（有待办）'," (saved)"):''));};
$('download').onclick=()=>saveFile('seeya-plan.json',{format:'seeya.plan.v1',plan});
$('load').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  const before=plan;
  try{
    if(f.size>10*1024*1024)throw Error();
    const data=JSON.parse(await f.text());
    let next;
    if(data.format==='seeya.plan.v1')next=validatePlan(data.plan);
    else{
      const map=readMap(data);
      if(map.points.length<2) throw Error();
      map.start??=map.points[0].id;map.end??=map.points.at(-1).id;
      next={...plan,demo:false,walkMap:null,source:f.name.slice(0,100),map,edge:-1,mode:'normal',previous:null};
    }
    if(next.map.plan){
      const img=new Image();img.src=next.map.plan;await img.decode();
      if(img.naturalWidth*img.naturalHeight>24000000)throw Error();
    }
    if(before!==plan||parked)return;
    replacePlan(next);set('fileStatus',tr('已打开 ',"Opened ")+f.name+tr('。',"."));$('suggest').scrollIntoView({block:'center'});
  }catch{set('fileStatus',tr('请打开 Seeya 编辑器导出的地图（至少两点）或本页导出的计划，文件最大 10 MB。',"Open a Seeya editor map with at least two points or a saved plan, up to 10 MB."));}
  finally{e.target.value='';}
};
function switchExample(){
  if(parked){
    plan=parked;parked=null;
    $('undoMap').hidden=!undoVisible;
  }else{
    parked=plan;plan=defaultPlan();
    undoVisible=!$('undoMap').hidden;
    $('undoMap').hidden=true;
  }
  // A reload resumes the current mode. Some file browsers disallow replaceState.
  try{history.replaceState(null,'',location.href.split('#')[0]+(parked?'#demo':''));}catch{}
  mapUI();
  $('suggest').focus({preventScroll:true});
  $('suggest').scrollIntoView({block:'nearest'});
}
$('sample').onclick=switchExample;
$('myMap').onclick=()=>{
  if(parked)switchExample();
  $('plans').open=true;
  $('editor').focus({preventScroll:true});
  $('plans').scrollIntoView({block:'center'});
};
function elapsedSeconds(){
  return run?Math.max(0,Math.round(((run.stop??Date.now())-run.start)/1000)):0;
}
function timeTrial(){
  const seconds=elapsedSeconds();
  set('elapsed',String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0'));
}
function renderWalkStats(stats){
  $('walkStats').hidden=!stats;
  $('useWalk').hidden=true;
  if(!stats)return;
  const {walks,arrivals,median,errors,helps}=stats;
  set('observed',tr('同一路线实走 '+walks+' 次，走完 '+arrivals+' 次',
    'Walks on this route '+walks+' · Completed '+arrivals));
  set('walkCounts',tr('中途停下 '+(walks-arrivals)+' 次 · 走错 '+errors+' 次 · 求助 '+helps+' 次',
    'Stopped early '+(walks-arrivals)+' · Wrong turns '+errors+' · Requests for help '+helps));
  if(median===null){
    set('walkAdvice',tr('走完一次后再比较用时。','Complete a walk to compare times.'));
    return;
  }
  const elapsed=duration(Math.round(median));
  const comparison=arrivals===1?tr('这一次走完用了 ','One completed walk took '):tr('走完用时中位数 ','Median time to finish ');
  const delta=Math.round(median)-Math.round(route.seconds);
  const difference=delta===0?tr('，与预计相同。',', as estimated.'):
    delta>0?tr('，比预计多 '+duration(delta)+'。',', '+duration(delta)+' over the estimate.'):
    tr('，比预计少 '+duration(-delta)+'。',', '+duration(-delta)+' under the estimate.');
  // Round the total just once. Keep the user's early-arrival buffer, and
  // never recommend leaving later on the strength of a faster walk.
  const by=target()-Math.ceil(median/60);
  let advice=comparison+elapsed+difference;
  if(by<latest(route)){
    advice+=tr('按这个用时，最晚 '+clockText(by)+' 出发。',' At that pace, leave by '+clockText(by)+'.');
    if(by>=0 && by<plan.leave){
      $('useWalk').hidden=false;
      set('useWalk',tr('改为 '+clockText(by)+' 出发','Move departure to '+clockText(by)));
      $('useWalk').onclick=()=>{plan.leave=by;update();notify(tr('已提前出发时间。','Departure moved earlier.'));};
    }
  }
  set('walkAdvice',advice);
}
function walkRecord(t){
  const type=t.inPerson?tr('实走','In person'):t.demo || t.inPerson===false?tr('练习','Practice'):tr('未确认','Unconfirmed');
  const finish=t.arrived==null?t.finish:t.arrived?tr('到达','Arrived'):tr('中途停下','Stopped early');
  return el('li',type+' · '+new Date(t.start).toLocaleDateString(tr('zh-CN','en-CA'))+' · '+
    t.source+' · '+t.trip+' · '+finish+tr('，',', ')+duration(t.seconds)+
    tr('（预计 ',' (expected ')+duration(Math.round(t.predicted))+tr('），走错 ', '), wrong turns · ')+
    t.errors+tr(' 次，求助 ',', requests for help · ')+t.helps+tr(' 次。','. ')+t.feedback);
}
function renderTrial(){
  const stopped=run?.stop!=null;
  const key=run?run.key:walkKey(plan,route);
  const stats=run?null:walkSummary(trials,key);
  const practice=!key && (!!run || route?.legs.length);
  const tooShort=stopped && !elapsedSeconds();
  $('confirmWalk').hidden=!stopped || !key || tooShort;
  set('trialHint',tooShort?tr('计时为零，只能保存为练习。','Zero time can only be saved as practice.'):
    practice?tr('这次只记为练习。要统计实走，请用自己的地图并选择「正常通行」。','Practice only. Use your own map and select “Open” to count a walk.'):
    tr('出发时开始计时，停下时点完成。保存前勾选实走才计入统计，记录只留在本机。','Start when you leave. Stop when you finish. Only walks you confirm count. Records stay on this device.'));
  renderWalkStats(stats);
  $('trial').hidden=!!parked&&!run;
  $('review').hidden=!stopped;
  $('cancel').hidden=!run;
  $('timer').hidden=stopped;
  $('timer').disabled=!run && (!route || !route.legs.length);
  set('timer',run?tr('完成计时',"Stop timer"):tr('开始计时',"Start timer"));
  set('trialName',run?tr('本次 · ',"This walk \u00b7 ")+run.source+' · '+run.trip:!route || !route.legs.length?tr('请先选好能走的路线。',"Choose a walkable route first."):sourceName()+' · '+endpoints()+tr('，预计 ',", expected ")+duration(Math.round(route.seconds)));
  set('trialTitle',(practice?tr('练习计时','Practice timer'):tr('试走计时','Walk timer'))+
    (run?(stopped?tr('（待确认）',' (review)'):tr('（计时中）',' (running)')):
      stats?tr(' · 已实走 '+stats.walks+' 次',' · In person '+stats.walks):''));
  set('savedTrials',tr('共 ',"Total \u00b7 ")+trials.length+tr(' 次试走。'," walks. ")+(trialOK?'':tr('浏览器未保存最新记录，请立即导出。',"Unable to save. Please export now.")));
  $('exportTrials').disabled=!trials.length;
  $('records').replaceChildren(...trials.slice(-10).reverse().map(walkRecord));
  timeTrial();
}
$('timer').onclick=()=>{
  if(!run){
    $('inPerson').checked=false;
    run={start:Date.now(),key:walkKey(plan,route),trip:endpoints(),source:sourceName(),demo:plan.demo,brief,predicted:route.seconds,stepFree:plan.map.stepFree,path:route.nodes.map(nameOf)};
  }else run.stop=Date.now();
  if(!localSave('timer',run))notify(tr('浏览器无法保存计时，试走中请勿关闭页面。',"Timer cannot be saved. Keep this page open."));
  renderTrial();
};
function resetTrial(){
  run=null;localSave('timer',null);$('inPerson').checked=false;$('feedback').value='';$('errors').value=0;$('helps').value=0;$('finish').selectedIndex=0;renderTrial();
}
$('cancel').onclick=resetTrial;
$('record').onclick=()=>{
  if(!run || !run.stop || !$('errors').reportValidity() || !$('helps').reportValidity())return;
  const seconds=elapsedSeconds();
  const inPerson=!!run.key && !run.demo && seconds>0 && $('inPerson').checked;
  trials.push({...run,seconds,inPerson,arrived:$('finish').selectedIndex===0,errors:+$('errors').value,helps:+$('helps').value,finish:$('finish').value,feedback:$('feedback').value});
  trialOK=localSave('walks',trials);resetTrial();notify(trialOK?tr('已保存本次试走。',"Walk saved."):tr('请导出试走记录。',"Export your walks."));
};
$('exportTrials').onclick=()=>saveFile('seeya-walks.json',{format:'seeya.walks.v1',walks:trials});
setInterval(()=>{if(run && !run.stop)timeTrial();},500);
if(run)$('trial').open=true;
mapUI();
