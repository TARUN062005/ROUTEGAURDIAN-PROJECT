import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, ChevronRight, Plane, Ship, Truck, Route, MessagesSquare, X } from 'lucide-react';
import { normalizeTransportMode, modeLabel } from '../lib/transportMode';

const icons = {sea:Ship, road:Truck, air:Plane};

function SavedRoute({route, onLoad}) {
  const mode = normalizeTransportMode(route.mode);
  const Icon = icons[mode] || Route;
  return <button className="desk-row" onClick={() => onLoad(route)}>
    <Icon size={19} aria-hidden />
    <span>
      <strong>{route.origin?.split(',')[0]} → {route.destination?.split(',')[0]}</strong>
      <small>{modeLabel(mode)}{route.distance > 0 && ' · '+Math.round(route.distance / 1000).toLocaleString()+' km'} · {Number.isFinite(route.riskScore) ? 'Risk '+route.riskScore+'/100' : 'Unassessed'}</small>
    </span>
    <ChevronRight size={16} aria-hidden />
  </button>;
}

export default function RouteDesk({ routes, status, onLoad, onPlan, onChat }) {
  const [compact, setCompact] = useState(false);
  if (compact) return <div className="rg-map-actions">
    <button className="rg-action" onClick={()=>setCompact(false)}>Route planner</button>
    <button className="rg-action" onClick={onChat}>Ask Routy</button>
  </div>;
  return <section className="route-desk" aria-label="Route planner">
    <div className="desk-title"><h1>Plan a route</h1>
      <button aria-label="Minimize planner" onClick={()=>setCompact(true)}><X size={18}/></button>
    </div>
    <button className="desk-plan" onClick={onPlan}>Choose origin and destination <ArrowRight size={18}/></button>
    <button className="desk-assist" onClick={onChat}><MessagesSquare size={18}/>Ask Routy</button>
    <div className="desk-recent">
      <h2>{status==='offline' ? 'Local history' : 'Recent shipments'}</h2>
      <Link to="/shipments">View all <ArrowUpRight size={14}/></Link>
    </div>
    <div className="desk-list">
      {status==='loading' ? <p role="status">Loading shipments…</p> :
        routes.length ? routes.slice(0,3).map(route=><SavedRoute key={route.id} route={route} onLoad={onLoad}/>) :
        <p>{status==='offline' ? 'Shipment history is unavailable.' : 'No saved shipments yet.'}</p>}
    </div>
  </section>;
}
