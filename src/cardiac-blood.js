import * as T from 'three'
import { cardiacVertex } from './organ-motion.js'
import { valveKnot } from './cardiac-outflow.js'

// One transparent pass over the depth-tested cutaway. Sweep the cross
// sections in a transported frame, so a turn towards the camera still has
// volume. The fourth coordinate is the fitted radius for venous returns.
const kinds = { return: 0, inlet: 1, turn: 2, outlet: 3 }
const steps = 12
const slices = 24

function volumeGeometry(streams) {
  const center = [], radial = [], stream = [], indices = []
  const dir = new T.Vector3()
  for (const [kind, side, path] of streams) {
    const curve = new T.CatmullRomCurve3(path.map(([x, y, z]) => new T.Vector3(x, y, z)))
    const last = path.length - 1
    const prev = curve.getTangent(0)
    const axis = new T.Vector3(1, 0, 0).projectOnPlane(prev).normalize()
    const rotation = new T.Quaternion()
    for (let i = 0; i <= last * steps; i++) {
      const u = i / steps, t = u / last
      const c = curve.getPoint(t)
      const tangent = curve.getTangent(t)
      axis.applyQuaternion(rotation.setFromUnitVectors(prev, tangent))
      prev.copy(tangent)
      const k = Math.min(last - 1, Math.floor(u))
      const radius = T.MathUtils.lerp(path[k][3], path[k + 1][3], u - k)
      const first = center.length / 3
      for (let j = 0; j < slices; j++) {
        const angle = 2 * Math.PI * j / slices
        dir.copy(axis).applyAxisAngle(tangent, angle)
        center.push(c.x, c.y, c.z)
        radial.push(dir.x * radius, dir.y * radius, dir.z * radius)
        stream.push(u, last, side, kinds[kind])
        if (i) {
          const a = first + j, b = first + (j + 1) % slices
          indices.push(a - slices, b - slices, a, b - slices, b, a)
        }
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setIndex(indices)
  geometry.setAttribute('position', new T.Float32BufferAttribute(center, 3))
  geometry.setAttribute('radial', new T.Float32BufferAttribute(radial, 3))
  geometry.setAttribute('stream', new T.Float32BufferAttribute(stream, 4))
  return geometry
}

const vertexShader = `
  ${cardiacVertex}
  attribute vec3 radial;
  attribute vec4 stream;
  uniform float squeeze, atrial, phase;
  uniform vec2 gates;
  varying vec3 normalView, local;
  varying vec3 transit;
  void main() {
    float u = stream.x, end = stream.y, side = stream.z, kind = stream.w;
    vec3 ray = normalize(radial);
    float theta = phase*6.2831853;
    float density = smoothstep(0.,.58,u) * smoothstep(0.,1.15,end-u);
    float size = 1.;
    float speed = 12.;
    if (kind < .5) {
      // Atrial inlets: stay within the measured cross sections, even
      // at peak expansion. No negative velocity or reversed emission.
      size = .96 + .04*sin(2.*theta - .85*u);
      density *= mix(.89,.46,smoothstep(1.,end,u)) - .11*atrial;
    } else if (kind < 1.5) {
      float open = smoothstep(.54,.94,gates.x);
      float seat = 1. - smoothstep(.42,2.1,abs(u-3.));
      size = mix(1.34,1.02*open,seat);
      density *= mix(.43 + .32*open,open,seat);
      // Keep the forward cut edge and moving leaflet tips legible.
      density *= .2 + .8*smoothstep(.19,1.15,abs(u-1.8));
      speed = 24.;
    } else if (kind < 2.5) {
      size = 1.4;
      density *= .5 + .19*gates.y;
      speed = 18.;
    } else {
      float open = smoothstep(.34,.87,gates.y);
      float seat = 1. - smoothstep(.65,2.,abs(u-${valveKnot}.));
      size = mix(1.32 + .18*open,1.45*open,seat);
      density *= mix(.18 + .75*open,open,seat);
      speed = 48.;
    }
    float travel = u - speed * phase;
    // Mild fluctuations advect with the blood. The period divides the
    // distance per beat, including at the boundary between two beats.
    float wobble = sin(2.094395*travel + dot(ray,vec3(2.,3.,4.)));
    size *= .966 + .032*wobble;
    vec3 p = position + radial*size;
    mat2 turn;
    p = cardiacPosition(p,squeeze,atrial,turn);
    local = ray;
    ray.xz = turn*ray.xz;
    normalView = normalMatrix*ray;
    transit = vec3(travel,density,side);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
  }`

const fragmentShader = `
  varying vec3 normalView, local;
  varying vec3 transit;
  uniform float focusSide;
  void main() {
    float a = 2.094395*transit.x;
    float side = transit.z;
    vec3 n = normalize(normalView);
    float facing = clamp(n.z,0.,1.);
    vec3 q = local;
    float curl = sin(a + dot(q,vec3(2.,3.,-2.)));
    float ripple = sin(a*2. + dot(q,vec3(6.,-7.,4.)) + 1.6*curl);
    float fleck = sin(a*2. + dot(q,vec3(-13.,-9.,12.)) + 2.1*ripple);
    float fold = sin(18.*q.x+21.*q.z+1.2*fleck+1.9*curl+sin(2.*a+13.*q.y));
    float film = .57*curl + .27*ripple + .16*fleck + .1*fold;
    vec3 lit = side > 0. ? vec3(.52,.004,.002) : vec3(.124,.002,.006);
    vec3 shade = side > 0. ? vec3(.055,.0006,.001) : vec3(.014,.0004,.002);
    vec3 key = normalize(vec3(-.46,.64,.78));
    float light = clamp(.09+.24*facing+.27*dot(n,key)+.37*film,0.,1.);
    vec3 c = mix(shade,lit,light);
    vec3 wet = normalize(n+vec3(.23*ripple+.08*fold,.2*curl+.09*fleck,.05*fleck));
    float spec = pow(max(0.,dot(wet,normalize(key+vec3(0.,0.,1.)))),65.);
    c += vec3(1.,.64,.56)*(.06+.16*max(0.,film))*spec;
    float focus = focusSide * side < 0. ? .085 : 1.;
    float thickness = pow(facing,2.05);
    float alpha = focus * transit.y * thickness * (.89+.1*film);
    gl_FragColor = vec4(c,alpha);
    #include <colorspace_fragment>
  }`

export function bloodVolumes(streams, { squeeze, atrial, focusSide }) {
  const phase = { value: 0 }
  const gates = { value: new T.Vector2() }
  const material = new T.ShaderMaterial({
    vertexShader, fragmentShader,
    uniforms: { squeeze, atrial, focusSide, phase, gates },
    transparent: true,
    depthWrite: false,
  })
  const volume = new T.Mesh(volumeGeometry(streams), material)
  volume.renderOrder = 1
  volume.frustumCulled = false
  volume.raycast = () => {}
  volume.update = (u, cycle) => {
    phase.value = u
    gates.value.set(cycle.inlet, cycle.outlet)
  }
  return volume
}
