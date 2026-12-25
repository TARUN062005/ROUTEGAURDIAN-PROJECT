const {client,lookup}=require('../intelligence/providers');
exports.analyze=()=>({status:'UNAVAILABLE',score:null});
exports.sample=async(path,mode)=>{
  if(!['car','truck','road','driving','bus'].includes(mode)) return null;
  const key=process.env.TOMTOM_API_KEY;
  if(!key || !path?.length) return exports.analyze();
  const results=await Promise.all([0.2,0.5,0.8].map(fraction=>{
    const [lon,lat]=path[Math.round((path.length-1)*fraction)];
    const point=lat.toFixed(4)+','+lon.toFixed(4);
    return lookup('TomTom',point,180000,async()=>{
      const response=await client.get('https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/10/json',
        {params:{point,key,unit:'KMPH'},timeout:3000});
      const d=response.data?.flowSegmentData;
      if(!d || !Number.isFinite(d.currentSpeed) || d.currentSpeed<0 ||
        !Number.isFinite(d.freeFlowSpeed) || d.freeFlowSpeed<=0 || typeof d.roadClosure!=='boolean') return null;
      return {point,speed:d.currentSpeed,free:d.freeFlowSpeed,closed:d.roadClosure};
    });
  }));
  const samples=[...new Map(results.filter(r=>r.data).map(r=>[r.data.point,r.data])).values()];
  if(!samples.length) return {status:results.some(r=>r.status==='RATE_LIMITED')?'RATE_LIMITED':'UNAVAILABLE',score:null};
  return {status:samples.length===3?'AVAILABLE':'PARTIAL',samples,score:null,
    checkedAt:results.filter(r=>r.data).map(r=>r.checkedAt).sort()[0]};
};
exports.describe=t=>!t?.samples?.length?(t?.status==='RATE_LIMITED'?'Traffic provider rate limited.':'Traffic data unavailable.'):
  'TomTom nearby road samples, km/h (current / free flow): '+t.samples.map(s=>
    s.closed?'closure reported':s.speed+' / '+s.free).join(', ')+'. Route delay unknown.';
