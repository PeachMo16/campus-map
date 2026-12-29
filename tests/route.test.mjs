import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../docs/route.html', import.meta.url), 'utf8');
const model = html.match(/<script id="model-code">([\s\S]+?)<\/script>/)[1];
const { trip, defaults, passages, points } = Function(model + '\nreturn {trip, defaults, passages, points};')();
const run = patch => trip({...defaults(), ...patch});

test('the class is upstairs, beyond the first door', () => {
  const { route, arrival, spare, leaveBy } = run();
  assert.deepEqual(route.nodes, ['tram','fork','westDoor','westLobby','westTop','stairTop','studio']);
  assert.equal(route.seconds, 277);
  assert.deepEqual([arrival, spare, leaveBy], [599,1,595]);
  assert.equal(run({now:595}).spare, 0);
  assert.equal(run({now:596}).status, 'late');
});

test('a lift outage changes the entrance and the deadline', () => {
  const east = run({ westOut:true });
  assert.equal(east.route.door,'eastDoor');
  assert.equal(east.route.floor.kind,'east');
  assert.equal(east.route.seconds,450);
  assert.deepEqual([east.arrival, east.spare, east.leaveBy], [602,-2,592]);
  const both = { westOut:true, eastOut:true };
  assert.deepEqual(run(both), { status:'blocked' });
  const stairs = run({...both,stepFree:false});
  assert.equal(stairs.route.floor.kind,'stairs');
  assert.equal(stairs.route.seconds,215);
});

test('the class stays on the saved date until explicitly moved', () => {
  assert.deepEqual(run({day:1}),{status:'paused'});
  assert.equal(run({day:1,classDay:1}).arrival,599);
  assert.deepEqual(run({day:0,classDay:1}),{status:'paused'});
});

test('every combination uses a connected, allowed path and the same clock arithmetic', () => {
  for (const stepFree of [true,false]) for (const westOut of [true,false]) for (const eastOut of [true,false]) {
    for (let now=585; now<=605; now++) {
      const result=run({stepFree, westOut, eastOut, now});
      if (stepFree && westOut && eastOut) {
        assert.deepEqual(result,{status:'blocked'});
        continue;
      }
      const r = result.route;
      assert.equal(r.nodes[0],'tram');
      assert.equal(r.nodes.at(-1),'studio');
      assert.equal(new Set(r.nodes).size,r.nodes.length);
      assert.ok(r.nodes.every(k=>points[k]?.every(Number.isFinite)));
      const forbidden={stairs:stepFree, west:westOut, east:eastOut};
      const total=r.legs.reduce((seconds,leg,i)=>{
        const [from,to]=r.nodes.slice(i,i+2);
        const edge=passages.find(([a,b])=>a===from && b===to || a===to && b===from);
        assert.ok(edge && !forbidden[edge[3]]);
        return seconds + edge[2] + (edge[4] ?? 0);
      },0);
      assert.equal(result.arrival,now+Math.ceil(total/60));
      assert.equal(result.spare,result.leaveBy-now);
    }
  }
});

test('no external assets, request APIs, browser storage or geolocation', () => {
  assert.doesNotMatch(html, /https?:|<script[^>]+src=|\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|geolocation|sendBeacon)\b/i);
});
