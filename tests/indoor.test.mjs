import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {blankMap, readMap, findPath, measure, limits} from '../lib/indoor.mjs';

function sample(){
  const points=['A','Landing','Lab','Lift'].map((label,i)=>({
    id:i+1,label,x:i%2,y:Math.floor(i/2)
  }));
  const link=(from,to,kind,metres=null)=>({from,to,kind,metres,closed:false});
  return {...blankMap(),points,start:1,end:3,width:30,aspect:1.5,
    links:[link(1,2,'level'),link(2,3,'stairs'),link(1,4,'ramp',20),link(4,3,'lift')]};
}

test('the new editor is embedded in the standalone page alongside the original model',()=>{
  execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/embed.mjs',import.meta.url)),'--check']);
  const html=readFileSync(new URL('../docs/route.html',import.meta.url),'utf8');
  const js=html.match(/<script id="indoor-engine">([\s\S]+?)<\/script>/)[1];
  const solve=Function(js+'\nreturn findPath;')();
  assert.deepEqual(solve(sample()),findPath(sample()));
  assert.match(html,/id="model-code"/);
  for(const [,script] of html.matchAll(/<script[^>]*>([\s\S]+?)<\/script>/g)) {
    assert.doesNotThrow(()=>Function(script));
  }
});

test('the marked step-free route takes the lift in both directions',()=>{
  const m=sample();
  const route=findPath(m);
  assert.deepEqual(route.nodes,[1,4,3]);
  assert.deepEqual([route.metres,route.seconds],[20,95]);
  assert.deepEqual(findPath(m,{from:3,to:1}).nodes,[3,4,1]);
  const fast=findPath(m,{stepFree:false});
  assert.deepEqual(fast.nodes,[1,2,3]);
  assert.equal(fast.seconds,50);
  assert.equal(m.stepFree,true);
});

test('closed links stay closed, unverified links require opting out of step-free',()=>{
  const m=sample();
  m.links[3].closed=true;
  assert.equal(findPath(m),null);
  assert.equal(findPath(m,{stepFree:false}).seconds,50);
  m.links[1].kind='unknown';
  assert.equal(findPath(m),null);
  assert.ok(findPath(m,{stepFree:false}));
  m.links[0].closed=true;
  assert.equal(findPath(m,{stepFree:false}),null);
});

test('the drawing aspect and a per-link override determine physical distance',()=>{
  const m=sample();
  const link={from:1,to:3,kind:'level',metres:null};
  assert.equal(measure(m,link),20);
  m.width=45;
  assert.equal(measure(m,link),30);
  assert.equal(measure(m,{...link,metres:2.5}),2.5);
  assert.equal(measure(m,{...link,kind:'lift'}),0);
  assert.deepEqual(findPath(m,{from:1,to:1}).nodes,[1]);
  assert.equal(findPath(blankMap()),null);
  assert.throws(()=>findPath(m,{to:99}),TypeError);
});

test('JSON preserves the plan and names, with no extra properties',()=>{
  const m=sample();
  m.plan='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  m.points[2].label='实验室 & Studio';
  const fromFile=readMap(JSON.stringify({...m,unrelated:'not needed'}));
  assert.deepEqual(fromFile,m);
  assert.deepEqual(readMap(fromFile),m);
  assert.deepEqual(findPath(fromFile),findPath(m));
});

test('reject malformed or oversized imports, unsafe image sources and invalid link costs',()=>{
  const m=sample();
  for(const change of [
    {format:2},{plan:'https://example.org/plan.jpg'},{plan:'data:image/svg+xml;base64,WW8='},
    {plan:'data:image/png;base64,!!'},{aspect:0},{width:NaN},{start:33},{stepFree:'yes'},
    {points:[...m.points,m.points[0]]},{links:[...m.links,{...m.links[0],from:2,to:1}]},
    {points:Array(limits.points+1).fill(m.points[0])},{links:Array(limits.links+1).fill(m.links[0])},
  ]) assert.throws(()=>readMap({...m,...change}),TypeError);
  for(const field of [{to:99},{metres:-2},{metres:Infinity},{kind:'tunnel'},{closed:0}]){
    assert.throws(()=>readMap({...m,links:[{...m.links[0],...field}]}),TypeError);
  }
  for(const field of [{x:1.01},{label:''},{id:'1'},{y:NaN}]){
    assert.throws(()=>readMap({...m,points:[{...m.points[0],...field},...m.points.slice(1)]}),TypeError);
  }
});

test('the downloadable map switches from the lift to the stairs only when allowed',()=>{
  const m=readMap(readFileSync(new URL('../docs/two-ways.json',import.meta.url),'utf8'));
  const accessible=findPath(m);
  assert.deepEqual(findPath(JSON.stringify(m)),accessible);
  assert.deepEqual(accessible.nodes,[1,4,5,6]);
  assert.equal(accessible.seconds,110);
  assert.equal(findPath(m,{stepFree:false}).seconds,45);
  m.links.find(e=>e.kind==='lift').closed=true;
  assert.equal(findPath(m),null);
});
