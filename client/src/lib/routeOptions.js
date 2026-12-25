export const routeColors=['#2563EB','#0D9488','#9333EA'];
export const letter=i=>'ABC'[i]||'';
export function routeLabel(i,replay=false){
  return replay?'Saved route': 'Route '+letter(i);
}
export function duration(seconds){
 if(!Number.isFinite(seconds))return 'Time unavailable';
 const mins=Math.round(seconds/60);
 return [mins>=60?Math.floor(mins/60)+' h':'', mins%60||!mins?mins%60+' min':''].filter(Boolean).join(' ');
}
export const stamp=(value,utc=false)=>value&&Number.isFinite(Date.parse(value))?
 new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
 timeZoneName:'short',timeZone:utc?'UTC':undefined}).format(new Date(value)):'Time unavailable';
