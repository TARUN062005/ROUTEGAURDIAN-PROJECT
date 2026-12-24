import axios from "axios";
import { Fragment, useEffect, useMemo, useState } from 'react';
import { CircleMarker, Polyline, Tooltip, useMap } from 'react-leaflet';
import { normalizeTransportMode } from '../lib/transportMode';

const colors = { sea:'#00698c', road:'#87460e', air:'#6043ac' };

export default function SavedCorridors({ routes, onLoad }) {
  const map = useMap();
  const [loaded, setLoaded] = useState([]);
  useEffect(() => {
    // The archive endpoint intentionally omits geometry. Fetch only the rows on display.
    const controller = new AbortController();
    const load = async route => {
      if (route.routeGeometry || !/^[a-f0-9]{24}$/i.test(route.id)) return route;
      try {
        const { data } = await axios.get('/api/ai/shipment/' + encodeURIComponent(route.id),
          { signal: controller.signal });
        return { ...route, routeGeometry:data.shipment?.routeGeometry };
      } catch { return route; }
    };
    Promise.all(routes.slice(0,3).map(load)).then(items => {
      if (!controller.signal.aborted) setLoaded(items);
    });
    return () => controller.abort();
  }, [routes]);

  const paths = useMemo(() => loaded.flatMap(route => {
    const points = route.routeGeometry?.coordinates;
    if (!Array.isArray(points) || points.length < 2 ||
      !points.every(p => Array.isArray(p) && p.every(Number.isFinite) &&
        Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90)) return [];
    const line = [];
    for (const [lon,lat] of points) {
      const prev = line.at(-1)?.[1] ?? lon;
      line.push([lat,lon+360*Math.round((prev-lon)/360)]);
    }
    return [{ route, line, color:colors[normalizeTransportMode(route.mode)] || '#475569' }];
  }), [loaded]);

  useEffect(() => {
    if (!paths.length) return;
    const fit = () => {
      const {x,y} = map.getSize();
      const mobile = window.innerWidth <= 900;
      map.fitBounds(paths.flatMap(p => p.line), {
        paddingTopLeft:[mobile ? 30 : Math.min(415,x/2), 65],
        paddingBottomRight:[48, mobile ? y*.48+28 : 60],
        animate:false, maxZoom:9
      });
    };
    fit();
    map.on('resize',fit);
    return () => map.off('resize',fit);
  }, [map, paths]);

  return paths.map(({ route, line, color }) => {
    const handlers = { click: () => onLoad(route) };
    return <Fragment key={route.id}>
      <Polyline positions={line} pathOptions={{color:'white',weight:7,opacity:.85}} interactive={false}/>
      <Polyline positions={line} pathOptions={{color,weight:3.5}} eventHandlers={handlers}>
        <Tooltip sticky>{route.origin} → {route.destination}</Tooltip>
      </Polyline>
      {[0,line.length-1].map(i=><CircleMarker key={i} center={line[i]} radius={6}
        pathOptions={{fillOpacity:1,fillColor:color,color:'white',weight:2}} eventHandlers={handlers}>
        <Tooltip>{i ? route.destination : route.origin}</Tooltip>
      </CircleMarker>)}
    </Fragment>;
  });
}
