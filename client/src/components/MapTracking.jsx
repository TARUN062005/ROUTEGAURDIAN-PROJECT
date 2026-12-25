import {useEffect, useMemo, useRef, useState} from 'react';
import {Marker, useMap} from 'react-leaflet';
import {Crosshair} from 'lucide-react';
import L from 'leaflet';

const shapes = {
  air: '<path d="M12 1Q14 1 14 5V9L23 15V17L14 14V19L17 21V23L12 22L7 23V21L10 19V14L1 17V15L10 9V5Q10 1 12 1"/>',
  ship: '<path d="M12 1L19 7L18 22H6L5 7Z"/><path fill="#17364d" d="M8 9h8v6H8zm0 8h8v2H8z"/>',
  truck: '<rect x="5" y="1" width="14" height="22" rx="5"/><path fill="#17364d" d="M7 6h10l-1 4H8zm1 10h8l1 3H7z"/><path stroke="#f97350" stroke-width="2" d="M7 21h3m4 0h3"/>',
};

// Interpolate along the same projected segments that Leaflet draws.
function makePath(coords){
  const projection=L.CRS.EPSG3857;
  const path=[];
  let total=0;
  for(let i=1;i<coords.length;i++){
    const start=L.latLng(coords[i-1]), end=L.latLng(coords[i]);
    const length=start.distanceTo(end);
    if(!length)continue;
    const a=projection.project(start), delta=projection.project(end).subtract(a);
    path.push({a,delta,length,start:total,angle:Math.atan2(delta.x,delta.y)*180/Math.PI});
    total+=length;
  }
  return {path,total,projection};
}

export function NavigationSimulator({coords,isActive,isNavigating,speedMultiplier,freightMode,simResetToken,onPlaybackEnd}){
  const marker=useRef(null);
  const progress=useRef(0);
  const route=useMemo(()=>isActive?makePath(coords):null,[coords,isActive]);
  const mode=freightMode==='air'?'air':freightMode==='ship'?'ship':'truck';
  const label='Simulated '+({air:'plane',ship:'ship',truck:'car'})[mode];
  const icon=useMemo(()=>L.divIcon({
    className:'vehicle-preview',iconSize:[34,34],
    html:'<svg viewBox="0 0 24 24" fill="white" aria-hidden="true">'+shapes[mode]+'</svg>'
  }),[mode]);
  useEffect(()=>{progress.current=0;},[route,simResetToken]);
  useEffect(()=>{
    if(!route?.total || !marker.current)return;
    const {path,total,projection}=route;
    let frame,previous,idx=0;
    if(isNavigating && progress.current>=1)progress.current=0;
    const tick=now=>{
      if(previous!==undefined)progress.current=Math.min(1,progress.current+Math.min(now-previous,80)*speedMultiplier/30000);
      previous=now;
      const distance=progress.current*total;
      while(idx<path.length-1 && distance>=path[idx+1].start)idx++;
      const {a,delta,length,start,angle}=path[idx];
      marker.current.setLatLng(projection.unproject(a.add(delta.multiplyBy((distance-start)/length))));
      const svg=marker.current.getElement()?.firstElementChild;
      if(svg)svg.style.transform='rotate('+angle+'deg)';
      if(!isNavigating)return;
      if(progress.current>=1)onPlaybackEnd(false);
      else frame=requestAnimationFrame(tick);
    };
    tick(performance.now());
    return ()=>cancelAnimationFrame(frame);
  },[route,simResetToken,isNavigating,speedMultiplier,onPlaybackEnd]);
  if(!route?.total)return null;
  return <Marker ref={marker} position={coords[0]} icon={icon} title={label} alt={label} zIndexOffset={6000}/>;
}

const locationIcon=L.divIcon({className:'device-position',iconSize:[18,18]});
export function LocateMeButton(){
  const map=useMap();
  const [enabled,setEnabled]=useState(false);
  const [point,setPoint]=useState(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    if(!enabled)return;
    let first=true,active=true;
    const fail=err=>{
      if(!active)return;
      setError(err?.code===1?'Location permission denied.':'Location unavailable. Try again.');
      setEnabled(false);
      setPoint(null);
    };
    const geo=navigator.geolocation;
    if(!geo){fail();return;}
    const watch=geo.watchPosition(({coords})=>{
      if(!active)return;
      const next=[coords.latitude,coords.longitude];
      setPoint(next);
      if(first){
        map.setView(next,Math.max(map.getZoom(),13),{animate:false});
        first=false;
      }
    },fail,{enableHighAccuracy:true,timeout:15000,maximumAge:5000});
    return ()=>{active=false;geo.clearWatch(watch);};
  },[map,enabled]);
  const label=enabled?'Stop showing my location':'Show my location';
  return <>
    {point && <Marker position={point} icon={locationIcon} title="Your device location" alt="Your device location" zIndexOffset={7000}/>}
    <div className="leaflet-bottom leaflet-right" style={{marginBottom:90}}>
      <div className="leaflet-control location-control" onClick={e=>e.stopPropagation()}>
        {error && <span role="status">{error}</span>}
        <button title="My location" aria-label={label} aria-pressed={enabled} aria-busy={enabled&&!point}
          onClick={()=>{setError('');setPoint(null);setEnabled(!enabled);}}>
          <Crosshair size={17}/>
        </button>
      </div>
    </div>
  </>;
}
