import {Vector3, Curve, MathUtils} from 'three';

// Illustrative terminals only. These positions never enter routing or assessments.
export const hubs = {
  Mumbai:[72.88,18.95], Singapore:[103.82,1.26], Chennai:[80.3,13.1],
  Dubai:[55.05,25], Rotterdam:[4.1,51.95], Shanghai:[121.8,31.2],
  Durban:[31,-29.9], Busan:[129.05,35.1], Sydney:[151.2,-33.9],
  Santos:[-46.3,-23.96], Panama:[-79.56,8.95], Oakland:[-122.3,37.8],
  Tokyo:[139.8,35.5], Vancouver:[-123.1,49.3], Tangier:[-5.5,35.9],
  Newark:[-74.15,40.68], Houston:[-95.28,29.73], Callao:[-77.15,-12.05],
  Valparaiso:[-71.62,-33.04], BuenosAires:[-58.37,-34.58], Lagos:[3.37,6.44],
  Mombasa:[39.66,-4.06], CapeTown:[18.43,-33.91], Fremantle:[115.74,-32.05],
  Auckland:[174.77,-36.84], Honolulu:[-157.87,21.31], Hamburg:[9.93,53.53],
  Colombo:[79.85,6.94], Manila:[120.96,14.59], Montreal:[-73.54,45.55],
};
export const network = [
  ['Mumbai','Singapore'],['Chennai','Dubai'],['Rotterdam','Shanghai'],
  ['Tokyo','Vancouver'],['Santos','Lagos'],['Oakland','Panama'],
  ['Dubai','Mombasa'],['Busan','Sydney'],['Singapore','Shanghai'],
  ['Newark','Rotterdam'],['Houston','Newark'],['Panama','Callao'],
  ['Panama','Tangier'],['Oakland','Newark'],['Houston','Santos'],
  ['Valparaiso','BuenosAires'],['Tangier','Lagos'],['Durban','Fremantle'],
  ['Sydney','Auckland'],['Honolulu','Oakland'],['Tokyo','Honolulu'],
  ['Honolulu','Auckland'],['Sydney','Valparaiso'],['Hamburg','Dubai'],
  ['Colombo','Fremantle'],['CapeTown','Santos'],['Callao','Valparaiso'],
];
export const rotatingLinks = [
  ['Hamburg','Montreal'],['Oakland','Tokyo'],['CapeTown','Mombasa'],
  ['Manila','Auckland'],['Tangier','Santos'],['Shanghai','Vancouver'],
  ['Panama','Houston'],['Rotterdam','Singapore'],['BuenosAires','Santos'],
  ['Lagos','Durban'],['Singapore','Sydney'],['Newark','Panama'],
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

// Follow the great circle, even on long transpacific links. Only the altitude varies.
export class PassageCurve extends Curve {
  constructor([from,to]){
    super();
    this.start=point(hubs[from]);
    this.end=point(hubs[to]);
    this.angle=this.start.angleTo(this.end);
    this.axis=this.start.clone().cross(this.end).normalize();
  }
  getPoint(t,target=new Vector3()){
    const lift=Math.min(.105,this.angle*.085)*4*t*(1-t);
    return target.copy(this.start).applyAxisAngle(this.axis,this.angle*t).multiplyScalar(1.003+lift);
  }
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
  vec3 color=mix(vec3(.008,.022,.048),vec3(.032,.059,.097),terrain);
  color+=night*vec3(.28,.32,.38);
  color+=vec3(.07,.14,.19)*max(coast.r-.41,0.);
  // Extract the warm light emission from the night map, preserving dark terrain.
  vec3 broad=texture2D(lights,coord,2.2).rgb;
  float glow=max(0.,broad.r-.64*broad.b-.025);
  float city=max(0.,night.r-.58*night.b-.022);
  color+=vec3(1.,.53,.19)*glow*.95;
  color+=vec3(1.,.74,.39)*pow(city,.72)*1.85;
  color+=smoothstep(.46,.94,night.r)*vec3(.26,.25,.36);
  vec2 g=coord*vec2(24.,12.);
  vec2 line=abs(fract(g-.5)-.5)/max(fwidth(g),vec2(.0001));
  color+=vec3(.028,.048,.068)*(1.-smoothstep(.0,.85,min(line.x,line.y)))*facing;
  color+=vec3(.09,.44,.74)*pow(1.-max(facing,0.),5.);
  gl_FragColor=vec4(color,1.);
}`;
export const haloShader=`
varying float facing;
void main(){
  float glow=pow(clamp(abs(facing)/.36,0.,1.),8.);
  gl_FragColor=vec4(0.,.761,1.,glow*.64);
}`;
