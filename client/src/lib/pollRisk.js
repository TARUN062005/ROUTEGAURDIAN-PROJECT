// @ts-check
import axios from 'axios';
/** @param {string} base @param {object} body @param {AbortSignal} parent */
export async function pollRisk(base,body,parent){
  const deadline=Date.now()+90000;
  const signal=AbortSignal.any([parent,AbortSignal.timeout(90000)]);
  const options=()=>({signal,timeout:Math.max(1,Math.min(15000,deadline-Date.now()))});
  let {data}=await axios.post(base+'/analyze',body,options());
  const jobId=data.jobId;
  for(let i=0;data.status==='processing' && i<22;i++){
    signal.throwIfAborted();
    const delay=Math.min(6000,800*1.5**i)+Math.random()*300;
    if(Date.now()+delay>=deadline)break;
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve(true);},delay);
      function stop(){clearTimeout(timer);reject(signal.reason);}
      signal.addEventListener('abort',stop,{once:true});
    });
    data=(await axios.get(base+'/status/'+jobId,options())).data;
  }
  if(!data.success || data.status!=='completed' || !data.result)throw Error('Assessment unavailable');
  return {...data.result,jobId};
}
