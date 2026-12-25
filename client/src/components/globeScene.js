import {Vector3, CubicBezierCurve3, MathUtils} from 'three';

// Illustrative terminals only. These positions never enter routing or assessments.
export const hubs = {
  Mumbai:[72.88,18.95], Singapore:[103.82,1.26], Chennai:[80.3,13.1],
  Dubai:[55.05,25], Rotterdam:[4.1,51.95], Shanghai:[121.8,31.2],
  Durban:[31,-29.9], Busan:[129.05,35.1], Sydney:[151.2,-33.9],
  Santos:[-46.3,-23.96], Panama:[-79.56,8.95], Oakland:[-122.3,37.8],
  Tokyo:[139.8,35.5], Vancouver:[-123.1,49.3], Tangier:[-5.5,35.9],
};
export const passages = [
  ['Mumbai','Singapore'],['Chennai','Dubai'],['Rotterdam','Singapore'],
  ['Shanghai','Rotterdam'],['Tokyo','Vancouver'],['Santos','Panama'],
  ['Oakland','Panama'],['Dubai','Durban'],['Busan','Sydney'],
  ['Singapore','Shanghai'],['Tangier','Santos'],['Oakland','Tokyo'],
];
export const risks = [
  ['Strait of Malacca',[101,2.8],'#ffb341'],
  ['Bab-el-Mandeb',[43.32,12.58],'#ff563d'],
  ['Suez',[32.55,30],'#ffad35'],
];
export function point([lon,lat]){
  const x=MathUtils.degToRad(lon), y=MathUtils.degToRad(lat);
  return new Vector3(Math.cos(x)*Math.cos(y),Math.sin(y),-Math.sin(x)*Math.cos(y));
}

export function passageCurve([from,to]){
  const a=point(hubs[from]), b=point(hubs[to]);
  const angle=a.angleTo(b);
  const height=1+angle*.15+angle*angle*.13;
  const control=t=>a.clone().lerp(b,t).normalize().multiplyScalar(height);
  return new CubicBezierCurve3(a.clone().multiplyScalar(1.003),control(.32),control(.68),b.clone().multiplyScalar(1.003));
}

export const vertexShader=`
varying vec2 coord;
varying float facing;
void main(){
  vec4 p=modelViewMatrix*vec4(position,1.);
  facing=dot(normalize(normalMatrix*normal),normalize(-p.xyz));
  coord=uv;
  gl_Position=projectionMatrix*p;
}`;
export const fragmentShader=`
uniform sampler2D lights, land;
varying vec2 coord;
varying float facing;
void main(){
  vec3 night=texture2D(lights,coord).rgb;
  vec3 coast=texture2D(land,coord).rgb;
  float terrain=smoothstep(.09,.42,coast.r);
  vec3 color=mix(vec3(.024,.075,.14),vec3(.12,.205,.285),terrain);
  color+=vec3(.15,.27,.37)*max(coast.r-.41,0.);
  color+=night*vec3(.48,.61,.74);
  float power=smoothstep(.19,.83,night.r);
  color+=power*vec3(.92,.56,.18);
  vec2 g=coord*vec2(24.,12.);
  vec2 line=abs(fract(g-.5)-.5)/max(fwidth(g),vec2(.0001));
  color+=vec3(.09,.15,.19)*(1.-smoothstep(.0,.85,min(line.x,line.y)))*facing;
  color+=vec3(.05,.46,.68)*pow(1.-max(facing,0.),3.);
  gl_FragColor=vec4(color,1.);
}`;
export const haloShader=`
varying float facing;
void main(){
  float glow=pow(clamp(abs(facing)/.36,0.,1.),8.);
  gl_FragColor=vec4(0.,.761,1.,glow*.64);
}`;
