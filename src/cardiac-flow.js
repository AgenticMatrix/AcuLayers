import * as T from 'three'
import { outflows, valveKnot } from './cardiac-outflow.js'
import { bloodVolumes } from './cardiac-blood.js'
import { cardiacVertex } from './organ-motion.js'

// Centres of visible lumens on the resting cutaway, in local mm. The fourth
// component is the spread across a stream, narrowed at each orifice. The
// outflow tracts pass behind uncut tissue: never draw across the septum.
const streams = [
  // Venous return to the atria continues with the AV valves closed.
  [
    'return',
    -1,
    [
      [-21, 16, 5, 2.28],
      [-21, 11, 9.9, 3],
      [-22, 6, 12, 3],
      [-21, 1, 13, 3.8],
      [-18, -3, 14, 2],
    ],
  ],
  [
    'return',
    -1,
    [
      [-25.8, -5.6, 5.9, 1.1],
      [-25.4, -3.7, 10, 1.6],
      [-23, 0, 11, 2],
      [-20, -2, 13, 2],
    ],
  ],
  [
    'return',
    1,
    [
      [28.94, 12.85, 7.78, 1.18],
      [27.55, 12.3, 11.65, 1.52],
      [24.8, 11, 13.05, 2.05],
      [21, 8, 13.4, 3.15],
      [19.5, 4.7, 14.6, 1.6],
    ],
  ],
  [
    'return',
    1,
    [
      [28.65, 3.35, 8.75, 1.1],
      [27.55, 3.65, 11.55, 1.39],
      [24.5, 4.35, 13.45, 1.85],
      [21, 6.25, 14.5, 2.6],
    ],
  ],
  // Inflow, with the AV valve at knot 3. Follow the filling jet toward
  // the apex, then turn back along the inner wall of each ventricle.
  [
    'inlet',
    -1,
    [
      [-22, 6, 12, 3],
      [-21, 0, 14, 3],
      [-19.4, -5.5, 19, 1.72],
      [-17.3, -11.3, 16.15, 1.15],
      [-16, -15, 13.7, 1.3],
      [-16.5, -19, 12, 2.6],
      [-19, -24, 16, 3],
      [-20, -29, 19, 3],
      [-16, -35, 19.6, 2],
      [-11, -38, 19.5, 1.6],
    ],
  ],
  [
    'inlet',
    1,
    [
      [20, 10, 13, 2.75],
      [19, 6.2, 18.6, 2.2],
      [18.55, 0.1, 20, 1.6],
      [18.9, -6.45, 16.27, 1.16],
      [19.85, -10.9, 15.0, 0.55],
      [19.35, -16, 14.8, 1.0],
      [15, -22, 18, 3],
      [14, -28, 21, 3],
      [15, -35, 19, 2],
      [18, -39, 19.6, 1.6],
    ],
  ],
  [
    'turn',
    -1,
    [
      [-19, -25, 16, 3],
      [-18, -32, 20, 3],
      [-12, -36, 18.7, 3],
      [-7, -31, 18, 2.6],
      [-7, -24, 19, 2.3],
      [-7, -19, 17, 1.9],
    ],
  ],
  [
    'turn',
    1,
    [
      [15, -25, 20, 3],
      [15, -33, 18, 3],
      [17, -38, 19, 2],
      [14, -36, 20, 2.6],
      [11, -28, 18, 2.5],
      [10, -22, 17, 2],
    ],
  ],
  ...outflows.map(({ side, points }) => ['outlet', side, points]),
  // The upper opening of the left atrium has no vessel ID in this
  // specimen. Illustrate only the inward component, from the visible
  // throat to the same atrial pool as the other return streams.
  [
    'return',
    1,
    [
      [17.65, 25.75, 8.8, 0.93],
      [17.9, 25.42, 10.4, 1.33],
      [18.35, 24.75, 12.5, 1.16],
      [18.95, 22.6, 14.15, 1.24],
      [19.9, 18.7, 14.6, 1.85],
      [21, 13, 14.35, 2.5],
      [20, 7.5, 14, 2.65],
    ],
  ],
]

const vertexShader = `
  ${cardiacVertex}
  uniform float squeeze, atrial;
  attribute vec3 head, tail;
  attribute vec2 style;
  varying vec2 coord;
  varying float intensity;
  vec3 follow(vec3 p) {
    mat2 turn;
    return (modelViewMatrix * vec4(cardiacPosition(p,squeeze,atrial,turn),1.)).xyz;
  }
  void main() {
    vec3 a = follow(head), b = follow(tail);
    vec3 p = mix(b,a,uv.y);
    vec2 tangent = normalize(a.xy-b.xy+vec2(.0001));
    p.xy += vec2(tangent.y,-tangent.x) * (2.*uv.x-1.) * style.x;
    gl_Position = projectionMatrix * vec4(p,1.);
    coord = vec2(2.*uv.x-1.,uv.y);
    intensity = style.y;
  }
`

const fragmentShader = `
  varying vec2 coord;
  varying float intensity;
  uniform float focusSide;
  void main() {
    float x = coord.x, t = coord.y;
    // Small variations of absorption within the moving column. No
    // emissive point sprites or additive highlights at particle heads.
    float film = (1.-smoothstep(.1,1.,abs(x))) * sin(3.141593*t);
    vec3 c = intensity > 0. ? vec3(.63,.013,.007) : vec3(.205,.008,.012);
    float focus = focusSide * intensity < 0. ? .09 : 1.;
    gl_FragColor = vec4(c,focus*abs(intensity)*film*.35);
    #include <colorspace_fragment>
  }
`

const { smoothstep: ramp } = T.MathUtils

// Arrival times are absolute fractions of a beat, so pausing, scrubbing
// backwards and changing playback speed all reproduce the same frame.
function particles() {
  const samples = []
  let seed = 27
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (const [kind, side, path] of streams) {
    const lanes = { return: 5, inlet: 10, outlet: 7, turn: 7 }[kind]
    for (let lane = 0; lane < lanes; ++lane) {
      const x = (2 * (lane + 0.5)) / lanes - 1
      const z = random() - 0.5
      const spread = kind === 'return' ? 0.5 : 1
      const curve = new T.CatmullRomCurve3(
        path.map(
          ([a, b, c, r]) =>
            new T.Vector3(
              a + r * spread * (x + 0.18 * (random() - 0.5)),
              b + r * spread * 0.34 * (random() - 0.5),
              c + r * spread * z,
            ),
        ),
      )
      const add = (start, end, count, speed, width) => {
        for (let j = 0; j < count; ++j) {
          const at = start + ((end - start) * (j + random())) / count
          samples.push({
            kind,
            side,
            curve,
            at,
            speed,
            width: width * (0.7 + 0.5 * random()),
            last: path.length - 1,
          })
        }
      }
      if (kind === 'return') add(0, 1, 8, 12, 0.41)
      if (kind === 'inlet') {
        add(0.61, 0.756, 4, 24 + random() * 4, 1.02) // early filling
        add(0.79, 0.9, 1, 16 + random() * 3, 0.72) // slower diastasis
        add(0.954, 1.035, 2, 22 + random() * 3, 1.02) // atrial contraction
      }
      if (kind === 'turn') {
        add(0.81, 0.928, 2, 17 + random() * 3, 0.9) // recirculation following the early filling wave
        add(0.055, 0.27, 5, 22 + random() * 4, 1.05)
      }
      if (kind === 'outlet') add(0.213, 0.388, 7, 44 + random() * 6, 0.98)
    }
  }
  return samples
}

export function createChamberFlow({ squeeze, atrial }) {
  const samples = particles()
  const geometry = new T.InstancedBufferGeometry()
  geometry.instanceCount = 0
  const quad = new T.PlaneGeometry(1, 1)
  geometry.setIndex(quad.index)
  for (const name of ['position', 'uv']) geometry.setAttribute(name, quad.attributes[name])
  const attributes = ['head', 'tail', 'style'].map((name) => {
    const size = name === 'style' ? 2 : 3
    const attribute = new T.InstancedBufferAttribute(new Float32Array(samples.length * size), size)
    geometry.setAttribute(name, attribute.setUsage(T.DynamicDrawUsage))
    return attribute
  })
  const [head, tail, style] = attributes
  const material = new T.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: { squeeze, atrial, focusSide: { value: 0 } },
    transparent: true,
    depthWrite: false,
    depthTest: true,
  })
  const flow = new T.Mesh(geometry, material)
  const blood = bloodVolumes(streams, material.uniforms)
  flow.add(blood)
  flow.renderOrder = 2
  flow.frustumCulled = false
  flow.raycast = () => {}
  const point = new T.Vector3()
  const offsets = { inlet: 3, outlet: valveKnot, return: 0, turn: 0 }
  flow.update = (phase, cycle) => {
    blood.update(phase, cycle)
    let n = 0
    for (const { kind, side, curve, at, speed, width, last } of samples) {
      const age = ((phase - at + 1.5) % 1) - 0.5
      const u = age * speed + offsets[kind]
      if (u <= 0 || u >= last) continue
      let alpha = ramp(u, 0, 1) * (1 - ramp(u, last - 1.2, last))
      if (kind === 'return') alpha *= 0.85
      if (kind === 'turn') alpha *= 0.38 + 0.6 * cycle.outlet
      // Continuous paths through the reconstructed lumens. Only emission
      // is gated. Already-ejected blood can keep travelling in the arteries.
      if (kind === 'outlet') {
        const past = ramp(u, valveKnot + 1.1, valveKnot + 2.2)
        alpha *= Math.max(past, ramp(cycle.outlet, 0.36, 0.84))
      }
      // Only the jet near the leaflets depends on current valve opening.
      // Blood already inside the ventricle keeps moving after closure.
      if (kind === 'inlet') {
        alpha *= Math.max(ramp(cycle.inlet, 0.64, 0.92), 1 - ramp(u, 1, 2), ramp(u, 4.45, 5.45))
        alpha *= 0.18 + 0.82 * ramp(Math.abs(u - 2.3), 0.22, 1.1)
      }
      if (alpha < 0.01) continue
      curve.getPoint(u / last, point)
      head.setXYZ(n, point.x, point.y, point.z)
      const trail = kind === 'outlet' ? 1.05 : 1.28
      curve.getPoint(T.MathUtils.clamp((u - trail) / last, 0, 1), point)
      tail.setXYZ(n, point.x, point.y, point.z)
      style.setXY(n, width, alpha * side)
      n++
    }
    geometry.instanceCount = n
    for (const a of attributes) a.needsUpdate = true
  }
  return flow
}
