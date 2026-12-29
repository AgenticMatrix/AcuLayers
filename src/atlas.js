import { chestVertex } from './organ-motion.js'
import { meshBytes } from './asset.js'
import * as T from 'three'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export async function loadGeometry(source = meshBytes('atlas')) {
  const [data] = await Promise.all([source, MeshoptDecoder.ready])
  const size = new DataView(data).getUint32(0, true)
  const index = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size)))
  const out = {}
  let off = 4 + size
  for (const [key, [n, k, v, f]] of Object.entries(index)) {
    // The textured study replaces the old atlas muscle groups.
    if (key === 'muscle') {
      off += v + f
      continue
    }
    const pts = new Uint8Array(n * 12),
      tri = new Uint32Array(k)
    MeshoptDecoder.decodeVertexBuffer(pts, n, 12, new Uint8Array(data, off, v))
    MeshoptDecoder.decodeIndexBuffer(new Uint8Array(tri.buffer), k, 4, new Uint8Array(data, off + v, f))
    off += v + f
    const xyz = new Int16Array(pts.buffer),
      ns = new Int8Array(pts.buffer)
    // Facial tone, cranial sutures and costal cartilage use the spare
    // distance channel as a normalized material mask.
    const surfaceScale = ['skin', 'skull', 'skeleton'].includes(key) ? 65535 : 32
    const pos = new Float32Array(n * 3),
      normal = new Float32Array(n * 3),
      extra = new Float32Array(n * 2)
    for (let j = 0; j < n; j++) {
      for (let a = 0; a < 3; a++) {
        pos[j * 3 + a] = xyz[j * 6 + a] / 16
        normal[j * 3 + a] = ns[j * 12 + a + 6] / 127
      }
      extra[j * 2] = pts[j * 12 + 9] / 255
      extra[j * 2 + 1] = (xyz[j * 6 + 5] & 65535) / surfaceScale
    }
    if (key === 'skin') {
      const s = T.MathUtils.smoothstep
      for (let i = 0; i < pos.length; i += 3) {
        const x = Math.abs(pos[i]),
          y = pos[i + 1]
        if (y > 1370 && y < 1470) {
          const w =
            s(y, 1370, 1404) *
            (1 - s(y, 1438, 1470)) *
            s(x, 30, 54) *
            (1 - s(x, 124, 153)) *
            s(pos[i + 2], -56, -24)
          pos[i + 1] += 5.5 * w
          pos[i + 2] += 2 * w * s(pos[i + 2], -8, 23)
        }
        if (y < 760 || y > 825 || x < 225 || x > 304) continue
        const gap = x - 259.8 + 0.15 * (y - 773)
        const w = 13 * (1 - s(Math.abs(gap), 1.6, 6.4)) * s(y, 762, 787) * (1 - s(y, 789, 820))
        const u =
          9 * (1 - s(Math.abs(x - 237 - 0.09 * (y - 790)), 1.8, 6)) * s(y, 781, 794) * (1 - s(y, 796, 814))
        pos[i] += Math.sign(pos[i]) * (0.13 * w - 0.09 * u)
        pos[i + 1] -= w + u
        pos[i + 2] += 0.59 * w + 0.67 * u
      }
    }
    if (key === 'skeleton') {
      // Leave space under the fitted pectoral surface. The lower sternum
      // originally extended a fraction of a millimetre beyond the skin.
      const smooth = T.MathUtils.smoothstep
      for (let i = 0; i < pos.length; i += 3) {
        const midline = 1 - smooth(Math.abs(pos[i]), 12, 40)
        const chest = 1 - smooth(Math.abs(pos[i + 1] - 1264), 12, 64)
        pos[i + 2] -= 3.25 * midline * chest * smooth(pos[i + 2], 85, 102)

        // Give the subclavian vessels room above the first rib. Follow the
        // slope of the clavicle shaft, leaving both joint surfaces fixed.
        const side = Math.abs(pos[i]),
          y = pos[i + 1],
          z = pos[i + 2]
        if (side < 46 || side > 115 || y < 1380 || y > 1445) continue
        const plane = y + z * 0.68 + (side - 76) * 0.62
        const shaft = smooth(side, 46, 69) * (1 - smooth(side, 88, 115))
        const lift =
          shaft *
          smooth(plane, 1406, 1416) *
          (1 - smooth(plane, 1425, 1441)) *
          smooth(y, 1380, 1400) *
          (1 - smooth(y, 1434, 1445))
        pos[i + 1] += 4 * lift
        pos[i + 2] += 5 * lift
      }
    }
    const g = new T.BufferGeometry()
    g.setIndex(new T.BufferAttribute(tri, 1))
    g.setAttribute('position', new T.BufferAttribute(pos, 3))
    g.setAttribute('normal', new T.BufferAttribute(normal, 3))
    g.setAttribute('surface', new T.BufferAttribute(extra, 2))
    out[key] = g
  }
  out.lungL = lung(1)
  out.lungR = lung(-1)
  const lobes = [-1, 1].map((s) =>
    new T.SphereGeometry(1, 28, 24)
      .scale(9, 24, 12)
      .rotateZ(-s * 0.15)
      .translate(s * 15, 1457, 8),
  )
  out.thyroid = mergeGeometries([
    ...lobes,
    new T.SphereGeometry(1, 28, 24).scale(14, 6, 4).translate(0, 1451, 14),
  ])
  out.spinal = new T.TubeGeometry(
    new T.CatmullRomCurve3(
      [
        [0, 1552, -42],
        [0, 1480, -40],
        [0, 1390, -61],
        [0, 1250, -86],
        [0, 1150, -65],
        [0, 1094, -48],
      ].map((v) => new T.Vector3(...v)),
    ),
    54,
    5,
    16,
  )
  for (const g of Object.values(out)) {
    if (!g.attributes.surface)
      g.setAttribute(
        'surface',
        new T.BufferAttribute(new Float32Array(g.attributes.position.count * 2).fill(1), 2),
      )
    g.computeBoundingBox()
  }
  return out
}

// The skull asset also holds the free hyoid. Give it its own depth pass
// in the tongue view so the translucent jaw doesn't erase it. Both models
// share topology, so classify faces in the original atlas coordinates.
export function oralBones(skull, reference) {
  const p = reference.attributes.position
  const src = skull.index.array
  const body = [],
    rest = new Uint32Array(src.length)
  let count = 0
  for (let i = 0; i < src.length; i += 3) {
    const a = src[i]
    if (Math.abs(p.getX(a)) < 20 && p.getY(a) < 1520 && p.getZ(a) < 29) body.push(a, src[i + 1], src[i + 2])
    else {
      rest[count++] = a
      rest[count++] = src[i + 1]
      rest[count++] = src[i + 2]
    }
  }
  function subset(indices) {
    const g = new T.BufferGeometry()
    for (const [k, attr] of Object.entries(skull.attributes)) g.setAttribute(k, attr)
    return g.setIndex(new T.BufferAttribute(indices, 1))
  }
  return { hyoid: subset(new Uint32Array(body)), skull: subset(rest.subarray(0, count)) }
}

// Cross-sections of the teaching envelope around the bronchial trees.
function lung(s) {
  const rows = [
    [1180, 95, 0, -45, 0],
    [1188, 90, 19, -43, 24],
    [1209, 84, 36, -25, 60],
    [1235, 73, 51, -5, 80],
    [1280, 69, 56, -3, 83],
    [1340, 69, 49, -4, 72],
    [1394, 62, 38, -13, 56],
    [1424, 57, 26, -17, 35],
    [1436, 52, 11, -19, 18],
    [1438, 52, 0, -20, 0],
  ]
  const g = new T.SphereGeometry(1, 82, 88)
  const pos = g.attributes.position
  const interp = (i, t, k) => {
    const a = rows[Math.max(i - 1, 0)][k],
      b = rows[i][k],
      c = rows[i + 1][k],
      d = rows[Math.min(i + 2, rows.length - 1)][k]
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * b - 3 * c + d - a)))
  }
  for (let j = 0; j < pos.count; j++) {
    let h = g.attributes.uv.getY(j) * (rows.length - 1)
    let i = Math.min(rows.length - 2, Math.floor(h)),
      t = h - i
    let [y, x, rx, z, rz] = [0, 1, 2, 3, 4].map((k) => interp(i, t, k))
    const theta = g.attributes.uv.getX(j) * Math.PI * 2
    const sinu = Math.sin(theta),
      cos = -Math.cos(theta)
    x += rx * cos
    z += rz * sinu
    const crop = Math.exp(-(((y - 1291) / 63) ** 2)) * Math.min(1, Math.max(0, (z + 43) / 73))
    if (s > 0) x += crop * Math.max(0, 100 - x) * 0.73
    else x += crop * Math.max(0, 65 - x) * 0.32
    y += Math.exp(-(((y - 1220) / 49) ** 2)) * Math.max(0, z + 31) * 0.25
    const fissure =
      1.9 * Math.exp(-(((y - 1292 + 0.66 * z) / 3.4) ** 2)) +
      (s < 0 ? 1.4 * Math.exp(-(((y - 1315 - 0.12 * z) / 3) ** 2)) * Math.max(0, sinu) : 0)
    pos.setXYZ(j, s * x - fissure * cos, y, z - fissure * sinu)
  }
  g.computeVertexNormals()
  return g
}

// Shared by the body, catalogue thumbnails and the local skin lens.
export const skinColor = '#edb99e'
const colors = {
  brain: '#ed9a90',
  hindbrain: '#db887d',
  heart: '#ec382c',
  topA: '#dc3e31',
  topV: '#386ad4',
  pBase: '#4478cc',
  liver: '#ae453e',
  lungL: '#e88083',
  lungR: '#e88083',
  kidney: '#c44c41',
  gall: '#a4b962',
  pancreas: '#f6ac57',
  stomach: '#f38170',
  bowel: '#e48867',
  colon: '#b95e55',
  spleen: '#ae526e',
  food: '#e18071',
  trachea: '#edbcad',
  bronchi: '#edbba5',
  diaphragm: '#d05751',
  thyroid: '#dc5b54',
  thymus: '#ed9a85',
  pituitary: '#ed6775',
  adrenal: '#ffbf66',
  bladder: '#e79a68',
  ureter: '#f0b779',
  spinal: '#ffe29d',
  muscle: '#cd5652',
  skeleton: '#e5dbbd',
  skull: '#e5dbbd',
  skin: skinColor,
  eyes: '#b2d7dc',
  tongue: '#e46971',
  uterus: '#f57579',
  ovary_l: '#fac594',
  ovary_r: '#fac594',
  artery: '#ff3437',
  arch: '#f94537',
  aorta: '#ff4134',
  crown: '#ff6f37',
  pulmV: '#ef4038',
  vein: '#296eff',
  trunk: '#368af5',
  pulmA: '#326bfb',
  cava: '#306dfb',
  cardiac: '#487ef0',
}
export const vessels = [
  'artery',
  'arch',
  'aorta',
  'crown',
  'pulmV',
  'vein',
  'trunk',
  'pulmA',
  'cava',
  'cardiac',
]
export const pulmonary = ['trunk', 'pulmA', 'pulmV']
const inward = ['vein', 'cava', 'cardiac', 'pulmV']
const vShader = `
#ifdef CHEST_WALL
${chestVertex}
#endif
attribute vec2 surface;
varying vec3 vN, vP;
#ifdef SHELL
varying vec3 vSkin;
#endif
varying vec2 vS;
uniform float expand, female;
void main(){
  #ifdef SHELL
  vSkin=position;
  #endif
  vP=position;
  vP.y+=female*(97.+(position.y-1623.)/9.);
  vS=surface;
  vN=normalMatrix*normal;
  vec3 p=position+normal*expand;
  #ifdef CHEST_WALL
  p=chestPosition(p);
  #endif
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`
const fShader = `
uniform vec3 base;
uniform bool bronze;
#ifdef SHELL
uniform vec4 demoSpot;
uniform bool surfaceCourse;
varying vec3 vSkin;
#endif
uniform float alpha,clock,glow,flow,signDir,context;
varying vec3 vN,vP;
varying vec2 vS;
float hash(vec3 p){
  p=fract(p*.1031); p+=dot(p,p.yzx+33.33); return fract((p.x+p.y)*p.z);
}
float noise(vec3 p){
  vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  vec2 k=vec2(0,1);
  return mix(mix(mix(hash(i),hash(i+k.yxx),f.x),mix(hash(i+k.xyx),hash(i+k.yyx),f.x),f.y),
             mix(mix(hash(i+k.xxy),hash(i+k.yxy),f.x),mix(hash(i+k.xyy),hash(i+k.yyy),f.x),f.y),f.z);
}
void main(){
  vec3 n=normalize(vN)*(gl_FrontFacing?1.:-1.);
  vec3 l=normalize(vec3(-.48,.78,.64));
  float light=dot(n,l)*.5+.5;
  float spec=max(0.,dot(n,normalize(vec3(-.42,.58,1.))));
  float rim=pow(1.-abs(n.z),2.);
  float ao=clamp(vS.x,0.,1.);
  float op=alpha;
  vec3 c;
  #ifdef SHELL
    float face=smoothstep(1474.,1510.,vP.y)*(1.-smoothstep(1616.,1658.,vP.y))*smoothstep(-18.,53.,vP.z);
    float ear=smoothstep(60.,78.,abs(vP.x))*(1.-smoothstep(14.,34.,abs(vP.z+21.)));
    face=max(face,ear*(1.-smoothstep(28.,43.,abs(vP.y-1569.))));
    float soft=pow(1.-abs(n.z),1.38);
    // Keep one warm matte finish across the opacity range. At low
    // opacity a brighter edge separates the surface from the anatomy.
    float solid=smoothstep(.60,1.,alpha);
    vec3 shade=mix(vec3(.50,.42,.44),vec3(1.025,1.045,1.07),light);
    vec3 skin=base*shade*(.46+.54*ao);
    skin+=vec3(.07,.074,.078)*pow(spec,18.)+vec3(.10,.095,.09)*rim;
    skin+=vec3(.16,.135,.12)*soft*(1.-solid)*(1.-.55*face*alpha);
    c=skin*(1.-vS.y);
    float contour=.09+1.13*soft+face*1.33+.15*pow(spec,14.);
    // Use the selected skin opacity across the whole palm and wrist
    // during surface tracing. The regular anatomical view fades the centre.
    if(!surfaceCourse) op*=mix(min(1.6,contour),1.,solid);
    if(bronze){
      // Metal reflects a broad overhead light and narrower studio strips.
      // Cast texture and patina are fixed to the surface while it turns.
      float grain=noise(vP*1.8)-.5;
      float castingGrain=noise(vP*.28+grain*.24)-.5;
      float aging=noise(vP*.039+castingGrain*.36);
      float patina=smoothstep(.75,.99,aging+castingGrain*.2+.38*(1.-ao))*(1.-.58*face);
      vec3 r=reflect(vec3(0.,0.,-1.),n);
      float sky=smoothstep(-.56,.79,r.y);
      float key=pow(max(0.,dot(r,normalize(vec3(-.62,.74,.40)))),8.);
      float band=pow(max(0.,dot(normalize(vec3(r.x,r.y*.35,r.z)),normalize(vec3(.94,.1,-.38)))),16.);
      float edge=pow(1.-abs(n.z),3.);
      vec3 alloy=mix(vec3(.235,.112,.042),vec3(.86,.54,.222),.62*light+.38*sky);
      alloy*=.82+.18*aging+.12*castingGrain+.055*grain;
      alloy=mix(alloy,vec3(.12,.305,.268)*(.42+.68*light),patina*.44);
      vec3 shine=vec3(1.,.85,.52)*(.42*key+.22*pow(spec,76.));
      shine+=vec3(.98,.68,.38)*.39*band;
      shine+=vec3(.27,.39,.39)*edge;
      c=(alloy+shine*(1.-.74*patina)*(.95+.13*grain))*(.24+.76*ao)*(1.-.67*vS.y);
      op=alpha;
    }
    // The animated cue follows the existing surface, including chest motion.
    if(demoSpot.w!=0.){
      float d=length(vSkin-demoSpot.xyz);
      bool warm=demoSpot.w>0.;
      float halo=1.-smoothstep(0.,warm?25.:10.,d);
      float ring=1.-smoothstep(.1,.55,abs(d-6.));
      float cue=abs(demoSpot.w)*(.78*halo+.46*ring);
      op=mix(op,alpha,halo);
      c=mix(c,warm?vec3(1.,.56,.18):vec3(.33,1.,.95),cue);
    }
  #elif defined(ANATOMY)
    float focus=1.-smoothstep(.52,.98,alpha);
    float trunk=(1.-smoothstep(103.,165.,abs(vP.x)))*smoothstep(720.,880.,vP.y)*(1.-smoothstep(1382.,1455.,vP.y));
    float head=smoothstep(1475.,1570.,vP.y);
    float shading=(.30+.78*light)*(.32+.68*pow(ao,.78));
    vec3 tissue=vec3(.97,.866,.71);
    #ifdef CRANIUM
      tissue*=1.-.26*smoothstep(.5,1.,vS.y);
    #else
      tissue=mix(tissue,vec3(.866,.906,.944),vS.y);
    #endif
    c=mix(tissue,vec3(.83,.89,.93),.48*focus)*shading;
    c+=.06*pow(spec,16.)+.105*rim;
    op*=mix(1.,mix(1.23,.81,trunk)*(1.-head*.64),context*focus);
  #elif defined(VESSEL)
    float phase=fract(vS.y*.009*signDir-clock*1.20);
    float moving=flow*(pow(phase,7.)+.33*pow(phase,27.));
    c=base*(.32+light*.84)+pow(spec,18.)*.29+rim*.13;
    c+=moving*(base*.45+vec3(.46,.435,.38));
    op*=.92+.08*moving;
  #else
    float grain=noise(vP*.46)-.5;
    float mottled=noise(vP*.087+grain*.55)-.5;
    float lab=pow(ao,.67);
    vec3 tone=base*(.30+.78*light);
    tone*=1.+grain*.075+mottled*.19;
    tone+=vec3(.08,.075,.09)*max(0.,n.x);
    tone+=vec3(.38,.28,.23)*(pow(spec,24.)*.56+pow(spec,7.)*.22)*(.89+grain*.57);
    tone+=rim*(base*.30+vec3(.17,.11,.13));
    c=tone*mix(vec3(.29,.16,.21),vec3(1.04),lab);
    #ifdef LUNG
      float f=abs(vP.y-1292.+.66*vP.z);
      if(vP.x<0.&&vP.z>0.)f=min(f,abs(vP.y-1315.-.12*vP.z));
      c*=.88+.085*noise(vP*.99)+.085*smoothstep(0.,2.,f);
      c-=.19*(1.-smoothstep(.0,1.6,f));
      op*=.78+rim*.22;
    #endif
    #ifdef HEART
      float fibres=sin(vP.x*1.6+vP.y*1.1+vP.z*.9+5.*mottled);
      c+=.009*fibres+.032*grain;
    #endif
  #endif
  c+=glow*(.19*base+rim*vec3(.24,.23,.18));
  gl_FragColor=vec4(c,min(1.,op));
}`

export function material(k, type = 'normal') {
  const defines = {}
  if (type === 'shell') defines.SHELL = 1
  else if (type === 'anatomy') {
    defines.ANATOMY = 1
    if (k === 'skull') defines.CRANIUM = 1
  } else if (vessels.includes(k) || ['topV', 'topA', 'pBase'].includes(k)) defines.VESSEL = 1
  else if (k.startsWith('lung')) defines.LUNG = 1
  else if (k === 'heart') defines.HEART = 1
  return new T.ShaderMaterial({
    vertexShader: vShader,
    fragmentShader: fShader,
    defines,
    uniforms: {
      base: { value: new T.Color(colors[k] || '#ee8c78').convertLinearToSRGB() },
      bronze: { value: false },
      ...(type === 'shell'
        ? { demoSpot: { value: new T.Vector4(0, 0, 0, 0) }, surfaceCourse: { value: false } }
        : {}),
      alpha: { value: 1 },
      context: { value: 1 },
      glow: { value: 0 },
      flow: { value: 0 },
      clock: { value: 0 },
      signDir: { value: inward.includes(k) ? -1 : 1 },
      expand: { value: 0 },
      female: { value: 0 },
    },
    side: type === 'shell' ? T.FrontSide : T.DoubleSide,
    transparent: true,
    depthWrite: true,
    forceSinglePass: true,
  })
}
