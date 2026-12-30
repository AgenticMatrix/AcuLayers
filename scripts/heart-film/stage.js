import * as T from 'three'
export const { sin, cos, PI, pow } = Math
export const clamp = (x) => Math.max(0, Math.min(x, 1))
export const ease = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x))
export const mix = (a, b, t) => a + (b - a) * t
export const vec = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
let seed = 271
export function seedRandom(n) {
  seed = n
}
export function rand() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
const W = +(new URL(location).searchParams.get('width') || 1920),
  H = (W * 9) / 16
const out = document.createElement('canvas')
out.width = W
out.height = H
document.body.append(out)
export const ctx = out.getContext('2d', { alpha: false })
ctx.scale(W / 1920, W / 1920)
const renderer = new T.WebGLRenderer({
  alpha: true,
  powerPreference: 'high-performance',
  preserveDrawingBuffer: true,
})
renderer.setSize(W, H)
const gl = renderer.getContext()
console.log(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL))
const rt = new T.WebGLRenderTarget(W, H, { depthTexture: new T.DepthTexture(W, H) })
export const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(30, 16 / 9, 0.1, 500)
const screen = new T.Scene(),
  ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2)
const quad = new T.Mesh(
  new T.PlaneGeometry(2, 2),
  new T.ShaderMaterial({
    uniforms: { colorTex: { value: rt.texture }, zTex: { value: rt.depthTexture }, blur: { value: 0 } },
    vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `
  varying vec2 v;
  uniform sampler2D colorTex,zTex;
  uniform float blur;
  void main(){
    vec4 color=texture2D(colorTex,v);
    if(blur>0.) {
      float d=texture2D(zTex,v).r;
      float depth=.28/(1.-.9166667*d);
      float occ=0.;
      vec2 ray=vec2(.006,0.);
      for(int i=1;i<=14;i++){
        ray=mat2(-.73737,.67549,-.67549,-.73737)*ray;
        vec2 u=v+ray*vec2(.5625,1.)*(.23+float(i)*.29);
        float dz=depth-.28/(1.-.9166667*texture2D(zTex,u).r);
        occ+=smoothstep(.0001,.0042,dz)*(1.-smoothstep(.009,.065,abs(dz)));
      }
      color.rgb*=1.0-occ*.044;
      float b=smoothstep(.014,.151,abs(depth-1.))*blur;
      if(b>1.25 && d<.99999) {
        float sum=1.;
        vec2 angle=vec2(1.,0.);
        for(int i=0;i<14;i++){
          angle=mat2(-.73737,.67549,-.67549,-.73737)*angle;
          vec2 uv=v+b*sqrt((float(i)+.5)/14.)*angle/vec2(1920,1080);
          vec4 c=texture2D(colorTex,uv);
          float fac=smoothstep(d-.011,d-.004,texture2D(zTex,uv).r);
          color+=c*fac;sum+=fac;
        }
        color/=sum;
      }
    }
    vec2 r=(v-.5)*vec2(1.25,1.);
    gl_FragColor=vec4(color.rgb*(1.045-.52*dot(r,r)),color.a);
  }`,
  }),
)
screen.add(quad)
export function view(target, span, yaw = 0, roll = 0, pitch = 0, blur = 0) {
  camera.clearViewOffset()
  const center = vec(...target),
    d = span / (2 * Math.tan(PI / 12))
  camera.position.copy(vec(d * sin(yaw) * cos(pitch), d * sin(pitch), d * cos(yaw) * cos(pitch))).add(center)
  camera.near = d * 0.28
  camera.far = d * 3.36
  camera.lookAt(center)
  camera.rotateZ(roll)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  quad.material.uniforms.blur.value = blur
}
export function project(p) {
  const a = vec(...p).project(camera)
  return [960 * (1 + a.x), 540 * (1 - a.y)]
}
const stars = Array.from({ length: 215 }, () => [rand() * 1920, rand() * 1080, rand() * 3 + 0.2, rand()])
export function render(t, micro = false) {
  const c = ctx,
    fade = c.createRadialGradient(1090, 465, 45, 1050, 466, 1130)
  fade.addColorStop(0, micro ? '#352537' : '#153452')
  fade.addColorStop(0.57, micro ? '#102339' : '#0a2038')
  fade.addColorStop(1, '#030c19')
  c.fillStyle = fade
  c.fillRect(0, 0, 1920, 1080)
  stars.forEach(([x, y, r, o], j) => {
    c.fillStyle = 'rgba(160,225,243,' + (0.12 * o + 0.07 * sin(j + t * 0.58)) + ')'
    c.beginPath()
    c.arc((x + 2070 + 12 * sin(j + t * 0.11)) % 1920, (y + 2160 - r * 3 * t) % 1080, r, 0, 2 * PI)
    c.fill()
  })
  renderer.setRenderTarget(rt)
  renderer.render(scene, camera)
  renderer.setRenderTarget(null)
  renderer.render(screen, ortho)
  c.drawImage(renderer.domElement, 0, 0, 1920, 1080)
}
// A locked anatomy plate can be reused while time advances only in the magnification.
export function freeze() {
  const plate = document.createElement('canvas')
  plate.width = W
  plate.height = H
  plate.getContext('2d').drawImage(out, 0, 0)
  return () => ctx.drawImage(plate, 0, 0, 1920, 1080)
}
export function capture() {
  return out.toDataURL('image/jpeg', 0.955).slice(23)
}

// Tiled microrelief, lit in view space. Each protein domain gets a slightly
// different highlight. Organic membranes share one material per pigment.
const noise = new T.DataTexture(
  Uint8Array.from({ length: 256 * 256 }, () => rand() * 256),
  256,
  256,
  T.RedFormat,
)
noise.wrapS = noise.wrapT = T.RepeatWrapping
noise.minFilter = noise.magFilter = T.LinearFilter
noise.needsUpdate = true
export const phase = { value: 0 }
export function skin(hex, kind = 0, shine = 1) {
  return new T.ShaderMaterial({
    uniforms: {
      tint: { value: new T.Color(hex).convertLinearToSRGB() },
      noise: { value: noise },
      kind: { value: kind },
      shine: { value: shine },
      phase,
    },
    side: T.DoubleSide,
    vertexShader: `
    varying vec3 norm,p,eye;
    void main(){
      vec3 n=normal; vec4 q=vec4(position,1.);
      #ifdef USE_INSTANCING
      mat3 m=mat3(instanceMatrix);
      n=m*(n/vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2])));
      q=instanceMatrix*q;
      #endif
      p=q.xyz;
      norm=normalMatrix*n;
      vec4 mv=modelViewMatrix*q;
      eye=-mv.xyz; gl_Position=projectionMatrix*mv;
    }`,
    fragmentShader: `
    varying vec3 norm,p,eye;
    uniform vec3 tint;
    uniform float kind,shine,phase;
    uniform sampler2D noise;
    float grain(vec2 a){return texture2D(noise,a/256.).r-.5;}
    void main(){
      vec2 st=p.xy+vec2(.32,.51)*p.z;
      float f=grain(st*2.)+.5*grain(st*11.)+.36*grain(st*39.);
      vec3 N=normalize(norm)*(gl_FrontFacing?1.:-1.),V=normalize(eye);
      float s=1., emit=0.;
      if(kind==1.||kind==2.){
        float u=p.y+.074*sin(p.x*2.3)+.017*f;
        N.y+=.062*sin(u*147.)+.05*sin(u*79.);
        s+=.025*sin(u*195.)+.035*sin(u*80.);
        if(kind==2.) {
          float band=cos(11.5*(p.x+.026*sin(p.y*6.)+.015*f));
          s+=-.16*smoothstep(.61,.98,band)+.12*smoothstep(-.08,.43,band)-.07*pow(.5-.5*band,18.);
          N.x+=.065*band;
        }
        emit=.8*exp(-pow(abs(p.x-phase)*1.32,2.));
      }
      vec2 h=vec2(grain(st*45.),grain(st*53.+6.));
      N=normalize(N+.095*vec3(h,f)+.06*vec3(f,-f,0.));
      vec3 L=normalize(vec3(-.43,.75,.56));
      float diff=dot(N,L),rim=pow(max(0.,1.-abs(dot(V,N))),2.25);
      float spec=max(0.,dot(N,normalize(L+V)));
      vec3 base=tint*(s+.18*f);
      vec3 col=base*(.22+.66*smoothstep(-.6,1.,diff)+.10*max(0.,N.z));
      col+=vec3(1.,.43,.28)*base*(.23*pow(max(0.,dot(N,normalize(vec3(-.9,.2,-.25)))),2.));
      col+=vec3(.35,.72,1.)*(.14+.36*rim)*max(0.,dot(N,normalize(vec3(1.,.55,-.32))));
      col+=shine*(.26*pow(spec,16.)+.39*pow(spec,94.)+.093*rim);
      col+=vec3(1.,.68,.24)*emit*(.7+.3*f);
      if(kind==3.) col+=tint*.47;
      gl_FragColor=vec4(col,1.);
    }`,
  })
}
export function mesh(g, m, parent = scene) {
  const obj = new T.Mesh(g, m)
  parent.add(obj)
  return obj
}
export function line(points, r, m, parent = scene, radial = 9, n = 0) {
  const path = new T.CatmullRomCurve3(points.map((p) => vec(...p)))
  return mesh(new T.TubeGeometry(path, n || points.length * 3, r, radial, false), m, parent)
}
const sphere = new T.SphereGeometry(1, 18, 12),
  bead = new T.SphereGeometry(1, 10, 8)
export function blob(m, p, r, parent = scene) {
  const obj = mesh(sphere, m, parent)
  obj.position.set(...p)
  obj.scale.set(...r)
  return obj
}
export function batch(m, count, parent = scene, high = false) {
  const obj = new T.InstancedMesh(high ? sphere : bead, m, count)
  obj.frustumCulled = false
  parent.add(obj)
  const s = new T.Object3D()
  let k = 0
  obj.put = (p, r, rot = [0, 0, 0]) => {
    s.position.set(...p)
    s.scale.set(...r)
    s.rotation.set(...rot)
    s.updateMatrix()
    obj.setMatrixAt(k++, s.matrix)
  }
  obj.done = () => {
    if (k > count) throw Error('Instance capacity exceeded')
    obj.count = k
    obj.instanceMatrix.needsUpdate = true
    k = 0
  }
  return obj
}
