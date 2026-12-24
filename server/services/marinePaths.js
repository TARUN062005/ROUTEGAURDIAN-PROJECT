const Queue = require('tinyqueue').default;
let graph;
const key = p => p[0]+','+p[1];

function network(distance) {
  const nodes=new Map();
  function node(p) {
    const id=key(p);
    if(!nodes.has(id)) nodes.set(id,{point:p,edges:[]});
    return nodes.get(id);
  }
  const {marnet}=require('searoute-ts/dist/lib/utils.js');
  for(const {geometry} of marnet.features){
    const points=geometry.coordinates;
    for(let i=1;i<points.length;i++){
      const a=node(points[i-1]), b=node(points[i]);
      const edge={length:distance(a.point,b.point)};
      a.edges.push({next:b,edge});
      b.edges.push({next:a,edge});
    }
  }
  return nodes;
}

// Dijkstra with increasing costs on previously used edges. Report actual
// nautical geometry lengths, never the artificial search weights.
function search(start,end,penalties){
  const queue=new Queue([],(a,b)=>a.cost-b.cost);
  const costs=new Map([[start,0]]);
  queue.push({node:start,cost:0});
  while(queue.length){
    const item=queue.pop();
    if(item.cost!==costs.get(item.node)) continue;
    if(item.node===end){
      const points=[],edges=[];
      let length=0;
      for(let step=item;step;step=step.prev){
        points.push(step.node.point);
        if(step.edge){edges.push(step.edge);length+=step.edge.length;}
      }
      return {points:points.reverse(),edges,length};
    }
    for(const {next,edge} of item.node.edges){
      const cost=item.cost+edge.length*(penalties.get(edge)||1);
      if(cost>=(costs.get(next)??Infinity)) continue;
      costs.set(next,cost);
      queue.push({node:next,edge,cost,prev:item});
    }
  }
}

module.exports=function marinePaths(primary,distance){
  const points=primary.geometry.coordinates;
  graph ||= network(distance);
  const start=graph.get(key(points[0])),end=graph.get(key(points.at(-1)));
  if(!start||!end||start===end) return [primary];
  const penalties=new Map(), paths=[];
  for(let i=0;i<6 && paths.length<3;i++){
    const path=search(start,end,penalties);
    if(!path || !path.length) break;
    for(const edge of path.edges) penalties.set(edge,(penalties.get(edge)||1)+0.75);
    if(paths.length && path.length>paths[0].length*1.8) continue;
    if(paths.some(p=>path.edges.reduce((n,e)=>n+(p.used.has(e)?e.length:0),0)>
        0.88*Math.min(path.length,p.length))) continue;
    paths.push({...path,used:new Set(path.edges)});
  }
  return paths.length?paths.map(p=>({geometry:{coordinates:p.points},properties:{length:p.length}})):[primary];
};
