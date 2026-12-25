// Rank complete provider geometries. Risk is assessed separately after routing.
function fastest(routes) {
  const seen=new Set(), choices=[];
  const sorted=routes.filter(r=>Number.isFinite(r.duration) && r.duration>0 &&
    Number.isFinite(r.distance) && r.distance>0 && r.geometry?.coordinates?.length>=2)
    .sort((a,b)=>a.duration-b.duration || a.distance-b.distance);
  for(const route of sorted){
    const signature=route.geometry.coordinates.map(([x,y])=>x.toFixed(5)+','+y.toFixed(5)).join(';');
    if(seen.has(signature)) continue;
    seen.add(signature);
    const id=choices.length;
    choices.push({...route,id,type:id?'Alternative '+id:'Fastest estimate',optimal:id===0});
    if(choices.length===3) break;
  }
  return choices;
}
module.exports={fastest};
