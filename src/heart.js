import { cardiacVertex, motionVertex, motionFragment, chestVertex } from './organ-motion'
import { meshBytes } from './asset'
import { supplyVertex, supplyFragment, supplyUniforms } from './supply-surface'
import * as T from 'three'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

// Preserve the source scale in the close-up. Local units are millimetres.
export async function loadHeart(name, overview, progressive = false) {
  let [buffer] = await Promise.all([
    overview || meshBytes(progressive ? 'parts/' + name + '-base' : name),
    MeshoptDecoder.ready,
  ])
  const meta = new Uint32Array(buffer, 0, 11)
  let offset = meta.byteLength
  function read(n) {
    const bytes = new Uint8Array(buffer, offset, n)
    offset += n
    return bytes
  }
  function unpack(i) {
    const [n, k, v, f] = meta.subarray(i, i + 4)
    const pts = new Uint8Array(n * 16),
      idx = new Uint32Array(k)
    MeshoptDecoder.decodeVertexBuffer(pts, n, 16, read(v))
    MeshoptDecoder.decodeIndexBuffer(new Uint8Array(idx.buffer), k, 4, read(f))
    const shorts = new Int16Array(pts.buffer)
    const uv = new Uint16Array(pts.buffer)
    const normals = new Int8Array(pts.buffer),
      lumen = new Int8Array(n)
    const p = new Float32Array(n * 3),
      normal = new Int8Array(n * 3),
      ao = new Uint8Array(n),
      coords = new Uint16Array(n * 2)
    for (let j = 0; j < n; j++) {
      for (let c = 0; c < 3; c++) {
        p[3 * j + c] = shorts[8 * j + c] / 256
        normal[3 * j + c] = normals[16 * j + c + 6]
      }
      ao[j] = pts[16 * j + 9]
      lumen[j] = normals[16 * j + 14]
      coords[2 * j] = uv[8 * j + 5]
      coords[2 * j + 1] = uv[8 * j + 6]
    }
    const geom = new T.BufferGeometry()
    geom.setIndex(new T.BufferAttribute(idx, 1))
    geom.setAttribute('position', new T.BufferAttribute(p, 3))
    geom.setAttribute('normal', new T.BufferAttribute(normal, 3, true))
    geom.setAttribute('uv', new T.BufferAttribute(coords, 2, true))
    geom.setAttribute('ambient', new T.BufferAttribute(ao, 1, true))
    geom.setAttribute('lumen', new T.BufferAttribute(lumen, 1, true))
    geom.computeBoundingBox()
    geom.center()
    return geom
  }
  const high = overview || progressive ? null : unpack(0),
    low = unpack(4)
  const texture = async (size, width) => {
    if (overview) width /= 4
    const jpg = new Blob([read(size)], { type: 'image/jpeg' })
    const img = await createImageBitmap(jpg, {
      colorSpaceConversion: 'none',
      resizeWidth: width,
      resizeHeight: width,
      resizeQuality: 'high',
    })
    const map = new T.Texture(img)
    map.flipY = false
    map.anisotropy = 4
    map.needsUpdate = true
    return map
  }
  const [albedo, normalMap, roughness] = await Promise.all([
    texture(meta[8], 4096),
    texture(meta[9], 2048),
    texture(meta[10], 1024),
  ])
  const study = { name, high: high || low, low, albedo, normalMap, roughness }
  if (progressive)
    study.refine = async () => {
      buffer = await meshBytes('parts/' + name + '-detail')
      offset = 0
      study.high = unpack(0)
      buffer = null
      delete study.refine
    }
  buffer = null
  return study
}

// The apex rotates a few degrees as the ventricles shorten. The great vessels
// stay anchored. This is a stylised motion, not a pressure/volume calculation.
const vertexShader = `
${motionVertex}
${cardiacVertex}
${supplyVertex}
  #ifdef CORONARY
    varying vec3 rest;
  #endif
  attribute float ambient,lumen;
  uniform float squeeze, atrial;
  uniform vec3 archFit;
  #ifdef MUSCLE_BODY
    ${chestVertex}
    uniform float female;
    varying vec2 atlasPoint;
  #endif
  varying vec2 tex;
  varying vec3 norm, vView;
  varying float occlusion,wall;
  void main(){
    bed=terminalField(position);
    #ifdef CORONARY
      rest=position;
    #endif
    tex=uv;
    occlusion=ambient;
    wall=lumen;
    #ifdef MUSCLE_BODY
    atlasPoint=position.xy+vec2(0.,female*51.);
    norm=normalMatrix*normal;
    vec3 p=chestPosition(position);
    vView=(modelViewMatrix*vec4(p,1.)).xyz;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    #else
    vec3 p=animateOrgan(position);
    p.z-=archFit.z*smoothstep(archFit.x,archFit.y,p.y);
    mat2 turn;
    p=cardiacPosition(p,squeeze,atrial,turn);
    vec3 n=normal;
    float u=clamp((p.y-archFit.x)/(archFit.y-archFit.x),0.,1.);
    n.y+=n.z*archFit.z*6.*u*(1.-u)/(archFit.y-archFit.x);
    n.xz=turn*n.xz;
    norm=normalMatrix*n;
    vec4 mv=modelViewMatrix*vec4(p,1.);
    vView=mv.xyz;
    gl_Position=projectionMatrix*mv;
    #endif
  }`
const fragmentShader = `
${motionFragment}
${supplyFragment}
  #ifdef CORONARY
    uniform float castRoot,pulmonaryRoot;
    uniform bool coronary;
    varying vec3 rest;
    // Anterior surface landmarks on this specimen, in heart-local mm.
    // Paint the existing grooves before deformation so they follow the beat.
    float segment(vec3 a,vec3 b){
      vec3 d=b-a;
      return distance(rest,a+d*clamp(dot(rest-a,d)/dot(d,d),0.,1.));
    }
    vec3 traceCoronary(vec3 surface) {
      vec3 a=vec3(13.,-.8,22.6), b=vec3(13.9,-12.4,27.6), c=vec3(16.1,-23.1,29.4);
      vec3 d=vec3(20.1,-35.7,27.9), e=vec3(25.1,-46.4,25.2);
      float lad=min(min(segment(a,b),segment(b,c)),min(segment(c,d),min(segment(d,e),segment(e,vec3(33.8,-55.7,20.8)))));
      a=vec3(-15.1,6.5,19.6); b=vec3(-20.4,.6,22.6); c=vec3(-25.8,-7.3,22.6);
      d=vec3(-29.7,-16.,20.2); e=vec3(-32.3,-22.8,16.4);
      float right=min(min(segment(a,b),segment(b,c)),min(segment(c,d),segment(d,e)));
      a=vec3(8.5,5.9,18.5); b=vec3(11.7,1.4,21.); c=vec3(10.5,-11.5,28.4);
      d=vec3(13.3,-20.8,29.2); e=vec3(12.5,-30.4,29.1);
      float vein=min(min(segment(a,b),segment(b,c)),min(segment(c,d),segment(d,e)));
      vein=min(vein,min(segment(e,vec3(15.8,-38.5,26.5)),segment(vec3(15.8,-38.5,26.5),vec3(20.3,-49.5,22.2))));
      vec2 paths=(1.-smoothstep(vec2(.5),vec2(2.5),vec2(min(lad,right),vein)))*supplyStage.xz;
      vec2 wave=pow(.5+.5*cos(6.283185*(supplyClock*.86+vec2(1.,-1.)*rest.y/23.)),vec2(7.));
      float myocardium=(1.-smoothstep(-25.,-5.,rest.y))*supplyStage.y;
      return surface+paths.x*(vec3(.56,.09,.035)+wave.x*.77)
        +paths.y*(vec3(.04,.33,.88)+wave.y*.77)+myocardium*vec3(.34,.22,.034);
    }
  #endif
  varying vec2 tex;
  varying vec3 norm,vView;
  varying float occlusion,wall;
  uniform sampler2D albedo,normalMap,roughness;
  uniform float alpha, glow;
  #ifdef MUSCLE_BODY
    varying vec2 atlasPoint;
    uniform float context;
  #endif
  vec3 perturb(vec3 n){
    vec3 px=dFdx(vView),py=dFdy(vView);
    vec2 tx=dFdx(tex),ty=dFdy(tex);
    vec3 a=cross(py,n),b=cross(n,px);
    vec3 u=a*tx.x+b*ty.x,v=a*tx.y+b*ty.y;
    float scale=inversesqrt(max(1.e-12,max(dot(u,u),dot(v,v))));
    vec3 bump=texture2D(normalMap,tex).xyz*2.-1.;
    return normalize(n*max(.28,bump.z)+(u*bump.x+v*bump.y)*scale*.74);
  }
  void main(){
    vec3 face=motionNormal(normalize(norm),vView)*(gl_FrontFacing?1.:-1.);
    vec3 n=perturb(face);
    vec3 base=texture2D(albedo,tex).rgb;
    float r=texture2D(roughness,tex).g;
    #ifdef MUSCLE_STUDY
      if(wall<-.5){
        float textureGrain=cos(117.*tex.x+sin(83.*tex.y))*sin(135.*tex.y+sin(105.*tex.x));
        base=vec3(.91,.705,.365)+.024*textureGrain;
        n=face;
        r=.78;
      }else{
        float fibres=.018*sin(129.*tex.x+122.*tex.y)+.012*sin(732.*tex.x-459.*tex.y);
        base=mix(base,vec3(.87,.67,.59)+fibres,wall);
        n=normalize(mix(n,face,wall));
        r=mix(r,.72,wall);
      }
    #endif
    vec3 key=normalize(vec3(-.49,.72,.64));
    vec3 fill=normalize(vec3(.89,.23,.32));
    vec3 edge=normalize(vec3(.67,.7,-.54));
    float incidence=max(0.,(dot(n,key)+.32)/1.32);
    float f=max(0.,dot(n,fill));
    float back=max(0.,dot(n,edge));
    float ao=.38+.62*pow(max(occlusion,.0),.65);
    float sheen=pow(max(dot(n,normalize(key+vec3(0,0,1))),0.),mix(96.,17.,r));
    float broad=pow(max(dot(n,normalize(fill+vec3(0,0,1))),0.),22.);
    float rim=pow(1.-clamp(abs(n.z),0.,1.),2.4);
    vec3 light=vec3(.55,.44,.45)+vec3(.62,.68,.68)*incidence+vec3(.23,.27,.33)*f;
    vec3 color=base*light*vec3(1.12,1.04,1.04);
    color+=vec3(1.,.88,.76)*sheen*(.28-.18*r)+.09*broad*vec3(.74,.83,1.);
    color+=vec3(.25,.31,.42)*(pow(back,3.)+.42*rim);
    color*=ao;
    #ifndef MUSCLE_STUDY
    float lum=abs(wall);
    vec3 tissue=mix(vec3(.62,.65,.76),vec3(.96,.54,.40),step(0.,wall));
    color=mix(color,tissue*(.036+occlusion*.96)*(.46+.64*max(0.,dot(face,key))),lum);
    #endif
    color+=glow*base*.4;
    float opacity=alpha;
    #ifdef MUSCLE_BODY
      // In X-ray mode keep the trunk light enough to read the organs behind it.
      float trunk=(1.-smoothstep(103.,165.,abs(atlasPoint.x)))*smoothstep(720.,880.,atlasPoint.y)
        *(1.-smoothstep(1382.,1455.,atlasPoint.y));
      opacity*=mix(1.,mix(1.15,.234,trunk)*(.94+.28*rim),context*(1.-smoothstep(.52,.98,alpha)));
    #endif
    #ifdef CORONARY
      if(coronary)color=traceCoronary(color);
      // The pulmonary artery and vein sockets belong to this specimen.
      // Keep their attachments legible while the myocardium recedes.
      if(pulmonaryRoot>.5){
        float roots=smoothstep(-15.,12.,rest.y)*(1.-smoothstep(34.,52.,rest.y));
        opacity*=mix(.42,1.,roots);
      }
      // This mesh also contains the ascending aorta, arch and caval
      // sockets. Retain the roots in the cast while revealing the wall.
      if(castRoot>.5){
        float great=max(smoothstep(-5.,21.,rest.y),1.-smoothstep(-35.,-21.,rest.x));
        float caval=segment(vec3(-13.,-59.,-4.),vec3(-24.,-23.,-9.));
        great=max(great,1.-smoothstep(9.,17.,caval));
        color=vec3(.72,.018,.073)*(.57+.42*incidence+.17*f)+.23*sheen;
        opacity*=mix(.15,.99,great);
      }
    #endif
    gl_FragColor=exchangeGlow(vec4(color,min(1.,opacity)));
  }`

export function heartMesh(source, full = true) {
  const mat = new T.ShaderMaterial({
    defines: source.name === 'muscle' ? { MUSCLE_STUDY: 1 } : {},
    vertexShader,
    fragmentShader,
    uniforms: {
      ...supplyUniforms(),
      albedo: { value: source.albedo },
      normalMap: { value: source.normalMap },
      roughness: { value: source.roughness },
      female: { value: 0 },
      squeeze: { value: 0 },
      archFit: { value: new T.Vector3(0, 1, 0) },
      atrial: { value: 0 },
      alpha: { value: 1 },
      glow: { value: 0 },
      castRoot: { value: 0 },
      pulmonaryRoot: { value: 0 },
    },
    transparent: true,
    side: T.DoubleSide,
    forceSinglePass: true,
  })
  return new T.Mesh(full ? source.high : source.low, mat)
}
export function animateHeart(mesh, t, moving) {
  const phase = (t * 1.2) % 1
  const smooth = T.MathUtils.smoothstep
  const beat = moving ? smooth(phase, 0.09, 0.36) * (1 - smooth(phase, 0.38, 0.76)) : 0
  mesh.material.uniforms.squeeze.value = beat
  mesh.material.uniforms.atrial.value = moving
    ? Math.pow(Math.max(0, Math.cos(2 * Math.PI * (phase - 0.025))), 8)
    : 0
  return beat
}

// Anterior landmarks, picked on the resting meshes in local millimetres.
// The fourth field separates neighbouring leader lines at the default zoom.
export const cardiacPins = {
  heart: [
    [
      '主动脉弓',
      [-10.6, 39.4, 13.3],
      -1,
      -0.025,
      '主动脉沿心脏上方弯曲形成主动脉弓。弓上发出的分支把富氧血送往头颈和上肢。',
    ],
    ['上腔静脉', [-35.1, 23, 3.4], -1, 0, '上腔静脉收集来自头颈、上肢和部分胸壁的低氧血，注入右心房。'],
    [
      '右心耳',
      [-32.3, 2.2, 19.8],
      -1,
      0.024,
      '右心耳是右心房向前伸出的小囊状结构，表面可见皱褶。切换到内部剖面可以对照右心房的位置。',
    ],
    [
      '肺动脉干',
      [1.1, 21.7, 17.3],
      1,
      -0.07,
      '肺动脉干从右心室发出，分为左、右肺动脉，将低氧血送到两肺进行气体交换。',
    ],
    [
      '肺静脉',
      [29.7, 22.8, 1.5],
      1,
      0.04,
      '肺静脉将经过肺泡气体交换的富氧血带回左心房。图中红色的短管表示肺静脉。',
    ],
    [
      '冠状动脉',
      [15.2, -20.1, 29],
      1,
      0.008,
      '心肌也需要血液供应。冠状动脉从主动脉根部发出，在心脏表面分支，把氧和营养物质送入心肌。',
    ],
    [
      '心尖',
      [37.3, -53.7, 22],
      1,
      -0.023,
      '心尖主要由左心室构成，朝向人体的左下方。正面观察时，它位于画面的右下方。',
    ],
    [
      '心静脉',
      [11.9, -11.7, 28.3],
      -1,
      0.07,
      '心静脉收集流经心肌的低氧血。大部分心静脉血经冠状窦汇入右心房。',
    ],
  ],
  open: [
    [
      '主动脉瓣',
      [-7.6, 21.9, 16.6],
      -1,
      -0.082,
      '主动脉瓣位于左心室和主动脉之间。心室射血时打开，舒张时关闭，防止血液倒流。',
    ],
    [
      '肺动脉瓣',
      [1.9, 8.9, 17.5],
      1,
      -0.135,
      '肺动脉瓣位于右心室与肺动脉干之间。它在右心室射血时开放，舒张时关闭。',
    ],
    [
      '右心房',
      [-21.9, 5.4, 8],
      -1,
      -0.047,
      '右心房接收来自上腔静脉、下腔静脉和冠状窦的血液。血液经三尖瓣流向右心室。',
    ],
    ['左心房', [18, 8.9, 7.4], 1, -0.018, '肺静脉把富氧血送入左心房。左心室舒张时，血液经二尖瓣流入左心室。'],
    [
      '三尖瓣',
      [-19.3, -9.1, 15.8],
      -1,
      -0.002,
      '三尖瓣位于右心房与右心室之间，右心室收缩时关闭，防止血液回流至右心房。',
    ],
    [
      '二尖瓣',
      [17.6, -3.9, 15.5],
      1,
      0.02,
      '二尖瓣位于左心房和左心室之间。注意瓣叶下方的细线，它们是连接瓣叶和乳头肌的腱索。',
    ],
    [
      '腱索',
      [16.9, -16.9, 16.5],
      1,
      0.052,
      '腱索连接房室瓣瓣叶与乳头肌。心室收缩时，腱索在乳头肌的牵拉下帮助防止瓣叶向心房翻转。',
    ],
    [
      '右心室',
      [-13.9, -34.9, 16.1],
      -1,
      -0.012,
      '右心室把血液泵往肺部。对照剖面两侧可见，右心室的肌壁比左心室薄。',
    ],
    [
      '左心室',
      [13, -29.9, 8.8],
      1,
      0.095,
      '左心室把血液泵入主动脉，为全身供血。它需要产生更高的压力，因此肌壁比右心室厚。',
    ],
    [
      '室间隔',
      [1.7, -34.9, 28.4],
      -1,
      0.105,
      '室间隔分开左、右心室，正常情况下可防止两个心室的血液直接混合。',
    ],
  ],
}
export function markerPosition(point, mesh) {
  const { squeeze, atrial } = mesh.material.uniforms
  let [x, y, z] = point
  const base = 1 - T.MathUtils.smoothstep(y, -22, 14)
  const apex = 1 - T.MathUtils.smoothstep(y, -60, -8)
  const phase = base * squeeze.value
  const angle = apex * 0.107 * squeeze.value
  const c = Math.cos(angle),
    s = Math.sin(angle)
  const scale =
    1 -
    phase * 0.061 -
    atrial.value * 0.029 * T.MathUtils.smoothstep(y, -4, 13) * (1 - T.MathUtils.smoothstep(y, 18, 38))
  return [
    ((c * x - s * z) * scale - apex * squeeze.value * 1.28) * mesh.scale.x + mesh.position.x,
    (y + phase * (1.15 - 0.052 * y)) * mesh.scale.y + mesh.position.y,
    (s * x + c * z) * scale * mesh.scale.z + mesh.position.z,
  ]
}
