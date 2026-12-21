import * as T from 'three'
import { cells } from './data'

const pi = Math.PI
const v = (...xyz) => new T.Vector3(...xyz)
function cellGeometry(type) {
  const g = new T.SphereGeometry(1, 84, 64)
  const p = g.attributes.position,
    pt = v()
  for (let i = 0; i < p.count; i++) {
    pt.fromBufferAttribute(p, i)
    const { x, y, z } = pt
    if (type === 'red') {
      const r = x * x + z * z
      pt.y = y * (0.132 + 0.92 * r - 0.47 * r * r)
      pt.y += x * z * 0.053
    } else {
      const a = Math.sin(x * 14 + z * 7) * Math.cos(y * 17 - z * 4) * Math.cos(z * 13 + y * 4)
      const b = Math.cos(x * 34 + y * 9) * Math.sin(y * 33 - z * 28) * Math.sin(z * 32 + y * 14)
      pt.multiplyScalar(1 + 0.068 * a + 0.05 * b + 0.026 * Math.cos(x * 63 + y * 54) * Math.sin(z * 60))
      if (type === 'platelet') {
        pt.y *= 0.45
        pt.multiplyScalar(1 + 0.25 * Math.sin(x * 5 + z * 2) * Math.sin(z * 4 - 2 * y))
      }
    }
    p.setXYZ(i, pt.x, pt.y, pt.z)
  }
  g.computeVertexNormals()
  g.computeBoundingBox()
  return g
}
const noise = `
float hash(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
float noise(vec3 p){
 vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);vec2 k=vec2(0,1);
 return mix(mix(mix(hash(i),hash(i+k.yxx),f.x),mix(hash(i+k.xyx),hash(i+k.yyx),f.x),f.y),
 mix(mix(hash(i+k.xxy),hash(i+k.yxy),f.x),mix(hash(i+k.xyy),hash(i+k.yyy),f.x),f.y),f.z);
}`
const vertexShader = `
varying vec3 vN,vP,view;
void main(){
 vP=position;
 vN=normalMatrix*normal;
 vec4 mv=modelViewMatrix*vec4(position,1.);
 view=-mv.xyz;
 gl_Position=projectionMatrix*mv;
}`
function cellMaterial(type, still = false) {
  return new T.ShaderMaterial({
    vertexShader,
    defines: { [type.toUpperCase()]: 1, ...(still ? { STILL: 1 } : {}) },
    fragmentShader: `
    varying vec3 vN,vP,view;
    ${noise}
    void main(){
      vec3 n=normalize(vN);
      vec3 l=normalize(vec3(-.45,.7,.58));
      vec3 eye=normalize(view);
      float lambert=dot(n,l)*.5+.5;
      float h=max(0.,dot(n,normalize(l+eye)));
      float rim=pow(1.-max(0.,dot(n,eye)),2.);
      float grain=noise(vP*56.)-.5;
      vec3 c;
      #ifdef RED
        float d=smoothstep(.12,.68,length(vP.xz));
        c=mix(vec3(.28,.004,.026),vec3(1.15,.16,.14),lambert);
        c*=.58+.42*d;
        c+=vec3(.9,.45,.32)*(.47*pow(h,28.)+.14*pow(h,6.)+.36*rim);
        c+=vec3(.95,.09,.04)*pow(max(0.,dot(n,normalize(vec3(.8,-.34,-.57)))),3.)*.6;
        c+=grain*.046;
      #elif defined(WHITE)
        c=mix(vec3(.24,.14,.38),vec3(.83,.78,1.),lambert);
        c+=.16*grain+.10*noise(vP*15.)+.25*rim+.26*pow(h,12.);
      #else
        c=mix(vec3(.50,.15,.06),vec3(1.,.76,.38),lambert);
        c+=.18*grain+.20*rim+.23*pow(h,10.);
      #endif
      #ifndef STILL
        c=mix(c,vec3(.24,.013,.047),smoothstep(16.,80.,view.z)*.92);
      #endif
      gl_FragColor=vec4(c,1.);
    }`,
  })
}

function tunnel() {
  const path = new T.CatmullRomCurve3(
    [
      [0, 0, 16],
      [0, 0, -10],
      [1, 1, -23],
      [-2, -0.5, -46],
      [6, -5, -70],
      [2, -1, -98],
      [5, 9, -124],
    ].map((p) => v(...p)),
  )
  const g = new T.TubeGeometry(path, 156, 9.7, 120, false)
  const attr = g.attributes.position
  const t = v()
  for (let i = 0; i < attr.count; i++) {
    const { x, y, z } = t.fromBufferAttribute(attr, i)
    const dr =
      1 +
      0.012 * Math.sin(z * 1.35 + x * 2) * Math.cos(y * 0.83) +
      0.024 * Math.sin(z * 1.09 - y * 0.6) +
      0.032 * Math.cos(y * 1.44 - z * 0.2) * Math.sin(0.91 * x - z * 0.55)
    attr.setXYZ(i, x * dr, y * dr, z)
  }
  g.computeVertexNormals()
  const mat = new T.ShaderMaterial({
    side: T.BackSide,
    vertexShader,
    fragmentShader: `
    varying vec3 vN,vP,view;
    ${noise}
    void main(){
      vec3 n=-normalize(vN);
      float l=.5+dot(n,normalize(vec3(.16,1.,.16)))*.32;
      vec3 p=vP*vec3(1.35,1.35,.54);
      float a=noise(p*.44)+.58*noise(p*1.27)+.27*noise(p*4.24)+.12*noise(p*11.);
      float glint=pow(max(0.,dot(n,normalize(vec3(.25,.58,.6)))),8.);
      float beam=pow(max(0.,dot(n,normalize(view))),3.);
      vec3 c=vec3(.47,.083,.11)*(.25+a)*l+vec3(.35,.048,.045)*beam;
      c+=vec3(.52,.24,.20)*glint*a*.48;
      c+=vec3(.10,.0,.035);
      c*=.65+.45*smoothstep(.1,.8,abs(a-.3));
      c=mix(c,vec3(.56,.05,.064),.4*smoothstep(18.,49.,view.z));
      c=mix(c,vec3(.054,.003,.025),smoothstep(38.,113.,view.z));
      gl_FragColor=vec4(c,1.);
    }`,
  })
  return new T.Mesh(g, mat)
}

export class Micro {
  constructor() {
    this.scene = new T.Scene()
    this.scene.background = new T.Color(0x160412)
    this.camera = new T.PerspectiveCamera(59, 1, 0.1, 150)
    this.camera.position.z = 6
    this.stillCamera = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 30)
    this.stillCamera.position.z = 10
    this.inside = new T.Group()
    this.scene.add(this.inside)
    this.inside.add(tunnel())
    this.isolated = new T.Group()
    this.scene.add(this.isolated)
    this.sample = {}
    this.particles = []
    let seed = 373
    const rand = () => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    for (const [i, { id }] of cells.entries()) {
      const g = cellGeometry(id),
        mat = cellMaterial(id)
      this.sample[id] = new T.Mesh(g, cellMaterial(id, true))
      this.isolated.add(this.sample[id])
      // Large examples are intentionally sparse for legibility.
      const count = [66, 5, 30][i]
      for (let j = 0; j < count; j++) {
        const m = new T.Mesh(g, mat)
        const angle = rand() * 2 * pi
        const r = 2.0 + rand() * 5.25
        m.name = id
        m.scale.setScalar([1.12, 1.79, 0.38][i] * (0.94 + 0.12 * rand()))
        const speed = 2.65 * (1 - 0.38 * (r / 8) ** 2)
        this.particles.push({
          m,
          r,
          angle,
          phase: rand() * pi * 2,
          offset: j === 0 ? [13, 17, 12][i] : 9 + ((j + rand()) / count) * 70,
          speed,
        })
        this.inside.add(m)
      }
    }
    const pts = []
    for (let i = 0; i < 1000; i++) pts.push(rand() * 18 - 9, rand() * 18 - 9, -rand() * 54)
    const dust = new T.BufferGeometry()
    dust.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
    this.dust = new T.Points(
      dust,
      new T.PointsMaterial({
        size: 0.045,
        color: 0xffb090,
        transparent: true,
        opacity: 0.48,
        blending: T.AdditiveBlending,
      }),
    )
    this.inside.add(this.dust)
    this.resize(800, 800)
    this.configure('red', false)
  }
  resize(w, h) {
    this.width = w
    this.height = h
  }
  configure(id, focus) {
    this.id = id
    this.focus = focus
    this.inside.visible = !focus
    this.isolated.visible = focus
    this.scene.background = focus ? null : new T.Color(0x160412)
    for (const key in this.sample) this.sample[key].visible = key === id
    this.frame()
  }
  frame() {
    this.zoom = 1
    this.yaw = 0
    this.pitch = this.focus ? 0.82 : 0
  }
  zoomBy(f) {
    this.zoom = T.MathUtils.clamp(this.zoom * f, 0.7, 3.4)
  }
  drag(x, y) {
    this.yaw += x * 0.009
    this.pitch = T.MathUtils.clamp(this.pitch + y * 0.009, -pi * 0.5, pi * 0.5)
  }
  get view() {
    return this.focus ? this.stillCamera : this.camera
  }
  update(dt, t) {
    const ratio = this.width / this.height
    if (this.focus) {
      const cam = this.stillCamera
      cam.top = Math.max(1.69, 1.55 / ratio)
      cam.bottom = -cam.top
      cam.left = -cam.top * ratio
      cam.right = -cam.left
      cam.zoom = this.zoom
      cam.updateProjectionMatrix()
      this.isolated.rotation.set(
        this.pitch + 0.15 * Math.sin(t * 0.94),
        this.yaw + 0.25 * Math.sin(t * 0.66),
        0.18,
        'YXZ',
      )
      return
    }
    this.camera.aspect = ratio
    this.camera.zoom = this.zoom
    this.camera.updateProjectionMatrix()
    this.camera.rotation.set(0.22 * Math.sin(this.pitch), 0.26 * Math.sin(this.yaw), this.yaw * 0.4)
    this.dust.position.z = (t * 1.8) % 6
    for (const { m, r, angle, offset, phase, speed } of this.particles) {
      const d = (offset - ((t * speed) % 74) + 74) % 74
      const a = angle + 0.21 * Math.sin(0.51 * t + phase)
      const z = 6 - d
      m.position.set(
        Math.cos(a) * r + 0.24 * Math.sin(phase + t * 0.64),
        Math.sin(a) * r + 0.24 * Math.cos(phase + t * 0.41),
        z,
      )
      m.rotation.set(phase + t * 0.34, angle + t * 0.17, phase + t * 0.24)
      m.visible = d > 2.4
    }
    // Resolve near contacts along the flow, using the projected thickness
    // of each oriented disc. This keeps slowly passing cells apart.
    const axis = v(),
      normal = v()
    const radius = (m) => {
      const y = normal.set(0, 1, 0).applyQuaternion(m.quaternion).dot(axis)
      return m.scale.x * (m.name === 'red' ? Math.sqrt(1 - 0.87 * y * y) : 1)
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.particles.length; i++) {
        const a = this.particles[i].m
        if (!a.visible) continue
        for (let j = 0; j < i; j++) {
          const b = this.particles[j].m
          if (!b.visible || Math.abs(a.position.z - b.position.z) > 4) continue
          axis.subVectors(a.position, b.position)
          const d = axis.length()
          if (d >= a.scale.x + b.scale.x || d < 0.0001) continue
          axis.divideScalar(d)
          const depth = radius(a) + radius(b) - d
          if (depth > 0) {
            a.position.addScaledVector(axis, depth * 0.5)
            b.position.addScaledVector(axis, -depth * 0.5)
          }
        }
      }
    }
    this.camera.updateMatrixWorld()
    this.inside.updateMatrixWorld()
  }
  pick(x, y) {
    if (this.focus) return this.id
    const ray = new T.Raycaster()
    ray.setFromCamera({ x: (2 * x) / this.width - 1, y: 1 - (2 * y) / this.height }, this.camera)
    return ray.intersectObjects(
      this.particles.filter((o) => o.m.visible).map((o) => o.m),
      false,
    )[0]?.object.name
  }
  pins() {
    if (this.focus) return []
    const found = new Map()
    for (const { m } of this.particles) {
      if (!m.visible) continue
      const p = m.position.clone().project(this.camera)
      if (Math.abs(p.x) > 0.7 || Math.abs(p.y) > 0.65) continue
      const prev = found.get(m.name)
      if (!prev || prev.z > p.z) found.set(m.name, p)
    }
    return cells
      .filter((o) => found.has(o.id))
      .map((o) => {
        const p = found.get(o.id)
        return { ...o, pixel: [((p.x + 1) * this.width) / 2, ((1 - p.y) * this.height) / 2] }
      })
  }
}
