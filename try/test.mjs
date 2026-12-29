import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {campus,stressTest,timeOf,readMinutes,planClock,defaultPlan,validatePlan,walkKey,walkSummary} from './planner.mjs';
import {findPath,readMap} from '../lib/indoor.mjs';
const demo=campus();
test('Matches original fictional route, including reverse walk',()=>{
 const {route,risks}=stressTest(demo);
 assert.equal(route.seconds,277);
 assert.equal(route.metres,202);
 assert.equal(stressTest({...demo,start:12,end:1}).route.seconds,277);
 assert.deepEqual(planClock(route,594,600),{minutes:5,arrive:599,latest:595,spare:1});
 assert.equal(risks.length,route.legs.length);
 assert.equal(risks[0].late,null);
 assert.equal(risks[1].late.seconds,782);
 assert.equal(risks[1].leg.index,11);
});
test('A failed west lift costs an extra 100 s when discovered there',()=>{
 const {risks}=stressTest(demo),risk=risks.find(r=>r.leg.index===8);
 assert.equal(risk.early.seconds,450);
 assert.equal(risk.late.seconds,550);
 assert.equal(risk.walked,120);
 assert.equal(timeOf(planClock(risk.early,594,600).latest),'09:52');
 assert.equal(timeOf(planClock(risk.late,594,600).latest),'09:50');
 assert.deepEqual(risk.late.nodes,[1,2,4,6,4,2,3,5,7,10,12]);
 assert.ok(demo.links.every(l=>!l.closed));
 for(const r of risks)if(r.late){
   assert.equal(r.late.seconds,r.late.legs.reduce((s,l)=>s+l.seconds,0));
   assert.ok(r.late.legs.every(l=>l.index!==r.leg.index && l.kind!=='stairs'));
 }
});
test('Never silently takes stairs or unverified links',()=>{
 const m=campus();m.links[8].closed=true;m.links[9].closed=true;
 assert.equal(stressTest(m).route,null);
 assert.ok(findPath(m,{stepFree:false}).legs.some(l=>l.kind==='stairs'));
 m.links[8].closed=false;m.links[8].kind='unknown';
 assert.equal(stressTest(m).route,null);
 assert.equal(stressTest({...m,end:1}).route.seconds,0);
});
test('Round once, distinguish previous and next day, support editor JSON',()=>{
 const m=readMap(readFileSync(new URL('../docs/two-ways.json',import.meta.url),'utf8'));
 assert.equal(stressTest(m).route.seconds,110);
 assert.equal(stressTest({...m,stepFree:false}).route.seconds,45);
 assert.equal(planClock({seconds:60.5},1,3).latest,1);
 assert.equal(timeOf(-2),'前日 23:58');
 assert.equal(timeOf(1443),'次日 00:03');
 assert.equal(readMinutes('19:14'),1154);
 assert.throws(()=>readMinutes('24:00'));
 const plan=defaultPlan();
 assert.equal(validatePlan(plan).demo,true);
 assert.throws(()=>validatePlan({...plan,mode:'wrong'}));
 assert.throws(()=>validatePlan({...plan,edge:500}));
});
test('Walking history follows a plan and its exact route, not a file name or departure time',()=>{
 const map=readMap(readFileSync(new URL('../docs/two-ways.json',import.meta.url),'utf8'));
 const plan={...defaultPlan(),map,edge:-1,demo:false,source:'route.json',walkMap:'a'.repeat(32)};
 const route=findPath(map),key=walkKey(plan,route);
 assert.ok(key);
 assert.equal(walkKey(validatePlan({...plan,buffer:5,leave:400,bell:500}),route),key);
 assert.notEqual(walkKey({...plan,walkMap:'b'.repeat(32)},route),key);
 assert.notEqual(walkKey(plan,findPath(map,{from:6,to:1})),key);
 assert.notEqual(walkKey({...plan,map:{...map,stepFree:false}},route),key);
 map.links[0].closed=true;
 assert.notEqual(walkKey(plan,route),key);
 assert.equal(walkKey({...plan,mode:'early'},route),null);
 assert.equal(walkKey({...plan,mode:'late'},route),null);
 assert.equal(walkKey({...plan,demo:true},route),null);
 assert.equal(walkKey(plan,null),null);
 assert.equal(walkKey(plan,findPath(map,{from:1,to:1})),null);
});
test('Only confirmed walks count, and only arrivals inform the median',()=>{
 const a={key:'a',demo:false,inPerson:true,arrived:true,seconds:61,errors:1,helps:0};
 const stopped={...a,seconds:12,errors:3,helps:2,arrived:false};
 const ignored=[null,{...a,key:'b'},{...a,demo:true},{...a,inPerson:false},
  {...a,seconds:0},{...a,helps:-1},{...a,arrived:undefined},{finish:'Arrived',seconds:45}];
 assert.equal(walkSummary(ignored,'a'),null);
 assert.equal(walkSummary([a],null),null);
 assert.deepEqual(walkSummary([stopped],'a'),{walks:1,arrivals:0,median:null,errors:3,helps:2});
 assert.deepEqual(walkSummary([...ignored,a,stopped,{...a,seconds:180}],'a'),
  {walks:3,arrivals:2,median:120.5,errors:5,helps:2});
 assert.equal(walkSummary([a,{...a,seconds:3600},{...a,seconds:62}],'a').median,62);
});
