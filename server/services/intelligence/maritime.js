const { client, lookup, hour } = require('./providers');
const { km } = require('./forecast');
const base = 'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/';
const zones = [
  ['chokepoint1','Suez Canal',32.44,30.59], ['chokepoint2','Panama Canal',-79.77,9.12],
  ['chokepoint4','Bab el-Mandeb',43.35,12.79], ['chokepoint5','Strait of Malacca',102.67,1.52],
  ['chokepoint6','Strait of Hormuz',56.86,26.30],
  [null,'Red Sea',38.6,20.4]
];

// Sample each segment at <=25 km, including the antimeridian.
function crossings(path) {
  const hits = new Set();
  let length = 0;
  for (let i=1; i<path.length; i++) {
    const a = path[i-1], b = path[i];
    const dist = km(a,b);
    length += dist;
    if (length > 50000) throw new RangeError('Route too long');
    const n = Math.max(1,Math.ceil(dist/25));
    for (let j=0; j<=n; j++) {
      const lat = a[1]+(b[1]-a[1])*j/n;
      const lon = (a[0]+((b[0]-a[0]+540)%360-180)*j/n+540)%360-180;
      for (const z of zones) {
        const match = z[0] ? km([lon,lat],[z[2],z[3]]) < 100 :
          lat >= 12.6 && lat <= 29.9 && Math.abs(lon - (51 - 0.62*lat)) <= 2.5;
        if (match) hits.add(z);
      }
    }
  }
  return [...hits].map(([id,name,lon,lat])=>({id,name,lon,lat}));
}

async function query(table, params) {
  const { data } = await client.get(base + table + '/FeatureServer/0/query', {
    params: { f:'json', returnGeometry:false, ...params }
  });
  if (data.error) throw Object.assign(new Error('PortWatch unavailable'), { code:data.error.code });
  return data.features?.map(f=>f.attributes);
}
function summarize(rows, field, now=Date.now()) {
  if (!Array.isArray(rows)) return null;
  const valid = rows.filter(r => /^\d{4}-\d\d-\d\d$/.test(r.date) &&
    Date.parse(r.date) <= now && Number.isInteger(r[field]) && r[field]>=0);
  const last = valid[0];
  if (!last) return null;
  const prior = valid.slice(1,8);
  const contiguous = prior.length === 7 && prior.every((r,i) =>
    Date.parse(last.date)-Date.parse(r.date) === (i+1)*86400000);
  const baseline = contiguous ? prior.reduce((n,r)=>n+r[field],0)/7 : null;
  const ageDays = Math.floor((now-Date.parse(last.date))/86400000);
  const drop = baseline > 0 ? Math.max(0,1-last[field]/baseline) : null;
  return { date:last.date, count:last[field], baseline, drop, ageDays,
    alert: ageDays <= 7 && drop >= 0.5 ? 'Activity down at least 50%; cause unknown' : null };
}
function activity(id) {
  if (!/^(port|chokepoint)[0-9]+$/.test(id)) throw new RangeError('Invalid PortWatch identifier');
  const port = id.startsWith('port');
  const field = port ? 'portcalls' : 'n_total';
  return lookup('IMF PortWatch',id,6*hour,async () => summarize(await query(
    port ? 'Daily_Ports_Data' : 'Daily_Chokepoints_Data',
    { where:"portid='"+id+"'", orderByFields:'date DESC', resultRecordCount:8, outFields:'date,'+field }
  ),field));
}

async function maritime(path) {
  const regions = crossings(path);
  const catalog = await lookup('IMF PortWatch','ports',24*hour,async () => {
    const rows = await query('PortWatch_ports_database',{ where:'1=1',outFields:'portid,portname,lat,lon' });
    return rows?.filter(r => /^port\d+$/.test(r.portid) && Number.isFinite(r.lon) && Number.isFinite(r.lat));
  });
  const end = path.at(-1);
  const ports = (catalog.data || []).map(r=>({ id:r.portid,name:r.portname,lat:r.lat,lon:r.lon,
    distanceKm:Math.round(km(end,[r.lon,r.lat])) })).filter(p=>p.distanceKm<=200)
    .sort((a,b)=>a.distanceKm-b.distanceKm).slice(0,3);
  // One request per table, even when several nearby ports share the route.
  await Promise.all([regions.filter(r=>r.id), ports].map(async group => {
    if (!group.length) return;
    const ids = group.map(r=>r.id).sort();
    const port = ids[0].startsWith('port');
    const field = port ? 'portcalls' : 'n_total';
    const batch = await lookup('IMF PortWatch', 'group:'+ids.join(','), 6*hour, async () => {
      const rows = await query(port ? 'Daily_Ports_Data' : 'Daily_Chokepoints_Data', {
        where: "portid IN ('"+ids.join("','")+"')", orderByFields:'date DESC',
        resultRecordCount:32*ids.length, outFields:'portid,date,'+field
      });
      return rows?.length ? rows : null;
    });
    for (const target of group) {
      const data = summarize(batch.data?.filter(r=>r.portid===target.id), field);
      target.activity = { ...batch, data, status: !data && batch.status==='AVAILABLE' ? 'UNAVAILABLE' : batch.status };
    }
  }));
  return { regions, ports, catalogStatus:catalog.status, source:'https://portwatch.imf.org/',
    note:'Historical vessel counts. Nearby ports require operator checks. Proximity does not confirm transit.' };
}

async function vessel(mmsi) {
  if (!/^[1-9]\d{8}$/.test(mmsi)) throw new RangeError('Expected nine digit MMSI');
  const { BARENTSWATCH_CLIENT_ID: id, BARENTSWATCH_CLIENT_SECRET: secret } = process.env;
  if (!id || !secret) return { status:'UNAVAILABLE', reason:'BarentsWatch registration required' };
  return lookup('BarentsWatch',mmsi,5*60000,async () => {
    const auth = await client.post('https://id.barentswatch.no/connect/token',
      new URLSearchParams({ client_id:id, client_secret:secret, scope:'ais', grant_type:'client_credentials' }));
    if (!auth.data?.access_token) return null;
    const {data} = await client.get('https://historic.ais.barentswatch.no/v1/historic/trackslast24hours/'+mmsi,
      { headers:{Authorization:'Bearer '+auth.data.access_token} });
    if (!Array.isArray(data)) return null;
    const track = data.map(r=>({lat:r.latitude,lon:r.longitude,time:r.msgtime || r.msgTime}))
      .filter(p=>Number.isFinite(p.lon) && Math.abs(p.lon)<=180 && Number.isFinite(p.lat) &&
        Math.abs(p.lat)<=90 && Date.parse(p.time)<=Date.now() && Date.parse(p.time)>Date.now()-24*hour)
      .sort((a,b)=>Date.parse(a.time)-Date.parse(b.time)).slice(-500);
    return track.length ? { track, last:track.at(-1), kind:'HISTORICAL AIS' } : null;
  });
}
module.exports = { maritime, vessel, crossings, summarize, activity, zones };
