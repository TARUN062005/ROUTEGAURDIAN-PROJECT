import {Canvas,useLoader,useFrame,useThree} from '@react-three/fiber';
import {useRef,useMemo,useEffect,useState} from 'react';
import {TubeGeometry,TextureLoader,BackSide,MathUtils,Vector3,Quaternion,AdditiveBlending} from 'three';
import {Move,Pause,Play} from 'lucide-react';
import {useReducedMotion} from 'framer-motion';
import {mergeGeometries} from "three/addons/utils/BufferGeometryUtils.js";
import {network,rotatingLinks,risks,point,PassageCurve,vertexShader,fragmentShader,haloShader} from './globeScene';

const limit=MathUtils.degToRad(80);
const clamp=x=>MathUtils.clamp(x,-limit,limit);
const up=new Vector3(0,0,1);
const pins=risks.map(([,coords])=>point(coords).multiplyScalar(1.013));
const routes=rotatingLinks.map(pair=>new PassageCurve(pair));
const lanes=network.map(pair=>new PassageCurve(pair));
const positions=Float32Array.from(lanes.flatMap(route=>[...route.start.toArray(),...route.end.toArray()]),v=>v*1.003);

function Beacon({moving=false}){
  return <shaderMaterial transparent depthWrite={false}
    vertexShader={`
      void main(){
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=${moving?'14.':'18.'};
      }
    `}
    fragmentShader={`
      void main(){
        float r=length(gl_PointCoord-.5)*2.;
        float core=1.-smoothstep(.12,.27,r);
        float glow=pow(max(0.,1.-r),3.);
        gl_FragColor=vec4(mix(vec3(.08,.63,1.),vec3(1.),core),min(1.,core+glow));
      }
    `}/>;
}

function FreightNetwork(){
  const particles=useRef();
  const geometry=useMemo(()=>mergeGeometries(lanes.map(curve=>new TubeGeometry(curve,56,.00165,4,false))),[]);
  const phase=useRef(0);
  const track=useMemo(()=>new Float32Array(lanes.length*3),[]);
  const sample=useMemo(()=>new Vector3(),[]);
  useFrame((_,dt)=>{
    phase.current+=Math.min(dt,.05);
    lanes.forEach((curve,i)=>{
      const t=(phase.current/(2+curve.angle*2)+i*.618)%1;
      curve.getPoint(t,sample).toArray(track,3*i);
    });
    particles.current.needsUpdate=true;
  });
  return <>
    <mesh geometry={geometry}><meshBasicMaterial color="#62cfff" transparent opacity={.68} depthWrite={false} side={BackSide}/></mesh>
    <points>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[positions,3]}/></bufferGeometry>
      <Beacon/>
    </points>
    <points frustumCulled={false}>
      <bufferGeometry><bufferAttribute ref={particles} attach="attributes-position" args={[track,3]}/></bufferGeometry>
      <Beacon moving/>
    </points>
  </>;
}

function Signal({curve}){
  const pulse=useRef(),wave=useRef(),delay=useRef(null);
  const start=curve.start,end=curve.end;
  const direction=useMemo(()=>new Quaternion().setFromUnitVectors(up,end.clone().normalize()),[end]);
  useFrame(({clock})=>{
    const time=clock.elapsedTime;
    if(delay.current===null)delay.current=time-Math.random()*2;
    const t=(time-delay.current)/2.4;
    pulse.current.visible=t>=0 && t<1;
    if(pulse.current.visible)curve.getPointAt(t,pulse.current.position);
    if(t>=1.35)delay.current=time+Math.random()*1.4;
    const phase=((time-delay.current+4.8)%2.4)/2.4;
    wave.current.scale.setScalar(.2+phase);
    wave.current.material.opacity=(1-phase)*.9;
  });
  return <>
    <mesh><tubeGeometry args={[curve,64,.0025,5,false]}/><meshBasicMaterial color="#80dfff" toneMapped={false}/></mesh>
    <mesh><tubeGeometry args={[curve,64,.008,5,false]}/><meshBasicMaterial transparent opacity={.12} depthWrite={false} color="#00c2ff" blending={AdditiveBlending}/></mesh>
    {[start,end].map((pos,i)=><mesh key={i} position={pos}><sphereGeometry args={[.011,10,8]}/><meshBasicMaterial color="#fffbe5" toneMapped={false}/></mesh>)}
    <mesh ref={wave} position={end} quaternion={direction}><ringGeometry args={[.045,.049,32]}/><meshBasicMaterial color="#66deff" transparent depthWrite={false}/></mesh>
    <group ref={pulse}>
      <mesh><sphereGeometry args={[.009,10,8]}/><meshBasicMaterial color="white" toneMapped={false}/></mesh>
      <mesh><sphereGeometry args={[.023,10,8]}/><meshBasicMaterial transparent opacity={.23} depthWrite={false} color="#00c2ff" blending={AdditiveBlending}/></mesh>
    </group>
  </>;
}

function advance(m,dt) {
  if(m.drag || m.hover)return;
  const frames=Math.min(dt*60,3);
  const damping=.95**frames;
  m.yaw+=(.002+m.vx)*frames;
  m.pitch=clamp(m.pitch+m.vy*frames);
  m.vx*=damping;m.vy*=damping;
}

function World({motion,markers,running,register}){
  const earth=useRef();
  const [night,land]=useLoader(TextureLoader,['/earth-night.jpg','/land.svg']);
  const uniforms=useMemo(()=>({lights:{value:night},land:{value:land}}),[night,land]);
  const [extra,setExtra]=useState(3);
  const {gl,invalidate}=useThree();
  useEffect(()=>{
    const canvas=gl.domElement;
    register(invalidate);
    const frame=requestAnimationFrame(()=>{canvas.classList.add('painted');invalidate()});
    return ()=>{cancelAnimationFrame(frame);canvas.classList.remove('painted');register(null)};
  },[gl,invalidate,register]);
  useEffect(()=>{
    if(!running)return;
    let id;
    function schedule(){
      id=setTimeout(()=>{
        setExtra(last=>(last+1+Math.floor(Math.random()*(routes.length-1)))%routes.length);
        schedule();
      },3000+Math.random()*2000);
    }
    schedule();
    return ()=>clearTimeout(id);
  },[running]);

  useFrame(({camera,size},dt)=>{
    const m=motion.current;
    if(running)advance(m,dt);
    earth.current.rotation.set(m.pitch,m.yaw,0,'XYZ');
    pins.forEach((pos,i)=>{
      const tag=markers.current[i];
      if(!tag)return;
      const screen=pos.clone().applyQuaternion(earth.current.quaternion);
      tag.hidden=screen.z<1/camera.position.z;
      if(tag.hidden)return;
      screen.project(camera);
      tag.style.transform='translate3d('+((1+screen.x)*size.width/2)+'px,'+((1-screen.y)*size.height/2)+'px,0) translate(-50%,-50%)';
    });
  });
  return <group ref={earth}>
    <mesh><sphereGeometry args={[1,160,96]}/><shaderMaterial uniforms={uniforms} vertexShader={vertexShader} fragmentShader={fragmentShader}/></mesh>
    <mesh><sphereGeometry args={[1.065,128,80]}/><shaderMaterial transparent depthWrite={false} side={BackSide} vertexShader={vertexShader} fragmentShader={haloShader}/></mesh>
    <FreightNetwork/>
    <Signal key={extra} curve={routes[extra]}/>
  </group>;
}

const format=(value,pos,neg)=>Math.abs(value).toFixed(2)+'° '+(value>=0?pos:neg);
export default function LandingGlobe(){
  const reduced=useReducedMotion();
  const [paused,pause]=useState(null);
  const [visible,show]=useState(true);
  const surface=useRef(),markers=useRef([]),readout=useRef();
  const motion=useRef({pitch:.41,yaw:-2.75,vx:0,vy:0});
  const register=useMemo(()=>draw=>{motion.current.draw=draw},[]);
  const running=visible && !(paused??reduced);
  useEffect(()=>{
    const node=surface.current;
    let inView=true;
    const sync=()=>show(inView&&!document.hidden);
    const observer=new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;sync()});
    observer.observe(node);
    document.addEventListener('visibilitychange',sync);
    return ()=>{observer.disconnect();document.removeEventListener('visibilitychange',sync)};
  },[]);
  function begin(e){
    if(!e.isPrimary||e.button!==0)return;
    const m=motion.current;
    e.currentTarget.setPointerCapture(e.pointerId);
    m.vx=m.vy=0;
    m.drag={x:e.clientX,y:e.clientY,id:e.pointerId,time:e.timeStamp,scale:(e.pointerType==='touch'?3.4:4.4)/e.currentTarget.clientWidth};
    move(e);
  }
  function move(e){
    const m=motion.current,d=m.drag;
    if(!d||d.id!==e.pointerId)return;
    const dx=(e.clientX-d.x)*d.scale, dy=(e.clientY-d.y)*d.scale;
    const dt=Math.max(e.timeStamp-d.time,8);
    m.yaw+=dx;m.pitch=clamp(m.pitch+dy);
    m.vx=MathUtils.clamp(dx*16.67/dt,-.1,.1);m.vy=MathUtils.clamp(dy*16.67/dt,-.1,.1);
    Object.assign(d,{x:e.clientX,y:e.clientY,time:e.timeStamp});
    const lon=MathUtils.euclideanModulo(90-MathUtils.radToDeg(m.yaw),360)-180;
    // Demo clock: a second of dragging represents a day at sea.
    const speed=Math.hypot(dx*Math.cos(m.pitch),dy)*3440.07*1000/(dt*24);
    readout.current.textContent='Lat: '+format(MathUtils.radToDeg(m.pitch),'N','S')+', Lon: '+format(lon,'E','W')+' · Speed: '+Math.round(speed).toLocaleString()+' knots (sim)';
    m.draw?.();
  }
  function release(e){
    const m=motion.current;
    if(e.pointerId!==m.drag?.id)return;
    if(e.timeStamp-m.drag.time>90||!running)m.vx=m.vy=0;
    m.drag=null;readout.current.textContent='';
  }
  return <div className="earth-view" ref={surface}>
    <div className="earth-control" role="group" tabIndex={0} aria-label="Rotate sample globe with arrow keys or drag"
      onPointerDown={begin} onPointerMove={move} onPointerUp={release} onLostPointerCapture={release} onPointerCancel={release}
      onKeyDown={e=>{
        if(!e.key.startsWith('Arrow'))return;
        e.preventDefault();const m=motion.current;
        m.yaw+=({ArrowRight:.15,ArrowLeft:-.15}[e.key]||0);
        m.pitch=clamp(m.pitch+({ArrowUp:-.15,ArrowDown:.15}[e.key]||0));m.draw?.();
      }}>
      <Canvas frameloop={running?'always':'demand'} dpr={[1,1.5]} camera={{position:[0,0,3.2],fov:41}}>
        <World register={register} motion={motion} markers={markers} running={running}/>
      </Canvas>
      <span className="drag-cue"><Move size={15}/>Drag to rotate (360°)</span>
      <output ref={readout}/>
    </div>
    {risks.map(([name,,color],i)=><button key={name} ref={node=>{markers.current[i]=node}} className="risk-pin" style={{'--pin':color}}
      onPointerEnter={()=>{motion.current.hover=true}} onPointerLeave={()=>{motion.current.hover=false}}
      aria-label={name+' · Sample risk'}><span>{name} · Sample risk</span></button>)}
    <button className="earth-pause" aria-label={running?'Pause globe':'Play globe'} onClick={()=>pause(running)}>
      {running?<Pause size={16}/>:<Play size={16}/>}
    </button>
  </div>
}
