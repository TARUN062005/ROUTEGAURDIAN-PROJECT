import {motion} from 'framer-motion';
import {CircleHelp,TriangleAlert,Info} from 'lucide-react';
import {routeColors,letter,duration} from '../lib/routeOptions';

function SeverityMark({intel}){
 const a=intel?.assessment;
 const score=a?a.riskIndex:intel?.riskScore;
 const severity=a?.severity||intel?.severity||'UNKNOWN';
 const known=Number.isFinite(score) && !intel?.loading;
 const Icon=!known?CircleHelp:severity==='LOW'?Info:TriangleAlert;
 return <span className="severity-mark" data-level={known?severity:'UNKNOWN'}>
   <Icon size={16}/>{intel?.loading?'Assessing':known?'Risk '+score+' / 100':'Not assessed'}
   {known&&<small>{severity.toLowerCase()}</small>}
 </span>
}

function Recommendation({routes,rec}){
 const gaps=routes.flatMap((r,i)=>{
   const a=r.intelligence?.assessment;
   if(r.intelligence?.loading)return [];
   const w=a?.coverage?.weather;
   return w==='ok'?[]:[letter(i)+' weather '+(w||'unavailable')];
 });
 const i=rec?.recommendedIndex, best=routes[i];
 const [first,second]=routes;
 const a=first?.intelligence?.assessment, b=second?.intelligence?.assessment;
 const compare=Number.isFinite(a?.riskIndex)&&Number.isFinite(b?.riskIndex)
   && a.coverage?.weather==='ok' && b.coverage?.weather==='ok'
   && b.riskIndex<a.riskIndex && second.duration>first.duration;
 const difference=best?.duration-routes[0]?.duration;
 return <div className="passage-reason" aria-live="polite">
   {routes.length>1 && (best?<p><b>{letter(i)} ranks first.</b> {rec.reasoning} {difference>0?duration(difference)+' longer than A. ':''}{rec.tradeoff}</p>:
     routes.some(r=>r.intelligence?.loading)?'Checking evidence for each route.':compare?'B has lower reported exposure than A and takes '+duration(second.duration-first.duration)+' longer.':'No recommendation with the evidence available.')}
   {gaps.length>0&&<p>{gaps.join('. ')}. Not fully assessed.</p>}
 </div>
}

export default function Comparison({routes,index,select,rec,replay,mode}){
 return <section aria-label="Passage options" className="comparison">
 {routes.slice(0,3).map((r,i)=><motion.button key={i} className="passage-row" aria-pressed={index===i} onClick={()=>select(i)}
   style={{'--ink':routeColors[i]}} whileTap={{scale:.99}} transition={{type:'spring',stiffness:450,damping:36}}>
   <b className="route-letter">{letter(i)}</b>
   <span><strong>{duration(r.duration)}</strong> &middot; {Number.isFinite(r.distance)?Math.round(r.distance/1000)+' km':'Distance unavailable'}
     <small>{replay?'Saved route':routes.length===1?'Estimate':routes.every(other=>Number.isFinite(other.duration)&&other.duration>=r.duration)?'Fastest estimate':rec?.recommendedIndex===i && Number.isFinite(r.intelligence?.assessment?.riskIndex) && r.intelligence.assessment.riskIndex<routes[0].intelligence?.assessment?.riskIndex?'Lower exposure':'Alt '+i}</small></span>
   <SeverityMark intel={r.intelligence}/>
   <span className="coverage-note"><i aria-hidden="true"/>
    {r.intelligence?.loading ? 'Checking evidence' : ['weather','geography'].map(key=>{
      const value=r.intelligence?.assessment?.coverage?.[key];
      return <span key={key}>{key==='geography'?'Geo':'Weather'} {typeof value==='string'?value.replaceAll('_',' '):'unknown'}</span>;
    })}
   </span>
 </motion.button>)}
 {mode!=='truck'&&<p>{mode==='air'?'Estimated air corridor, assuming 900 km/h':'Sea estimate, assuming 14 kn'}</p>}
 {!replay&&<Recommendation routes={routes} rec={rec}/>}
 </section>
}
