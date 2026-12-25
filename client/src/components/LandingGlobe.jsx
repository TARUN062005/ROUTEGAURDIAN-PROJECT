import {Canvas,useLoader,useThree} from '@react-three/fiber';
import {useRef,useEffect} from 'react';
import {TextureLoader,Quaternion,Euler,Vector3,SRGBColorSpace} from 'three';

function World(){
 const group=useRef();
 const {gl,invalidate}=useThree();
 const rotation=useRef(null);
 useEffect(()=>{
   const start=performance.now();
   const from=group.current.quaternion.clone();
   const target=new Quaternion().setFromEuler(new Euler(.28,-Math.PI,0));
   const turn=now=>{
     const t=Math.min(1,Math.max(0,(now-start)/1250));
     group.current.quaternion.slerpQuaternions(from,target,1-(1-t)**3);
     invalidate();
     if(t<1) rotation.current=requestAnimationFrame(turn);
   };
   rotation.current=requestAnimationFrame(turn);
   return ()=>cancelAnimationFrame(rotation.current);
 },[invalidate]);

 useEffect(()=>{
   const canvas=gl.domElement;
   const axis=new Vector3(), step=new Quaternion();
   let drag=null;
   function start(event){
     if(drag || event.button!==0)return;
     cancelAnimationFrame(rotation.current);
     canvas.setPointerCapture(event.pointerId);
     drag={id:event.pointerId,x:event.clientX,y:event.clientY,scale:Math.PI*2/canvas.clientWidth};
   }
   function move(event){
     if(event.pointerId!==drag?.id)return;
     const dx=event.clientX-drag.x, dy=event.clientY-drag.y;
     drag.x=event.clientX;
     drag.y=event.clientY;
     if(!dx&&!dy)return;
     // Rotate about screen axes so dragging stays intuitive past either pole.
     axis.set(dy,dx,0).normalize();
     step.setFromAxisAngle(axis,Math.hypot(dx,dy)*drag.scale);
     group.current.quaternion.premultiply(step).normalize();
     invalidate();
   }
   function end(event){
     if(event.pointerId===drag?.id)drag=null;
   }
   const handlers={pointerdown:start,pointermove:move,pointercancel:end,pointerup:end,lostpointercapture:end};
   for(const [name,handler] of Object.entries(handlers))canvas.addEventListener(name,handler);
   return ()=>{
     for(const [name,handler] of Object.entries(handlers))canvas.removeEventListener(name,handler);
   };
 },[gl,invalidate]);
 useEffect(()=>{
   // Keep the poster until the first textured frame has reached the canvas.
   const canvas=gl.domElement;
   let frame=requestAnimationFrame(()=>{
     frame=requestAnimationFrame(()=>canvas.classList.add('painted'));
   });
   return ()=>{cancelAnimationFrame(frame);canvas.classList.remove('painted');};
 },[gl]);
 const map=useLoader(TextureLoader,'/land.svg');
 return <group ref={group} rotation={[.28,-2.77,0]}>
   <mesh><sphereGeometry args={[1,320,192]}/><meshStandardMaterial map={map} map-colorSpace={SRGBColorSpace} displacementMap={map} displacementScale={.028} roughness={1}/></mesh>
 </group>;
}
export default function LandingGlobe(){
 return <Canvas frameloop="demand" dpr={[1,1.5]} camera={{position:[0,0,3.2],fov:41}}>
 <ambientLight intensity={1.25}/><directionalLight position={[-3,4,4]} intensity={2.4}/><World/>
 </Canvas>
}
