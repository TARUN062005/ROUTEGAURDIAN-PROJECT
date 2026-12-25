import {useMemo,useState} from 'react';
import {latLng} from 'leaflet';
import {letter,stamp} from '../lib/routeOptions';

function profile(route){
 const path=route.coords||[];
 if(path.length<2)return null;
 const lengths=[0];
 path.slice(1).forEach((point,i)=>lengths.push(lengths[i]+latLng(path[i]).distanceTo(point)));
 const length=lengths.at(-1);
 if(!length)return null;
 const km=(route.distance||length)/1000;
 function position(f){
   const target=f*length;
   let lo=0,hi=path.length-1;
   while(hi-lo>1){const m=(lo+hi)>>1;if(lengths[m]<target)lo=m;else hi=m;}
   const t=(target-lengths[lo])/(lengths[hi]-lengths[lo]||1);
   return path[lo].map((v,i)=>v+(path[hi][i]-v)*t);
 }
 const intel=route.intelligence, weather=intel?.outlook?.weather;
 const rows=(weather?.rows||[]).filter(s=>Number.isFinite(s.km)).map(s=>({f:s.km/km,time:s.eta,
    desc:!s.covered?'Forecast unavailable':s.warnings?.length?s.warnings.join(', '):'Wind '+(s.forecast?.wind_speed_10m??'unknown')+' km/h',
    source:'Open-Meteo',gap:!s.covered,warn:s.warnings?.length}));
 const project=(pair,source,desc,time)=>{
   if(!Array.isArray(pair)||pair.length!==2||!pair.every(Number.isFinite))return;
   let best=Infinity,f=0;
   for(let i=1;i<path.length;i++){
     const [a,b]=path[i-1],x=path[i][0]-a,y=path[i][1]-b;
     const t=Math.min(1,Math.max(0,((pair[0]-a)*x+(pair[1]-b)*y)/(x*x+y*y||1)));
     const distance=latLng(pair).distanceTo([a+t*x,b+t*y]);
     if(distance<best){best=distance;f=(lengths[i-1]+(lengths[i]-lengths[i-1])*t)/length;}
   }
   rows.push({f,source,desc,time,approx:true});
 };
 for(const p of intel?.outlook?.traffic?.samples||[])project(typeof p.point==='string'?p.point.split(',').map(Number):p.point,'TomTom',p.closed?'Reported closure':Number.isFinite(p.speed)?p.speed+' km/h':'Speed unavailable',intel.outlook.traffic.checkedAt);
 for(const e of intel?.events||[])project(e.location,e.publisher||e.provider||'Incident report',e.headline,e.published_at);
 return {rows:rows.sort((a,b)=>a.f-b.f),position,km,weather:weather?.rows?.length};
}

export default function PassageStrip({route,index,onPoint}){
 const data=useMemo(()=>profile(route),[route]);
 const [cursor,setCursor]=useState(0),[utc,setUtc]=useState(false);
 if(!data)return null;
 const {rows,position,km,weather}=data;
 const move=f=>{setCursor(f);onPoint({route,point:position(f)});};
 const nearest=rows.reduce((a,b)=>!a||Math.abs(b.f-cursor)<Math.abs(a.f-cursor)?b:a,null);
 return <section className="passage-strip" aria-label="Passage strip">
 <div><strong>Route {letter(index)} / {Math.round(cursor*km)} km</strong>
 <details><summary>Table ({rows.length})</summary><div>
 <label><input type="checkbox" checked={utc} onChange={e=>setUtc(e.target.checked)}/> UTC</label>
 <table><caption>Approximate positions marked ~</caption><thead><tr><th>Distance</th><th>Source and time</th><th>Observation</th></tr></thead>
 <tbody>{rows.map((r,i)=><tr key={i}><td><button onClick={()=>move(r.f)}>{r.approx?'~':''}{Math.round(r.f*km)} km</button></td><td>{r.source}<br/>{stamp(r.time,utc)}</td><td>{r.desc}</td></tr>)}</tbody></table>
 {!rows.length&&'No observations available.'}</div></details></div>
 <div className={'passage-track '+(!weather?'hatch':'')}>
 {rows.map((r,i)=><i key={i} className={r.gap?'hatch':r.warn?'warn':''} style={{left:Math.min(99,r.f*100)+'%',width:r.gap?100/weather+'%':undefined}}/>)}
 <input type="range" aria-label="Distance along route" aria-valuetext={Math.round(cursor*km)+' km'} min={0} max={1000} value={Math.round(cursor*1000)} onChange={e=>move(e.target.value/1000)}/>
 </div>
 <p>{nearest?(nearest.approx?'Approx. ':'')+nearest.source+' / '+nearest.desc+' / '+stamp(nearest.time,utc):route.intelligence?.loading?'Checking conditions':'No observations along this route'}</p>
 </section>
}
