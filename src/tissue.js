import { motionVertex, motionFragment } from './organ-motion'
import { meshBytes } from './asset'
import { supplyVertex, supplyFragment, supplyUniforms } from './supply-surface'
import * as T from 'three'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

// Keep the isolated dissection and the assembled view in the same skull frame.
export const tonguePose = [[0, 1524, 34], [0.4, 0.4, 0.4]]

// The compact files store positions in a 200-unit cube, normals, contact
// shadowing, material slots and local features. Restore true units at display.
const palette = [
  'be3427',
  '3d6eaa',
  'eab478',
  'f5b447',
  'dbb59b',
  'efdebe',
  'dc8564',
  'b5443b',
  'e4ceb0',
  'ffd792',
  'e48d87',
  'c56154',
  'a93d32',
  '863045',
  '8c9d45',
  'e4ba96',
  'd35a62',
  'b97c6b',
  'ecd8ae',
  'dd8873',
  'f2af8a',
  'a44838',
  'd68340',
  'bcae9b',
  '682933',
  'a53c48',
  'ffe5bf',
  'f6b697',
  '7a505c',
  '647773',
].map((c) => new T.Color('#' + c).convertLinearToSRGB())
const vertexShader = `
${motionVertex}
${supplyVertex}
attribute float ambient,kind,relief;
varying vec3 p,view,normalV,tint;
varying float ao,detail,slot;
uniform vec3 palette[30];
void main(){
 p=position;
 bed=terminalField(position);
 vec4 mv=modelViewMatrix*vec4(animateOrgan(p),1.);
 view=mv.xyz;normalV=normalMatrix*normal;
 tint=palette[int(kind+.5)];slot=kind;
 ao=ambient;detail=relief;
 gl_Position=projectionMatrix*mv;
}`
const fragmentShader = `
${motionFragment}
${supplyFragment}
varying vec3 p,view,normalV,tint;
varying float ao,detail,slot;
uniform float tissue,alpha,glow;
float hash(vec3 p){
 p=fract(p*.1031);p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);
}
float noise(vec3 p){
 vec3 i=floor(p),u=fract(p);u=u*u*(3.-2.*u);
 vec2 k=vec2(0,1);
 return mix(mix(mix(hash(i),hash(i+k.yxx),u.x),mix(hash(i+k.xyx),hash(i+k.yyx),u.x),u.y),
 mix(mix(hash(i+k.xxy),hash(i+k.yxy),u.x),mix(hash(i+k.xyy),hash(i+k.yyy),u.x),u.y),u.z);
}
float tissueGrain(vec3 x){
 return (noise(x)-.5)+.54*(noise(x*2.21)-.5)+.24*(noise(x*4.56)-.5);
}
void main(){
 vec3 n=motionNormal(normalize(normalV),view)*(gl_FrontFacing?1.:-1.);
 vec3 base=tint;
 float h=tissueGrain(p*.097);
 float medium=tissueGrain(.54*p+2.*h);
 float fine=noise(3.8*p+medium)-.5;
 float dots=noise(9.4*p+3.*medium)-.5;
 float bump=.089*medium+.022*fine+.006*dots;
 float shine=.24;
 float shadow=detail;
 float vessels=0.;
 if(slot>2.5&&slot<4.5||abs(slot-11.)<.4||abs(slot-17.)<.4){
    float cells=smoothstep(.19,.6,abs(noise(p*.37+h)-.5)*1.25);
    base*=1.03-.19*cells;
    bump+=.11*cells;
    shine=.154;
 }
 if(abs(slot-7.)<.4||abs(slot-19.)<.4||abs(slot-8.)<.4||abs(slot-18.)<.4){
   float theta=p.x*1.48+p.z*.73+2.9*h+p.y*.39;
   if(tissue==2.)theta=atan(p.y-30.,p.x)*138.+p.z*.4+4.*h;
   float stripe=sin(theta)+.44*sin(theta*2.41+1.37);
   base+=.024*stripe;
   bump+=.015*stripe;
   if(tissue==2.){base=mix(base,vec3(.95,.75,.58),smoothstep(.65,1.,detail));shadow=0.;}
 }
 if(tissue==3. && abs(slot-19.)<.4){
    base=mix(base,vec3(.96,.72,.57),detail*.71);
    bump+=detail*.1;
    shadow=0.;
 }
 if(slot>5.5&&slot<20.5&&abs(slot-9.)>1.1&&abs(slot-16.)>.4){
    float field=noise(.087*p+vec3(.22*medium,0.,.026*fine))+.084*medium;
    float trace=1.-smoothstep(.0,.011,abs(field-.49));
    vessels=trace*smoothstep(.42,.76,noise(p*.138+.3*h))*.36;
    base=mix(base,base*vec3(.78,.28,.37),vessels);
    bump+=vessels*.064;
 }
 if(abs(slot-6.)<.4 ||abs(slot-14.)<.4||abs(slot-12.)<.4)shine=.36;
 if(tissue==4. && (abs(slot-7.)<.4 || abs(slot-19.)<.4 || abs(slot-8.)<.4)){
    // Fascicle direction and pale tendon ends are baked in atlas space.
    float tendon=smoothstep(.43,.86,detail);
    vec3 muscle=abs(slot-8.)<.4 ? vec3(.73,.32,.235) : tint;
    base=mix(muscle,vec3(.96,.79,.68),tendon*.84);
    base+=.21*(min(detail,.42)-.21);
    bump=.05*medium+.085*detail;
    shadow=0.;
    shine=.16;
 }
 if(slot<2.5){bump*=.38;shine=.3;}
 base*=1.+.15*h+.105*medium+.049*fine+.022*dots;
 base.g+=.036*medium;
 if(tissue==4. && (abs(slot-5.)<.4 || abs(slot-26.)<.4)){
    bool enamel=slot>25.;
    base=(enamel?vec3(.92,.91,.84):vec3(.815,.711,.57))+.036*h+.018*medium;
    bump=enamel?.004*fine:.025*medium+.009*fine;
    shine=enamel?.2:.072;
 }
 if(abs(slot-16.)<.4){
    // The same baked field follows the mucosa through every rotation.
    // Thin ventral tissue reveals veins, while filiform papillae scatter
    // the highlights over the centre of the dorsum.
    float coat=smoothstep(.52,1.,detail+.12*h+.05*medium);
    float vein=1.-smoothstep(.06,.34,detail);
    float grain=noise(p*1.45+.27*medium)-.5;
    float velvet=.24+.76*coat;
    base=mix(vec3(.734,.30,.33),vec3(.838,.525,.50),coat);
    base=mix(base,vec3(.365,.26,.39),.84*vein);
    base+=vec3(.012,.092,.089)*smoothstep(.36,.55,detail);
    base+=.064*h+.028*medium+velvet*(.125*grain+.058*fine);
    bump=.033*medium+velvet*(.067*grain+.028*fine+.006*dots);
    shine=.185-.092*coat;
    shadow=0.;
 }
 #ifdef BUMP_SCALE
 bump*=BUMP_SCALE;
 #endif
 vec3 dx=dFdx(view),dy=dFdy(view);
 vec3 u=cross(dy,n),v=cross(n,dx);
 float det=dot(dx,u);
 vec3 slope=dFdx(bump)*u+dFdy(bump)*v;
 n=normalize(n-clamp(slope*sign(det)/max(1.e-9,abs(det)),vec3(-.46),vec3(.46)));
 vec3 key=normalize(vec3(-.53,.74,.78)),fill=normalize(vec3(.95,.17,.5));
 float front=max(0.,(dot(key,n)+.31)/1.31);
 float bounce=max(0.,dot(fill,n));
 float rim=pow(max(0.,1.-abs(n.z)),2.45);
 float spec=pow(max(dot(n,normalize(key+vec3(0.,0.,1.))),0.),49.);
 float wide=pow(max(dot(n,normalize(fill+vec3(0.,0.,1.))),0.),21.);
 vec3 col=base*(vec3(.53,.39,.39)+vec3(.69,.77,.75)*front+vec3(.17,.25,.31)*bounce);
 col+=(spec+wide*.38)*shine*vec3(1.,.91,.81)+rim*vec3(.23,.3,.4);
 col*=mix(vec3(.34,.20,.22),vec3(1.02),pow(max(ao,0.),.72));
 col*=1.-shadow*(slot<2.5?.89:.47);
 gl_FragColor=exchangeGlow(vec4(col+base*glow*.4,alpha));
}`
export async function loadTissue(key, overview) {
  const [b] = await Promise.all([overview || meshBytes(key), MeshoptDecoder.ready])
  const [n, k, v, f] = new Uint32Array(b, 0, 4),
    raw = new Uint8Array(n * 12),
    idx = new Uint32Array(k)
  MeshoptDecoder.decodeVertexBuffer(raw, n, 12, new Uint8Array(b, 16, v))
  MeshoptDecoder.decodeIndexBuffer(new Uint8Array(idx.buffer), k, 4, new Uint8Array(b, 16 + v, f))
  const s = new Int16Array(raw.buffer),
    sn = new Int8Array(raw.buffer)
  const pos = new Float32Array(n * 3),
    normal = new Int8Array(n * 3),
    ambient = new Uint8Array(n),
    kind = new Uint8Array(n),
    relief = new Uint8Array(n)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < 3; i++) {
      pos[3 * j + i] = s[6 * j + i] / 256
      normal[3 * j + i] = sn[12 * j + 6 + i]
    }
    ambient[j] = raw[j * 12 + 9]
    kind[j] = raw[j * 12 + 10]
    relief[j] = raw[j * 12 + 11]
  }
  const g = new T.BufferGeometry()
  g.setIndex(new T.BufferAttribute(idx, 1))
  for (const [name, arr, count, norm] of [
    ['position', pos, 3, false],
    ['normal', normal, 3, true],
    ['ambient', ambient, 1, true],
    ['kind', kind, 1, false],
    ['relief', relief, 1, true],
  ])
    g.setAttribute(name, new T.BufferAttribute(arr, count, norm))
  g.computeBoundingBox()
  const m = new T.ShaderMaterial({
    uniforms: {
      ...supplyUniforms(),
      alpha: { value: 1 },
      glow: { value: 0 },
      palette: { value: palette },
      tissue: { value: key === 'diaphragm' ? 2 : key === 'colon' ? 3 : key === 'tongueMuscles' ? 4 : 0 },
    },
    vertexShader,
    fragmentShader,
    side: T.DoubleSide,
  })
  return new T.Mesh(g, m)
}
