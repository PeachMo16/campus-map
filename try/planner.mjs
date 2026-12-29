import {blankMap,readMap,findPath} from '../lib/indoor.mjs';

// The fictional Room 204 example in docs/route.html, in editor format.
export function campus() {
  const points=[
    ['电车站',.1,.82],['岔口',.26,.82],['东侧路口',.80,.82],
    ['西门',.26,.63],['东门',.8,.63],['西梯口',.26,.45],['东梯口',.8,.45],
    ['楼梯下',.39,.45],['西梯二楼',.26,.17],['东梯二楼',.8,.17],
    ['楼梯上',.39,.17],['204 教室',.565,.17],
  ].map(([label,x,y],i)=>({id:i+1,label,x,y}));
  const links=[
    [1,2,70],[2,4,30],[2,3,195],[3,5,30],[4,6,20],[5,7,20],
    [6,8,34],[8,11,0,'stairs'],[6,9,0,'lift'],[7,10,0,'lift'],
    [9,11,41],[11,12,41],[10,12,60],
  ].map(([from,to,metres,kind='level'])=>({from,to,kind,metres,closed:false}));
  return {...blankMap(),start:1,end:12,points,links};
}
export function stressTest(data) {
  const map=readMap(data);
  const route=findPath(map);
  const risks=[];
  if (!route) return {route,risks};
  let walked=0;
  for(const [position,leg] of route.legs.entries()) {
    map.links[leg.index].closed=true;
    const early=findPath(map);
    // On site, the traveller has already followed the original prefix.
    // Charge it exactly once and solve the rest from the last reachable vertex.
    const alternative=early ? findPath(map,{from:leg.from}) : null;
    const prefix=route.legs.slice(0,position);
    const late=alternative && {
      seconds:walked+alternative.seconds,
      legs:[...prefix,...alternative.legs],
      nodes:[...route.nodes.slice(0,position),...alternative.nodes],
      metres:prefix.reduce((sum,s)=>sum+s.metres,0)+alternative.metres
    };
    risks.push({leg,early,late,walked,position,alternative});
    map.links[leg.index].closed=false;
    walked+=leg.seconds;
  }
  // Keep disconnections separate from slower detours. Within each group,
  // surface the last-minute failure that costs the most time.
  risks.sort((a,b)=>Number(!!a.late)-Number(!!b.late) ||
    (b.late?.seconds??b.walked)-(a.late?.seconds??a.walked));
  return {route,risks};
}
export function planClock(route,leave,bell){
  if (!route) return null;
  const minutes=Math.ceil(route.seconds/60);
  const arrive=leave+minutes;
  return {minutes,arrive,latest:bell-minutes,spare:bell-arrive};
}
export function timeOf(minutes) {
  const shift=Math.floor(minutes/1440);
  const m=minutes-shift*1440;
  const prefix=shift===0?'':shift===1?'次日 ':shift===-1?'前日 ':String(shift)+'天 ';
  return prefix+String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
}
export function readMinutes(value) {
  if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value)) throw Error('时刻不完整');
  return +value.slice(0,2)*60 + +value.slice(3);
}
export function defaultPlan(){
  return {source:'虚构校园',demo:true,map:campus(),leave:594,bell:600,buffer:0,mode:'normal',edge:8,note:'',previous:null};
}
export function validatePlan(obj) {
  const map=readMap(obj.map);
  const inDay=m=>Number.isInteger(m) && m>=0 && m<1440;
  if(map.points.length<2 || !map.start || !map.end ||
    !inDay(obj.leave) || !inDay(obj.bell) || !Number.isInteger(obj.buffer) ||
    obj.buffer<0 || obj.buffer>60 || !['normal','early','late'].includes(obj.mode) ||
    !Number.isInteger(obj.edge) || obj.edge < -1 || obj.edge>=map.links.length ||
    typeof obj.source!=='string' || typeof obj.note!=='string') throw Error('计划内容不完整');
  const {edge,mode,leave,bell,buffer}=obj;
  const demo=obj.demo===true && JSON.stringify({...map,start:1,end:12,stepFree:true,links:map.links.map(l=>({...l,closed:false}))})===JSON.stringify(readMap(campus()));
  const previous=obj.previous;
  return {map,edge,mode,leave,bell,buffer,demo,source:obj.source.slice(0,100),note:obj.note.slice(0,500),
    walkMap:!demo && typeof obj.walkMap==='string' && /^[0-9a-f]{32}$/.test(obj.walkMap)?obj.walkMap:null,
    previous:previous && typeof previous.brief==='string' && typeof previous.at==='string'
      ? {brief:previous.brief.slice(0,600),at:previous.at.slice(0,90)} : null};
}

// A route is fixed when the timer starts. A class time, language or buffer change
// doesn't change the route. Practice runs and simulated closures get no key.
export function walkKey(plan,route){
  if(plan.demo || plan.mode!=='normal' || !plan.walkMap || !route?.legs.length)return null;
  return JSON.stringify([plan.walkMap,plan.map.stepFree,
    plan.map.links.flatMap((link,i)=>link.closed?[i]:[]),
    route.legs.map(leg=>[leg.from,leg.to,leg.kind,leg.seconds])]);
}

export function walkSummary(walks,key){
  if(!key)return null;
  const entries=walks.filter(w=>w?.key===key && w.inPerson===true && w.demo===false &&
    typeof w.arrived==='boolean' && Number.isSafeInteger(w.seconds) && w.seconds>0 &&
    [w.errors,w.helps].every(n=>Number.isInteger(n) && n>=0 && n<=999));
  if(!entries.length)return null;
  // A stopped walk can reveal confusing directions, but it has no arrival time.
  const durations=entries.filter(w=>w.arrived).map(w=>w.seconds).sort((a,b)=>a-b);
  const middle=Math.floor(durations.length/2);
  const median=!durations.length?null:durations.length%2?durations[middle]:
    (durations[middle-1]+durations[middle])/2;
  return {walks:entries.length,arrivals:durations.length,median,
    errors:entries.reduce((sum,w)=>sum+w.errors,0),
    helps:entries.reduce((sum,w)=>sum+w.helps,0)};
}
