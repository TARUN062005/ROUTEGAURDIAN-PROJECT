import {Canvas,useLoader,useThree} from '@react-three/fiber';
import {useRef,useMemo} from 'react';
import {TextureLoader,Vector3,CatmullRomCurve3,SRGBColorSpace} from 'three';
import {routeColors} from '../lib/routeOptions';

function point([lon,lat]){
 const x=lon*Math.PI/180,y=lat*Math.PI/180;
 return new Vector3(Math.cos(x)*Math.cos(y),Math.sin(y),-Math.sin(x)*Math.cos(y));
}
function arc([a,b]){
 return new CatmullRomCurve3(Array.from({length:61},(_,i)=>{
   const f=i/60;
   return point(a).lerp(point(b),f).normalize().multiplyScalar(1.03+.09*Math.sin(Math.PI*f));
 }));
}
const paths=[[[73,19],[104,1]],[[77,29],[78,17]],[[80,13],[55,25]]];
function World({active}){
 const group=useRef(),drag=useRef(null),invalidate=useThree(s=>s.invalidate);
 const map=useLoader(TextureLoader,'/land.svg');
 const curves=useMemo(()=>paths.map(arc),[]);
 return <group ref={group} rotation={[.28,-2.9,0]} onPointerDown={e=>{drag.current=e.clientX;e.target.setPointerCapture(e.pointerId);}}
    onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}
    onPointerMove={e=>{if(drag.current!==null){group.current.rotation.y+=(e.clientX-drag.current)/110;drag.current=e.clientX;invalidate();}}}>
   <mesh><sphereGeometry args={[1,256,160]}/><meshStandardMaterial map={map} map-colorSpace={SRGBColorSpace} displacementMap={map} displacementScale={.028} roughness={1}/></mesh>
   {curves.map((curve,i)=><mesh key={i}><tubeGeometry args={[curve,64,active===i?.011:.006,8,false]}/><meshBasicMaterial color={routeColors[i]}/></mesh>)}
   {paths.flat().map((p,i)=><mesh key={i} position={point(p).multiplyScalar(1.03)}><sphereGeometry args={[.017,12,12]}/><meshBasicMaterial color="#fff"/></mesh>)}
 </group>;
}
export default function LandingGlobe({active}){
 return <Canvas frameloop="demand" dpr={[1,1.5]} camera={{position:[0,0,3.2],fov:41}}>
 <ambientLight intensity={1.25}/><directionalLight position={[-3,4,4]} intensity={2.4}/><World active={active}/>
 </Canvas>
}
