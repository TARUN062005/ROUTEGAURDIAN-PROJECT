const metrics = require('./gateway');
function stream(handler){
  return async (req,res,next)=>{
    const start=Date.now();
    metrics.record('chat','calls');
    res.once('finish',()=>metrics.record('chat','samples',Date.now()-start));
    if(req.get('accept')==='application/x-ndjson'){
      res.set({'Content-Type':'application/x-ndjson','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'});
      res.locals.progress=progress=>{
        res.write(JSON.stringify({progress})+'\n');
        res.flush?.();
      };
      res.json=data=>res.end(JSON.stringify(data)+'\n');
    }
    try {await handler(req,res);}
    catch(error){
      metrics.record('chat','failures');
      if(res.headersSent) return res.end('{"success":false,"error":"Chat failed"}\n');
      next(error);
    }
  };
}
async function dashboard(req,res) {
  if(process.env.NODE_ENV!=='development'||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))
    return res.sendStatus(404);
  const db=require('../../utils/dbConnector').prisma;
  const [mongo,worker]=await Promise.all([
    db.$runCommandRaw({ping:1}).then(()=>true).catch(()=>false),
    require('axios').get(require('../GeoRiskService').baseUrl+'/worker-status',{timeout:2500})
      .then(r=>r.data).catch(()=>({status:'unknown'}))
  ]);
  const provider=process.env.ROUTY_PROVIDER || (process.env.GEMINI_API_KEY?'gemini':'local');
  const result={provider,mongo,worker,road:(process.env.TOMTOM_API_KEY || process.env.OSRM_BASE_URL)?'configured':'demo',
    traffic:process.env.TOMTOM_API_KEY?'configured':'unavailable',
    vessel:process.env.BARENTSWATCH_CLIENT_ID && process.env.BARENTSWATCH_CLIENT_SECRET?'configured':'unavailable',requests:metrics.snapshot(),providers:require('../intelligence/providers').health};
  res.set('Cache-Control','no-store');
  if(!req.accepts('html')||req.query.json) return res.json(result);
  const escape=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;');
  const table=rows=>rows.map(row=>'<tr>'+row.map(cell=>'<td>'+escape(cell??'—')+'</td>').join('')+'</tr>').join('');
  const columns=[...new Set(result.requests.flatMap(Object.keys))];
  res.send('<meta name="viewport" content="width=device-width"><title>Routy diagnostics</title><h1>Routy diagnostics</h1>'+
    '<p>Routy provider '+escape(provider)+'</p><p>Road routing '+result.road+' · Traffic '+result.traffic+' · Vessel history '+result.vessel+'</p><p>MongoDB '+(mongo?'connected':'unavailable')+'</p><h2>Worker</h2><pre>'+escape(JSON.stringify(worker,null,2))+
    '</pre><h2>Requests since startup</h2><table cellpadding="8">'+table([columns,...result.requests.map(row=>columns.map(k=>row[k]))])+
    '</table><h2>Providers</h2><pre>'+escape(JSON.stringify(result.providers,null,2))+'</pre>');
}
module.exports={stream,dashboard};
