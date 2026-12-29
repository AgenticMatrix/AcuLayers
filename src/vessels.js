import * as T from 'three'
import { femaleLandmark, femalePoint, registerFemaleModel, sexFor, showModel } from './female.js'
import { vascularTree } from './circulation.js'
import { inflow, perfusion, supplyRoute, territory } from './perfusion.js'
import { bindMotion, animateOrgan, motionVertex } from './organ-motion.js'

const colors = {
  A: [0.773, 0.166, 0.125],
  V: [0.175, 0.336, 0.608],
  H: [0.285, 0.307, 0.613],
  P: [0.168, 0.372, 0.684],
  R: [0.863, 0.19, 0.134],
}
const forward = (type) => type === 'A' || type === 'P'
const lung = (type) => type === 'P' || type === 'R'

// Sample each span separately so every junction is an exact ring and
// children inherit the parent's arc length. Parallel transport avoids flips.
export function rings(path) {
  const pts = path.points
  const spline = new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p)))
  let distance = path.from?.distance ?? 0
  // Arc length always increases. The signed distance used for the moving
  // highlight reverses at the portal bifurcation and must survive later forks.
  const origin = distance
  const phase = path.from?.phase ?? 0
  const sign = path.outward ? 1 : -1
  const result = []
  for (let i = 1; i < pts.length; i++) {
    const r0 = pts[i - 1][3],
      r1 = pts[i][3]
    const n = Math.max(4, Math.ceil(spline.points[i].distanceTo(spline.points[i - 1]) / 4))
    for (let j = i === 1 ? 0 : 1; j <= n; j++) {
      const t = j / n
      const pos = spline.getPoint((i - 1 + t) / (pts.length - 1))
      if (result.length) distance += pos.distanceTo(result.at(-1).pos)
      const wave = phase + sign * (distance - origin)
      if (!j || j === n) {
        const knot = pts[j ? i : 0]
        knot.distance = distance
        knot.phase = wave
      }
      // Keep the mouth of a branch within its parent. At a continuation
      // (or a two-inlet confluence) there is no side-branch flare.
      const flare =
        path.from && !path.confluence && i === 1
          ? T.MathUtils.clamp(path.from[3] / r0 - 1, 0, 0.08) * Math.pow(1 - t, 3)
          : 0
      // Ease the last narrowing into a constant-radius tip. Preserve the
      // specified calibre at both knots, including tiny side branches.
      const terminal = i === pts.length - 1 && r1 < 1 && r1 < r0
      const r = T.MathUtils.lerp(r0, r1, terminal ? t + t * t * (1 - t) : t) * (1 + flare)
      result.push({ pos, distance, wave, r })
    }
  }
  return result
}

function tubeData() {
  return { positions: [], normals: [], attrs: [], faces: [] }
}

function geometry(data) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(data.positions, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(data.normals, 3))
  g.setAttribute('route', new T.Float32BufferAttribute(data.attrs, 4))
  g.setIndex(data.faces)
  return g
}

// Calibre ratios for the second teaching subject. Preserve the heart
// sockets, the narrow passage at the first rib and the distal aortic taper.
// The organ-specific lung and abdominal wall meshes keep their own fits.
const { smoothstep, lerp } = T.MathUtils
const registeredRadius = {
  aorta: (_, y) => lerp(lerp(0.88, 0.905, smoothstep(y, 1130, 1270)), 0.73, smoothstep(y, 1390, 1420)),
  kidney: () => 0.88,
  iliac: () => 0.91,
  leg: () => 0.91,
  chestWall: () => 0.73,
  arm: (x) => lerp(0.73, 0.88, smoothstep(Math.abs(x), 96, 144)),
  neck: (_, y) => lerp(0.73, 0.88, smoothstep(y, 1428, 1464)),
}

function entryDistance(path, curve, i) {
  return path.from?.path.region === path.region || (path.from && lung(path.type))
    ? 200
    : curve[i].distance - curve[0].distance
}

function sweep(path, batch, radiusScale, fit) {
  const curve = rings(path)
  // Register the centreline before sweeping its wall. Applying organ
  // compression to the wall itself can make a branch wider than its parent.
  if (fit && (lung(path.type) || path.region === 'liver' || path.region === 'stomach'))
    curve.forEach(({ pos }, i) => fit(path.region, pos, entryDistance(path, curve, i)))
  const count = curve[0].r > 4.5 ? 22 : curve[0].r > 2.4 ? 16 : 10
  // Both registered meshes share indices and path ranges.
  const steps = curve.at(-1).r > 1 ? 5 : 3
  // Mapping each wall vertex separately pinches the brachial artery at
  // the axilla and the carotid at the base of the neck. Pose the centres
  // first. Blend from the fitted clavicular passage to the free arm.
  if (radiusScale) {
    for (const ring of curve) {
      ring.r *= radiusScale(ring.pos.x, ring.pos.y)
      femalePoint(ring.pos)
    }
  }
  // Round terminal forks. Straight end disks are visible at oblique
  // takeoffs when adjacent branches taper or turn in different directions.
  const end = curve.at(-1)
  const axis = end.pos.clone().sub(curve.at(-2).pos).normalize()
  for (let step = 1; step <= steps; step++) {
    const angle = (step * Math.PI * 0.49) / steps
    curve.push({
      pos: end.pos.clone().addScaledVector(axis, end.r * Math.sin(angle)),
      distance: end.distance,
      wave: end.wave,
      r: end.r * Math.cos(angle),
      angle,
    })
  }
  const tangent = new T.Vector3(),
    last = new T.Vector3(),
    normal = new T.Vector3(),
    side = new T.Vector3(),
    radial = new T.Vector3(),
    q = new T.Quaternion()
  const { positions, attrs, normals, faces } = batch
  for (let i = 0; i < curve.length; i++) {
    const { pos, r, distance } = curve[i]
    tangent
      .subVectors(curve[Math.min(i + 1, curve.length - 1)].pos, curve[Math.max(i - 1, 0)].pos)
      .normalize()
    if (!i) {
      normal.set(0, 0, 1)
      if (Math.abs(tangent.z) > 0.84) normal.set(1, 0, 0)
      normal.cross(tangent).normalize()
    } else normal.applyQuaternion(q.setFromUnitVectors(last, tangent))
    side.crossVectors(tangent, normal).normalize()
    last.copy(tangent)
    const start = positions.length / 3
    for (let j = 0; j < count; j++) {
      const t = (j * 2 * Math.PI) / count
      radial
        .copy(normal)
        .multiplyScalar(Math.cos(t))
        .addScaledVector(side, 0.975 * Math.sin(t))
      positions.push(pos.x + r * radial.x, pos.y + r * radial.y, pos.z + r * radial.z)
      if (curve[i].angle)
        radial.multiplyScalar(Math.cos(curve[i].angle)).addScaledVector(tangent, Math.sin(curve[i].angle))
      normals.push(radial.x, radial.y, radial.z)
      // Only the first segment of a group fades from the preceding trunk.
      const entry = entryDistance(path, curve, i)
      const sign = path.outward ? 1 : -1
      attrs.push(sign * curve[i].wave, r, entry, sign)
      if (i) {
        const a = start + j,
          b = start + ((j + 1) % count)
        faces.push(a - count, b - count, a, b - count, b, a)
      }
    }
    if (i === 0 || i === curve.length - 1)
      for (let j = 1; j < count - 1; j++) {
        if (i) faces.push(start, start + j, start + j + 1)
        else faces.push(start, start + j + 1, start + j)
      }
  }
  return count
}

const vertexShader = `
${motionVertex}
attribute vec4 route;
attribute vec2 territory;
varying vec2 trace;
uniform vec3 cavalJunction;
uniform float clock,enabled,signFlow,beat;
varying vec3 n,pt;
varying vec4 span;
void main(){
  trace=territory;
  span=route;
  n=normalMatrix*normal;
  // Match the excursion of the inferior vena cava at the lower heart rim.
  float joint=1.-smoothstep(8.,26.,length(position-cavalJunction));
  vec3 p=animateOrgan(position)+joint*beat*vec3(.23,4.65,-1.16);
  float w=sin(6.283185*(clock*1.2-route.x/188.));
  float swell=enabled*.014*max(signFlow,0.)*route.y*w;
  // Wall offsets are in atlas millimetres, independent of camera zoom.
  float tissue=.019*sin(route.x*.147)+.016*sin(dot(position,vec3(.37,.23,.27)));
  p+=normal*(swell+route.y*tissue);
  pt=p;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`
const fragmentShader = `
uniform vec3 tint;
uniform float studying, incoming, arterial, castMode;
uniform vec3 stage;
varying vec2 trace;
uniform float clock,enabled,signFlow,alpha,travel,accent,fade,root;
varying vec3 n,pt;
varying vec4 span;
void main(){
  vec3 norm=normalize(n);
  vec3 key=normalize(vec3(-.48,.64,.58));
  float lit=max(dot(norm,key),0.);
  float facing=max(norm.z,0.);
  float spec=pow(max(dot(norm,normalize(key+vec3(0.,0.,1.))),0.),28.);
  vec3 seed=pt*vec3(1.97,2.86,1.69);
  float grain=sin(seed.y+sin(seed.z)+.72*sin(seed.x*3.2-seed.z*.56));
  float mottling=sin(pt.x*.65+sin(pt.z*.34))*cos(pt.y*.72+sin(pt.z*.72));
  float fiber=sin(seed.y*2.5+.57*sin(seed.z*2.)+sin(seed.x*.41));
  float vein=pow(abs(sin(pt.y*.315+sin(pt.z*.35)+sin(pt.x*.41))),22.);
  vec3 base=tint;
  if(root>.5)base=mix(tint.b>tint.r?vec3(.245,.319,.44):vec3(.58,.18,.125),tint,smoothstep(4.,26.,span.z));
  vec3 color=base*(.39+.55*lit+.22*facing+.035*grain+.19*accent+.049*mottling+.022*fiber-.039*vein);
  color+=vec3(.2,.15,.165)*pow(facing,3.)*(.62+.38*lit);
  color+=vec3(.95,.91,.9)*(.255*spec+.095*pow(1.-facing,2.));
  if(arterial>.5){
    vec3 ink=tint.r>tint.b?vec3(.67,.038,.049):vec3(.13,.215,.71);
    color=ink*(.54+.51*lit+.14*facing+.04*mottling)+.36*spec+.048*pow(facing,4.);
  }
  float d=fract(span.w*span.x/travel-clock*1.2);
  float line=1.-smoothstep(.0,.245,abs(d-.19));
  float head=exp(-pow(abs(d-.206)*31.,2.));
  // The pulmonary continuation uses the same signed distance and clock.
  float amplitude=travel==92.?mix(.5,1.,smoothstep(.2,1.8,span.y)):smoothstep(.4,2.7,span.y);
  float pulse=(1.-studying)*enabled*(1.-.68*arterial)*amplitude*(.42+.58*facing);
  color+=pulse*((.11+.07*accent)*line*tint+(.42+.21*accent)*head*mix(tint,vec3(1.),.73));
  if(castMode>.5){
    vec3 dye=mix(vec3(.56,.026,.113),vec3(.79,.022,.074),step(.0,signFlow));
    color=dye*(.66+.35*lit+.15*facing+.026*mottling)+vec3(.25,.15,.18)*spec+vec3(.12,.035,.04)*pulse*head;
  }
  float attach=fade*(1.-smoothstep(1.,max(15.,9.*span.y),span.z));
  if(root>.5&&alpha>.2&&accent>.0)attach=max(attach,1.-smoothstep(7.,33.,span.z));
  if(studying>.5){
    float activeSide=mix(stage.z,stage.x,incoming);
    float distal=trace.y*stage.y;
    float strength=max(activeSide,distal);
    float trail=fract(span.w*span.x/55.-clock*.86);
    float flash=enabled*(1.-smoothstep(.015,.19,abs(trail-.33)));
    color+=strength*(.11*tint+flash*mix(tint,vec3(1.),.77)*mix(.8,.43,smoothstep(1.,6.,span.y)));
    color=mix(color,vec3(1.,.79,.33),distal*.68);
    // Cross-fade the first few millimetres of a pulmonary root into the
    // matching socket on the heart. Daughter branches have entry = 200.
    float join=travel==92. ? smoothstep(-2.,8.,span.z) : 1.;
    gl_FragColor=vec4(color,alpha*join*mix(.08,.18+.82*strength,trace.x));
    return;
  }
  gl_FragColor=vec4(color,max(attach,alpha));
}`

export class Vasculature {
  constructor(root, fit, onSweep) {
    this.cavalJunction = { value: new T.Vector3() }
    this.time = { value: 0 }
    this.enabled = { value: 1 }
    this.beat = { value: 0 }
    this.stage = { value: new T.Vector3() }
    this.paths = vascularTree()
    this.batches = new Map()
    for (const path of this.paths) {
      const { type, region, from } = path
      const key = type + ':' + region
      if (!this.batches.has(key))
        this.batches.set(key, {
          type,
          regions: region.split(' '),
          parents: new Set(),
          spans: [],
          ...tubeData(),
        })
      const b = this.batches.get(key)
      if (from && from.path.region !== region) b.parents.add(this.batches.get(type + ':' + from.path.region))
      const first = b.positions.length / 3
      const sides = sweep(path, b, null, fit)
      if (registeredRadius[region]) sweep(path, (b.female ??= tubeData()), registeredRadius[region])
      b.spans.push({ path, first, end: b.positions.length / 3, sides })
      onSweep?.(path, key, first, b.positions.length / 3, sides)
    }
    this.pickable = []
    this.respiratoryBranches = []
    for (const b of this.batches.values()) {
      const g = geometry(b)
      // Both subjects share ring indices, including the rounded end caps.
      b.territory = new T.Uint8BufferAttribute(new Uint8Array(g.attributes.position.count * 2), 2, true)
      g.setAttribute('territory', b.territory)
      b.positions = b.normals = b.attrs = b.faces = null
      const mat = new T.ShaderMaterial({
        vertexShader,
        fragmentShader,
        transparent: true,
        uniforms: {
          tint: { value: new T.Vector3(...colors[b.type]) },
          stage: this.stage,
          studying: { value: 0 },
          arterial: { value: 0 },
          castMode: { value: 0 },
          incoming: { value: 0 },
          cavalJunction: this.cavalJunction,
          clock: this.time,
          enabled: this.enabled,
          beat: this.beat,
          fade: { value: 0 },
          root: { value: lung(b.type) || ['aorta', 'cava'].includes(b.regions[0]) ? 1 : 0 },
          alpha: { value: 1 },
          accent: { value: 0 },
          signFlow: { value: forward(b.type) ? 1 : -1 },
          travel: { value: lung(b.type) ? 92 : b.type === 'H' ? 112 : b.type === 'V' ? 141 : 188 },
        },
      })
      b.mesh = new T.Mesh(g, mat)
      if (b.female) {
        const female = geometry(b.female)
        female.setAttribute('territory', b.territory)
        registerFemaleModel(b.mesh, female)
        b.female = null
      }
      b.mesh.name = b.regions[0]
      const diaphragm = b.mesh.name === 'diaphragm' && b.type === 'V'
      if (
        diaphragm ||
        lung(b.type) ||
        (b.regions.length === 1 && ['liver', 'stomach'].includes(b.mesh.name))
      ) {
        bindMotion(b.mesh, lung(b.type) ? 'lung' : 'abdominalBranch', true)
        this.respiratoryBranches.push(b.mesh)
      }
      if (['aorta', 'cava'].includes(b.mesh.name)) this.pickable.push(b.mesh)
      root.add(b.mesh)
    }
  }
  setStage(step) {
    this.stage.value.set(
      step === 0 || step === 1 ? 1 : 0,
      step === 2 ? 1 : step === 0 ? 0.28 : 0,
      step === 0 || step === 3 ? 1 : 0,
    )
  }
  trace(id) {
    if (this.organ === id) return
    this.organ = id
    this.setStage(0)
    const route = id && supplyRoute(this.paths, id)
    for (const b of this.batches.values()) {
      const u = b.mesh.material.uniforms
      u.studying.value = Number(!!id && id !== 'heart')
      u.incoming.value = Number(inflow(b.type, id))
      b.traced = false
      if (!id) continue
      b.territory.array.fill(0)
      const { route: rings } = b.mesh.geometry.attributes
      for (const { path, first, end, sides } of b.spans) {
        const stop = route.get(path)
        if (!stop) continue
        b.traced = true
        // Unlike absolute arc length, the signed phase can change direction
        // at a portal fork. Convert back to distance along this branch.
        const cutoff = stop.phase * (path.outward ? 1 : -1)
        const terminal = stop === path.points.at(-1) && territory(path) === id
        for (let i = first; i < end; i += sides) {
          const distance = cutoff - rings.getX(i)
          const weight = T.MathUtils.smoothstep(distance, -8, 0)
          const tip = terminal ? 1 - T.MathUtils.smoothstep(distance, 3, 19) : 0
          for (let j = i; j < i + sides; j++) b.territory.setXY(j, weight, tip)
        }
      }
      b.territory.needsUpdate = true
    }
  }
  // Resolve a callout against the rendered ring, after subject registration
  // and thoracic fitting. Its mean inspiration offset follows that same ring.
  pinAt(pin) {
    for (const { mesh, spans, type } of this.batches.values()) {
      if (!mesh.visible) continue
      for (const { path, first, end, sides } of spans) {
        const knot = path.points.find((p) => pin.point.every((x, i) => Math.abs(p[i] - x) < 0.01))
        if (!knot) continue
        const { route, position, inspiration } = mesh.geometry.attributes
        const target = Math.fround(knot.phase * (path.outward ? 1 : -1))
        let i = first
        while (i < end && route.getX(i) !== target) i += sides
        if (i === end) continue
        function center(attribute) {
          const point = new T.Vector3(),
            sample = new T.Vector3()
          for (let j = i; j < i + sides; j++) point.add(sample.fromBufferAttribute(attribute, j))
          return point.divideScalar(sides)
        }
        return {
          ...pin,
          point: center(position).toArray(),
          step: inflow(type, this.organ) ? 1 : 3,
          excursion: inspiration && center(inspiration),
        }
      }
    }
  }
  show(body) {
    const { id, focus, mode, layers, hidden, sex } = body.state
    const joint = [4, 1260, 17]
    this.cavalJunction.value.fromArray(sex === 'female' ? femaleLandmark(joint) : joint)
    const cycle = mode === 1
    const local = body.located
    const bed = body.tracingSupply ? 0 : body.locatedBed
    const dimThoracicVessels = local && (id === 'food' || id === 'trachea') && !body.tracingSupply
    this.trace(body.tracingSupply && perfusion[id] ? id : null)
    this.plexus?.show(body)
    this.beds?.show(body)
    const selected = new Set(),
      feeders = new Set()
    const include = (b) => {
      for (const parent of b.parents)
        if (!feeders.has(parent)) {
          feeders.add(parent)
          include(parent)
        }
    }
    for (const b of this.batches.values()) {
      if (b.regions.includes(id) || (id === 'heart' && ['aorta', 'cava', 'lung'].includes(b.regions[0]))) {
        selected.add(b)
        include(b)
      }
    }
    this.visible = new Set()
    this.tips = []
    for (const b of this.batches.values()) {
      const { type, regions, mesh } = b
      const main = regions[0]
      const sexOnly = regions.length === 1 && sexFor(main)
      let alpha = 1
      if (focus || (sexOnly && sexOnly !== sex)) alpha = 0
      else if (cycle) {
        if (id === 'total' || (id === 'pulm') === lung(type)) alpha = 1
        else if (['aorta', 'cava'].includes(main)) alpha = 0.35
        else if (['arm', 'neck'].includes(main)) alpha = 0.17
        else alpha = 0.063
      } else if (!layers.vascular || (['aorta', 'cava'].includes(main) && hidden.has(main))) alpha = 0
      else if (body.meridianCourse) alpha = lung(type) && body.courseOrgans.includes('lung') ? 0.65 : 0.075
      else if (local) {
        // Keep the arch and brachiocephalic veins from masking the narrow
        // oesophagus or bronchial forks. Supply mode retains their full route.
        if (dimThoracicVessels) alpha = selected.has(b) ? 0.42 : 0.095
        else if (selected.has(b)) alpha = 1
        else if (feeders.has(b)) alpha = 1
        else if (type === 'H' && id === 'liver') alpha = 0.48
        else if (id === 'aorta' || id === 'cava') alpha = type === (id === 'aorta' ? 'A' : 'V') ? 0.69 : 0.16
        else if (['cava', 'aorta'].includes(main)) alpha = 0.28
        else if (id === 'heart' && ['arm', 'neck'].includes(main)) alpha = 0.69
        else if (feeders.size && ['iliac', 'neck', 'arm'].includes(main)) alpha = 0.34
        else alpha = 0.095
        // A fully opaque descending aorta behind a translucent heart or
        // abdominal organ would otherwise obscure its fine surface vessels.
        if (bed && (id === 'heart' || !selected.has(b))) alpha *= 1 - 0.62 * bed
      } else if (main === 'thorax' || main === 'gluteal') alpha = 0.55
      if (this.organ && alpha) {
        if (id === 'heart') alpha = selected.has(b) ? 0.45 : 0.065
        else alpha = b.traced ? 1 : 0.67
      }
      mesh.material.uniforms.arterial.value = Number(body.arterialFocus)
      mesh.material.uniforms.castMode.value = Number(body.cast)
      if (body.arterialFocus && !forward(type)) alpha *= 0.058
      if (!cycle) alpha *= layers.vascular / 100
      if (body.pointFocus) alpha *= 0.032
      const feeds =
        (['iliac', 'leg', 'arm', 'neck', 'pelvic'].includes(main) || (type === 'H' && id === 'liver')) &&
        [...b.parents].some((parent) => selected.has(parent) || feeders.has(parent))
      // Keep vessel mouths seated in the heart while fading the peripheral
      // tree behind the coronary lesson. Respect the vascular layer slider.
      const join =
        this.organ === 'heart' ? selected.has(b) : local && !dimThoracicVessels && feeds && alpha < 0.85
      mesh.material.uniforms.fade.value = join ? (0.96 * layers.vascular) / 100 : 0
      mesh.visible = alpha > 0
      if (!mesh.visible) continue
      showModel(mesh, sex === 'female')
      if (b.traced && mesh.material.uniforms.incoming.value) {
        for (const { end } of b.spans) {
          if (b.territory.getY(end - 1) > 0)
            this.tips.push(new T.Vector3().fromBufferAttribute(mesh.geometry.attributes.position, end - 1))
        }
      }
      this.visible.add(main)
      mesh.material.uniforms.alpha.value = alpha
      mesh.material.uniforms.accent.value = alpha > 0.85 ? (cycle || local ? 1 : 0.4) : 0
      // Only project the selected supply path. Other vessels stay behind
      // the specimen or pass the ordinary depth test at its surface.
      const direct = selected.has(b)
      const overlay = local && id !== 'heart' && (this.organ ? b.traced : bed > 0 && direct)
      mesh.material.depthTest = !overlay
      mesh.material.depthWrite = !overlay && !this.organ && alpha > 0.84
      // Shared parent trunks should remain traceable behind the organ
      // without covering up its terminal branches.
      if (overlay) mesh.material.uniforms.alpha.value *= this.organ ? (direct ? 0.85 : 0.63) : 0.5
      // Draw transparent great vessels against the opaque myocardium's
      // depth buffer so its cut sockets cannot cover the adjoining tubes.
      if (overlay) mesh.renderOrder = direct ? 20 : 19
      else if (this.organ === 'heart') mesh.renderOrder = selected.has(b) ? 20 : 0
      else if (this.organ) mesh.renderOrder = b.traced ? 5 : 0
      else
        mesh.renderOrder =
          alpha > 0.84 || ['aorta', 'cava'].includes(main) || lung(type) ? 4 : alpha > 0.18 ? 2 : 0
    }
  }
  update(t, flow, beat) {
    this.time.value = t
    this.enabled.value = flow ? 1 : 0
    this.beat.value = beat
    for (const mesh of this.respiratoryBranches) if (mesh.visible) animateOrgan(mesh, t, flow)
  }
}
