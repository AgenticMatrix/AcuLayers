import paths from './outflow-paths.json' with { type: 'json' }
import * as T from 'three'
import { cardiacVertex } from './organ-motion.js'

// Chamber, valve and artery share one centreline, in the cutaway's local mm.
// +z is anterior. The pulmonary outflow passes IN FRONT of the aortic outflow.
// The last coordinate controls jet spread, not the radius of the vessel.
// https://pmc.ncbi.nlm.nih.gov/articles/PMC1860731/
export const valveKnot = 10
export const outflows = [
  { side: 1, labels: ['左心室', '主动脉瓣', '主动脉'], points: paths.aorta },
  { side: -1, labels: ['右心室', '肺动脉瓣', '肺动脉干'], points: paths.pulmonary },
]

// Project a ribbon along the beating 3D path. Two complementary depth tests
// distinguish a visible lumen from a segment hidden behind intact tissue.
const vertexShader = `
  ${cardiacVertex}
  uniform float squeeze, atrial, width;
  attribute vec3 ahead;
  attribute vec2 path;
  varying vec2 coord;
  vec3 follow(vec3 p) {
    mat2 turn;
    return (modelViewMatrix * vec4(cardiacPosition(p,squeeze,atrial,turn),1.)).xyz;
  }
  void main() {
    vec3 p = follow(position);
    vec2 v = normalize(follow(ahead).xy - p.xy + vec2(.00001));
    p.xy += vec2(v.y,-v.x) * path.x * width;
    coord = path;
    gl_Position = projectionMatrix * vec4(p,1.);
  }
`

const fragmentShader = `
  uniform float side, emphasis;
  uniform vec2 valveOpen;
  varying vec2 coord;
  void main() {
    float s = coord.y;
    float x = abs(coord.x);
    // Keep the valve leaflets legible, especially when the valve is shut.
    float gate = smoothstep(.45,1.2,abs(s-${valveKnot}.3));
    float opacity = mix(valveOpen.y*.28,1.,gate);
    float arrow = min(abs(s-2.65),abs(s-13.4));
    float tip = arrow < .44 ? (.44-(s < 8. ? s-2.65 : s-13.4)) : 0.;
    float radius = max(.27,tip);
    vec3 ink = side > 0. ? vec3(1.,.49,.34) : vec3(.28,.83,1.);
    ink += .22 * (1.-smoothstep(0.,radius,x));
    // Space the posterior dashes away from the anterior path in the combined view.
    if (side > 0. && emphasis < 1.) opacity *= smoothstep(.27,.48,abs(s-6.18));
    #ifdef BEHIND_WALL
      if (tip == 0. && fract(s*1.23)>.6) discard;
      opacity *= .94;
    #endif
    float edge = x-radius;
    vec3 color = mix(ink,vec3(.055,.07,.12),smoothstep(-.055,.075,edge));
    opacity *= (1.-smoothstep(.12,.22,edge))*smoothstep(0.,.42,s)*(1.-smoothstep(14.76,15.,s));
    gl_FragColor = vec4(color, opacity * emphasis);
  }
`

function ribbon(points) {
  const curve = new T.CatmullRomCurve3(points.map(([x, y, z]) => new T.Vector3(x, y, z)))
  const geometry = new T.BufferGeometry()
  const positions = [],
    ahead = [],
    path = [],
    indices = []
  const last = points.length - 1
  const steps = last * 12
  for (let i = 0; i <= steps; i++) {
    const u = i / steps
    const p = curve.getPoint(u)
    const q = curve.getTangent(u).add(p)
    for (const edge of [-1, 1]) {
      positions.push(p.x, p.y, p.z)
      ahead.push(q.x, q.y, q.z)
      path.push(edge, u * last)
    }
    const n = i * 2
    if (i) indices.push(n - 2, n - 1, n, n, n - 1, n + 1)
  }
  geometry.setIndex(indices)
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('ahead', new T.Float32BufferAttribute(ahead, 3))
  geometry.setAttribute('path', new T.Float32BufferAttribute(path, 2))
  return geometry
}

export function createOutflowGuides({ squeeze, atrial, valveOpen }) {
  const group = new T.Group()
  const width = { value: 1 }
  const emphasis = { value: 1 }
  for (const { side, points } of outflows) {
    const geometry = ribbon(points)
    for (const hidden of [true, false]) {
      const material = new T.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: { squeeze, atrial, valveOpen, width, emphasis, side: { value: side } },
        defines: hidden ? { BEHIND_WALL: 1 } : {},
        depthWrite: false,
        transparent: true,
        depthFunc: hidden ? T.GreaterDepth : T.LessEqualDepth,
        side: T.DoubleSide,
        forceSinglePass: true,
      })
      const mesh = new T.Mesh(geometry, material)
      // The anterior route must remain distinct at the projected crossing.
      mesh.renderOrder = (hidden ? 1 : 3) + Number(side < 0)
      mesh.raycast = () => {}
      group.add(mesh)
    }
  }
  group.update = (selection, mmPerPixel) => {
    width.value = Math.min(1.65, mmPerPixel * (selection ? 7.3 : 6.3))
    emphasis.value = selection ? 1 : 0.92
    for (const m of group.children) m.visible = !selection || selection === m.material.uniforms.side.value
  }
  return group
}
