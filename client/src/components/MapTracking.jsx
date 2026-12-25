import {useEffect, useMemo, useRef, useState} from 'react';
import {Marker, useMap} from 'react-leaflet';
import {Crosshair} from 'lucide-react';
import L from 'leaflet';

import {vehicleArtwork} from './vehicleArtwork';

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
  const map=useMap();
  const marker=useRef(null);
  const progress=useRef(0);
  const route=useMemo(()=>isActive?makePath(coords):null,[coords,isActive]);
  const mode=freightMode==='air'?'air':['ship','sea'].includes(freightMode)?'ship':'truck';
  const label='Simulated '+({air:'plane',ship:'ship',truck:'car'})[mode];
  const icon=useMemo(()=>L.divIcon({
    className:'vehicle-preview',iconSize:[44,44],iconAnchor:[22,22],
    html:vehicleArtwork(mode)
  }),[mode]);
  useEffect(()=>{progress.current=0;},[route,simResetToken]);
  useEffect(()=>{
    if(!route?.total || !marker.current)return;
    const {path,total,projection}=route;
    let frame,previous,heading,idx=0;
    if(isNavigating && progress.current>=1)progress.current=0;
    const tick=now=>{
      const elapsed = previous === undefined ? 0 : Math.min(now-previous,80);
      if (isNavigating) progress.current = Math.min(1, progress.current + elapsed * speedMultiplier / 60000);
      previous=now;
      const distance=progress.current*total;
      while(idx<path.length-1 && distance>=path[idx+1].start)idx++;
      const {a,delta,length,start,angle}=path[idx];
      const point=projection.unproject(a.add(delta.multiplyBy((distance-start)/length)));
      marker.current.setLatLng(point);
      const svg=marker.current.getElement()?.firstElementChild;
      if (svg) {
        // Ease only the heading, keeping the position on the provider polyline.
        if (heading === undefined) heading = angle;
        const turn = ((angle - heading + 540) % 360 + 360) % 360 - 180;
        heading += turn * (1 - Math.exp(-elapsed / 105));
        // Leaflet rounds marker positions to whole pixels. Compensate at low zoom.
        const {x,y}=map.project(point);
        svg.style.transform = 'translate3d('+(x-Math.round(x))+'px,'+(y-Math.round(y))+'px,0) rotate('+heading+'deg)';
      }
      if(!isNavigating)return;
      if(progress.current>=1)onPlaybackEnd(false);
      else frame=requestAnimationFrame(tick);
    };
    tick(performance.now());
    return ()=>cancelAnimationFrame(frame);
  },[map,route,simResetToken,isNavigating,speedMultiplier,onPlaybackEnd]);
  if(!route?.total)return null;
  return <Marker ref={marker} position={coords[0]} icon={icon} interactive={false} keyboard={false} title={label} alt={label} zIndexOffset={6000}/>;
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
