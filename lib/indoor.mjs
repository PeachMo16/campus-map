// One drawing, unit-square coordinates. Times in seconds and distances in metres.
export const limits = Object.freeze({points:300, links:800, bytes:6*1024*1024});
export const kinds = Object.freeze(['level','ramp','stairs','lift','unknown']);

export function blankMap() {
  return {format:'seeya.indoor.v1', plan:null, aspect:1.5, width:50, points:[], links:[],
    start:null, end:null, stepFree:true};
}

function requireValue(ok, field) {
  if (!ok) throw new TypeError('Invalid '+field);
}
const bounded = (n,min,max) => Number.isFinite(n) && n>=min && n<=max;
const cleanId = id => Number.isSafeInteger(id) && id>0 && id<=1_000_000;

// Reconstruct known fields, including the allowed local raster formats. No external URLs.
export function readMap(input) {
  const m=typeof input==='string' ? JSON.parse(input) : input;
  requireValue(m?.format===blankMap().format,'format');
  requireValue(bounded(m.width,0.1,10000) && bounded(m.aspect,0.1,10),'dimensions');
  requireValue(m.plan===null || (typeof m.plan==='string' && m.plan.length<=limits.bytes*4/3+32 &&
    /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(m.plan)), 'plan');
  requireValue(Array.isArray(m.points) && m.points.length<=limits.points,'points');
  requireValue(Array.isArray(m.links) && m.links.length<=limits.links,'links');
  const ids=new Set(), pairs=new Set();
  const points=m.points.map(({id,x,y,label})=>{
    requireValue(cleanId(id) && !ids.has(id) && bounded(x,0,1) && bounded(y,0,1),'point');
    requireValue(typeof label==='string' && label.length<=64 && label.trim().length,'label');
    ids.add(id);
    return {id,x,y,label:label.trim()};
  });
  const links=m.links.map(({from,to,kind,metres,closed})=>{
    const pair=[Math.min(from,to), Math.max(from,to)].join('/');
    requireValue(ids.has(from) && ids.has(to) && from!==to && !pairs.has(pair),'endpoints');
    requireValue(kinds.includes(kind) && (metres===null || bounded(metres,0,100000)) &&
      typeof closed==='boolean','link');
    pairs.add(pair);
    return {from,to,kind,metres,closed};
  });
  requireValue([m.start,m.end].every(id=>id===null || ids.has(id)) && typeof m.stepFree==='boolean','selection');
  return {format:m.format,plan:m.plan,aspect:m.aspect,width:m.width,points,links,start:m.start,end:m.end,stepFree:m.stepFree};
}

export function measure(map,link) {
  if(link.metres!==null) return link.metres;
  if(link.kind==='lift' || link.kind==='stairs') return 0;
  const a=map.points.find(p=>p.id===link.from), b=map.points.find(p=>p.id===link.to);
  return Math.hypot(a.x-b.x, (a.y-b.y)/map.aspect)*map.width;
}

// Dijkstra over undirected links. All costs are nonnegative, so a settled vertex stays settled.
export function findPath(input, options={}) {
  const m=readMap(input);
  const {from=m.start,to=m.end,stepFree=m.stepFree}=options;
  const graph=new Map(m.points.map(p=>[p.id,[]]));
  requireValue(typeof stepFree==='boolean','stepFree');
  if(from===null || to===null) return null;
  requireValue(graph.has(from) && graph.has(to),'selection');
  m.links.forEach((link,index)=>{
    if(link.closed || (stepFree && ['stairs','unknown'].includes(link.kind))) return;
    const metres=measure(m,link);
    const seconds=metres+(link.kind==='lift'?75:link.kind==='stairs'?20:0);
    const edge={index,kind:link.kind,metres,seconds};
    graph.get(link.from).push({...edge,from:link.from,to:link.to});
    graph.get(link.to).push({...edge,from:link.to,to:link.from});
  });
  const costs=new Map([[from,0]]), prev=new Map(), remaining=new Set(graph.keys());
  while(remaining.size) {
    let here, least=Infinity;
    for(const id of remaining) if(costs.get(id)<least) {here=id;least=costs.get(id);}
    if(here===undefined) return null;
    if(here===to) break;
    remaining.delete(here);
    for(const edge of graph.get(here)){
      const next=least+edge.seconds;
      if(next<(costs.get(edge.to)??Infinity)){
        costs.set(edge.to,next);
        prev.set(edge.to,edge);
      }
    }
  }
  const legs=[];
  for(let at=to;at!==from;at=prev.get(at).from) legs.unshift(prev.get(at));
  return {nodes:[from,...legs.map(e=>e.to)],legs,metres:legs.reduce((n,e)=>n+e.metres,0),seconds:costs.get(to)};
}
