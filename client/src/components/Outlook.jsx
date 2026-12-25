import { useState } from 'react';
import axios from 'axios';
import API_BASE from '../lib/apiBase';

const base = API_BASE + '/api/ai/intelligence/';
const pct = v => v == null ? 'unknown' : Math.round(100*v)+'%';

export default function Outlook({intel,setTrack}) {
  const [status,setStatus] = useState('');
  const [health,setHealth] = useState({});
  if (!intel || intel.loading) return null;
  const {weather:w,marine:m} = intel.outlook || {};
  const load = async e => {
    e.preventDefault();
    setTrack(null);
    setStatus('Checking…');
    try {
      const {data} = await axios.get(base+'vessel/'+encodeURIComponent(e.target.elements.mmsi.value));
      setStatus(data.data ? 'Historical AIS · '+data.data.last.time : data.reason || data.status);
      setTrack(data.data || null);
    } catch { setStatus('AIS unavailable'); }
  };
  return <section className="rounded-xl bg-slate-900 p-3 text-xs text-slate-300 space-y-2">
    <strong className="text-cyan-300">Route outlook · {w?.confidence || 'Unavailable'}</strong>
    {intel.assessment?.departureAt && <p>Forecast departure: {intel.assessment.departureAt} (UTC)</p>}
    <p title={intel.assessment?.method}>Combined exposure {pct(intel.assessment?.exposure)} · Forecast coverage {pct(w?.coverage)}</p>
    {w && <>
      <p>Warning share {pct(w.exposure)} · Depart 24h later {pct(w.laterExposure)}</p>
      <details><summary className="cursor-pointer">Surface forecast by ETA (UTC)</summary>
        {w.rows.map(({forecast:f,eta,km,warnings,covered},i)=><div key={i} className="py-2 border-b border-slate-700">
          <b>{km} km · {eta.slice(0,16).replace('T',' ')}</b>
          <p>Wind {f.wind_speed_10m ?? '—'} km/h · Gust {f.wind_gusts_10m ?? '—'} km/h</p>
          {'wave_height' in f && <p>Waves {f.wave_height ?? '—'} m / {f.wave_period ?? '—'} s / {f.wave_direction ?? '—'}° · Current {f.ocean_current_velocity ?? '—'} km/h · Sea {f.sea_surface_temperature ?? '—'} °C</p>}
          <span className="text-orange-300">{warnings.join(', ')} {!covered && 'Incomplete'}</span>
        </div>)}
        <a href={w.source}>Open-Meteo</a> · {w.advisory}
        {w.providers.map(p=><p key={p.provider}>{p.provider} {p.status} {p.cached?'cached':''} {p.checkedAt}</p>)}
      </details>
    </>}
    {intel.outlook?.traffic && <p>{intel.outlook.traffic.samples?.length
      ? 'Nearby road speeds (current / free flow) · '+intel.outlook.traffic.samples.map(s=>s.closed?'Closure reported':s.speed+' / '+s.free+' km/h').join(' · ')
      : intel.outlook.traffic.status==='RATE_LIMITED'?'Traffic provider rate limited.':'Traffic unavailable. Travel times exclude congestion.'}</p>}
    {m && <details><summary className="cursor-pointer">Sea corridors & nearby ports · {m.catalogStatus}</summary>
      {[...m.regions,...m.ports].map(p=>{
        const d=p.activity?.data;
        return <p key={p.name} className="py-1">{p.name} · {d ? d.date+' · '+d.count+' vs 7-day mean '+(d.baseline?.toFixed(1) ?? 'unknown') : p.activity?.status || 'No counts'} {d?.alert && '· Activity drop'}</p>;
      })}
      <a href={m.source}>IMF PortWatch</a> · {m.note}
      <form onSubmit={load} className="my-2 flex gap-2">
        <input className="bg-slate-800 w-28" name="mmsi" required pattern="[0-9]{9}" placeholder="9-digit MMSI"/>
        <button>BarentsWatch AIS</button>
      </form>{status}
    </details>}
    <button onClick={()=>axios.get(base+'health').then(r=>setHealth(r.data)).catch(()=>setHealth({Providers:{status:'Unavailable'}}))}>Last provider checks</button>
    {Object.entries(health).map(([k,v])=><p key={k}>{k} · {v.status} {v.checkedAt}</p>)}
  </section>;
}
