// @ts-check
const {km}=require('./intelligence/forecast');
const wrap=x=>(x+540)%360-180;
/** @param {[number,number][]} path @param {number} fraction */
exports.at=(path,fraction)=>{
 const lengths=path.slice(1).map((p,i)=>km(path[i],p));
 let left=lengths.reduce((a,b)=>a+b,0)*fraction;
 for(let i=0;i<lengths.length;i++){
   const d=lengths[i];
   if(d && left<=d){
     const [x,y]=path[i], [u,v]=path[i+1];
     return [wrap(x+wrap(u-x)*left/d),y+(v-y)*left/d];
   }
   left-=d;
 }
 return path[path.length-1];
};
/** Radial distance thinning in metres. @param {[number,number][]} path */
exports.simplify=path=>{
 let points=path, toleranceM=0;
 while(points.length>5000){
   toleranceM=toleranceM?2*toleranceM:1;
   points=[path[0]];
   for(let i=1;i<path.length-1;i++)
     if(km(points[points.length-1],path[i])*1000>=toleranceM)points.push(path[i]);
   points.push(path[path.length-1]);
 }
 return {points,toleranceM};
};
