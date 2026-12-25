import * as T from 'three'
import { bloodPaths, createBed, oxygen } from './capillary-bed.js'
import { vesselWall } from './capillary-wall.js'
import { breathing } from './organ-motion.js'

const v = (...xyz) => new T.Vector3(...xyz)
const { sin, cos, PI } = Math
const { lerp, smoothstep } = T.MathUtils
const low = new T.Color(0x8b102d),
  high = new T.Color(0xff3324)

function mesh(group, geometry, material) {
  const obj = new T.Mesh(geometry, material)
  group.add(obj)
  return obj
}

// The centre moves ahead of the rim when a cell squeezes into a narrow
// lumen. Corresponding vertices let the close-up interpolate continuously.
function redCell(cup, segments) {
  const geo = new T.SphereGeometry(1, segments, segments / 2)
  const attr = geo.attributes.position
  for (let i = 0; i < attr.count; i++) {
    const x = attr.getX(i),
      y = attr.getY(i),
      z = attr.getZ(i)
    const r = y * y + z * z
    const w = x * (0.52 + 3.46 * r - 1.7 * r * r)
    if (cup) attr.setXYZ(i, 1.54 - 3.23 * r + x * (1.72 + 3.48 * r) + 0.25 * y * r, y * 2.64, z * 2.64)
    else attr.setXYZ(i, w, y * 3.78, z * 3.78)
  }
  geo.computeVertexNormals()
  return geo
}

// A linear blend of the disk and the cup would inflate the cell midway.
// Correct axial stretch so the volume stays close to 90 cubic micrometres.
function axialCorrection(squeeze) {
  const ratio = 2.64 / 3.78
  return 1 / (lerp(1, ratio, squeeze) ** 2 * lerp(1, 1 / ratio ** 2, squeeze))
}

function morphCell(segments) {
  const disk = redCell(false, segments),
    cup = redCell(true, segments)
  for (const attr of ['position', 'normal']) disk.morphAttributes[attr] = [cup.attributes[attr]]
  return disk
}

function wallMaterial() {
  // A cutaway rendering: the front face reveals the erythrocytes, the
  // grazing angles retain the endothelial contour. No holes in the mesh.
  return new T.ShaderMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec3 n, col, pos;
      void main(){
        n=normalMatrix*normal;
        col=color;
        pos=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 n, col, pos;
      void main(){
        vec3 N=normalize(n);
        float rim=pow(1.-max(N.z,0.),1.55);
        float light=.57+.46*dot(N,normalize(vec3(-.4,.85,.58)));
        float shine=pow(max(0.,dot(N,normalize(vec3(-.25,.49,.85)))),28.);
        float grain=fract(sin(dot(floor(pos*7.),vec3(13.,19.,29.)))*1342.);
        vec3 rgb=col*(light+.10*grain)+vec3(.48,.64,.8)*(.44*rim+.61*shine);
        gl_FragColor=vec4(rgb,.30+.55*rim+.28*shine);
        #include <colorspace_fragment>
      }`,
  })
}

function perfuse(group, kind, bed) {
  const wall = vesselWall(kind, bed.edges)
  mesh(group, wall, new T.MeshPhongMaterial({ vertexColors: true, side: T.BackSide, shininess: 15 }))
  const front = mesh(group, wall, wallMaterial())
  front.renderOrder = 3
  const flow = flowCells(kind, bed)
  group.add(flow.cells)
  return flow.update
}

export function flowCells(kind, bed) {
  // Distribute successive tracks across forks, always continue through a
  // shared node. Do not interpolate between disconnected points.
  const routes = bloodPaths(bed)
  const visits = new Map()
  for (const path of routes) for (const edge of path) visits.set(edge, 1 + (visits.get(edge) || 0))
  const paths = routes.map((route) => {
    const points = []
    let d = 0,
      arc = 0
    for (const edge of route) {
      // Shorten the time on shared segments so cells don't queue up at
      // a confluence. The animation illustrates flow, not measured speeds.
      const speed = Math.max(0.66, visits.get(edge) / 4)
      for (let k = 0; k < edge.points.length - 1; k++) {
        points.push({ ...edge.points[k], d, arc })
        arc += edge.length / (edge.points.length - 1)
        d += edge.length / ((edge.points.length - 1) * speed)
      }
    }
    points.push({ ...bed.outlet, d, arc })
    // Parallel transport a cross-section along the route. Store axes once,
    // avoiding arbitrary twists where a cell turns through a hairpin.
    let tangent = v(1, 0, 0),
      radial = v(0, 1, 0)
    const rotation = new T.Quaternion()
    for (let i = 0; i < points.length; i++) {
      const next = points[Math.min(points.length - 1, i + 1)].pos
      const prev = points[Math.max(i - 1, 0)].pos
      const dir = v().subVectors(next, prev).normalize()
      radial = radial.clone().applyQuaternion(rotation.setFromUnitVectors(tangent, dir))
      tangent = dir
      points[i].y = radial
      points[i].z = v().crossVectors(dir, radial)
    }
    return { points, d }
  })
  const count = kind === 'skin' ? 128 : 192
  // A single dynamic mesh for all cells. Sweeping each vertex separately
  // keeps the leading and trailing rims inside a sharply curved branch.
  const shape = morphCell(12),
    disk = shape.attributes.position,
    cup = shape.morphAttributes.position[0]
  const geometry = new T.BufferGeometry()
  const buffer = () =>
    new T.BufferAttribute(new Float32Array(count * disk.count * 3), 3).setUsage(T.DynamicDrawUsage)
  const position = buffer(),
    colors = buffer()
  geometry.setAttribute('position', position)
  geometry.setAttribute('color', colors)
  const indices = []
  for (let i = 0; i < count; i++) for (const idx of shape.index.array) indices.push(i * disk.count + idx)
  geometry.setIndex(indices)
  const cells = new T.Mesh(
    geometry,
    new T.MeshPhongMaterial({ vertexColors: true, shininess: 24, specular: 0x754040 }),
  )
  cells.frustumCulled = false
  const color = new T.Color(),
    vertex = v(),
    radial = v()
  function update(t) {
    for (let i = 0; i < count; i++) {
      const { points, d } = paths[i % paths.length]
      const s = ((t / 15 + i / count) % 1) * d
      let lo = 0,
        hi = points.length - 1
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1
        if (points[m].d <= s) lo = m
        else hi = m
      }
      const a = points[lo],
        b = points[hi]
      const u = (s - a.d) / (b.d - a.d)
      const radius = lerp(a.radius, b.radius, u)
      const squeeze = 1 - smoothstep(radius, 3.34, 4.2)
      const width = lerp(3.78, 2.64, squeeze)
      const stretch = axialCorrection(squeeze) / Math.min(1, (radius - 0.38) / width) ** 2
      const center = lerp(a.arc, b.arc, u)
      color.lerpColors(low, high, oxygen(kind, lerp(a.p, b.p, u)))
      for (let j = 0; j < disk.count; j++) {
        const arc = center + stretch * lerp(disk.getX(j), cup.getX(j), squeeze)
        let k = lo
        while (k > 0 && points[k].arc > arc) k--
        while (k < points.length - 2 && points[k + 1].arc < arc) k++
        const left = points[k],
          right = points[k + 1]
        const f = T.MathUtils.clamp((arc - left.arc) / (right.arc - left.arc), 0, 1)
        const r = Math.min(width, lerp(left.radius, right.radius, f) - 0.38)
        vertex
          .lerpVectors(left.pos, right.pos, f)
          .addScaledVector(radial.lerpVectors(left.y, right.y, f), (r * disk.getY(j)) / 3.78)
          .addScaledVector(radial.lerpVectors(left.z, right.z, f), (r * disk.getZ(j)) / 3.78)
        const offset = i * disk.count + j
        position.setXYZ(offset, vertex.x, vertex.y, vertex.z)
        colors.setXYZ(offset, color.r, color.g, color.b)
      }
    }
    position.needsUpdate = colors.needsUpdate = true
    geometry.computeVertexNormals()
  }
  return { cells, update }
}

function tissue(group, kind, { surface, pits }) {
  if (pits?.length) {
    // Recess the gland openings inside their own loops on the curved sheet.
    const sheet = new T.PlaneGeometry(212, 196, 120, 110)
    const p = sheet.attributes.position
    const colors = []
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i)
      const d = Math.min(...pits.map((c) => Math.hypot(c.x - x, c.y - y)))
      const recess = 1 - smoothstep(d, 2, 10)
      const v = surface(x, y)
      p.setXYZ(i, x, y, v.z - 6 - 16 * recess)
      const tone = 0.94 - 0.75 * recess + 0.03 * sin(x + 2 * cos(y))
      const edge = (x / 106) ** 6 + (y / 98) ** 6 + 0.05 * sin(x * 0.16 + y * 0.14)
      colors.push(tone, tone * (kind === 'colon' ? 0.41 : 0.29), tone * 0.25, 1 - smoothstep(edge, 0.46, 1))
    }
    sheet.setAttribute('color', new T.Float32BufferAttribute(colors, 4))
    sheet.computeVertexNormals()
    mesh(
      group,
      sheet,
      new T.MeshPhongMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.55,
        side: T.DoubleSide,
        depthWrite: false,
      }),
    )
  }
  if (kind === 'lung') {
    const patch = new T.BufferGeometry()
    // Concentric rings for a curved shared septum, thin tissue between
    // capillary loops. Keep the face on the air side optically clear.
    const vertices = [],
      indices = [],
      colors = []
    const rings = 56,
      sides = 128
    for (let i = 0; i <= rings; i++)
      for (let j = 0; j < sides; j++) {
        const a = (2 * PI * j) / sides,
          r = (i / rings) * (1 + 0.038 * sin(5 * a) + 0.026 * cos(7 * a))
        const point = surface(129 * r * cos(a), 97 * r * sin(a))
        const lip = smoothstep(i / rings, 0.83, 1)
        point.z -= 1.4 + lip * 9
        vertices.push(point.x, point.y, point.z)
        const mottling = sin(point.x * 0.47 + cos(a * 4)) * cos(point.y * 0.35) + 0.45 * sin(a * 13 + i * 0.5)
        colors.push(
          0.81 + 0.19 * lip + 0.06 * mottling,
          0.39 + 0.23 * lip + 0.06 * mottling,
          0.36 + 0.27 * lip + 0.08 * mottling,
        )
        if (i === rings) continue
        const k = i * sides + j,
          m = i * sides + ((j + 1) % sides)
        indices.push(k, k + sides, m, m, k + sides, m + sides)
      }
    patch.setIndex(indices)
    patch.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
    patch.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    patch.computeVertexNormals()
    mesh(
      group,
      patch,
      new T.MeshPhongMaterial({
        side: T.DoubleSide,
        vertexColors: true,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
      }),
    )
    const nuclei = new T.InstancedMesh(
      new T.SphereGeometry(1, 16, 10),
      new T.MeshPhongMaterial({ color: 0xc590ad, transparent: true, opacity: 0.58, depthWrite: false }),
      44,
    )
    const obj = new T.Object3D()
    for (let i = 0; i < 44; i++) {
      const a = i * 2.4,
        r = Math.sqrt(i / 44)
      obj.position.copy(surface(102 * r * cos(a), 80 * r * sin(a)))
      obj.position.z -= 2.8
      obj.scale.set(4.2, 2.1, 1.7)
      obj.rotation.set(-obj.position.y / 105, obj.position.x / 109, a)
      obj.updateMatrix()
      nuclei.setMatrixAt(i, obj.matrix)
    }
    group.add(nuclei)
  }
  if (kind === 'muscle' || kind === 'heart') {
    const material = new T.MeshPhongMaterial({
      color: 0xc66257,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    })
    for (let row = -3; row <= 3; row++) {
      const pts = Array.from({ length: 21 }, (_, i) => surface(10 * i - 100, row * 18).add(v(0, 0, -6)))
      mesh(group, new T.TubeGeometry(new T.CatmullRomCurve3(pts), 64, 8.3, 16), material)
    }
  }
}

export function buildNetwork(kind) {
  const group = new T.Group()
  const bed = createBed(kind)
  tissue(group, kind, bed)
  const flow = perfuse(group, kind, bed)
  const bounds = new T.Box3().setFromObject(group)
  const center = bounds.getCenter(v())
  group.position.copy(center).negate()
  const size = bounds.getSize(v())
  return {
    group,
    width: size.x * 1.09,
    height: size.y * 1.22,
    update(t) {
      flow(t)
      if (kind === 'lung') {
        const f = 1 + 0.024 * (breathing(t) - 0.5)
        group.scale.set(f, f, 1)
      }
    },
  }
}

// Longitudinal cutaway of the thin side of the air–blood barrier, in µm.
// Gas markers are magnified and show net diffusion, not molecular paths.
export const exchangeRadius = (x) => 3.15 + 1.7 * (1 - smoothstep(x, -15, -6)) + 0.045 * sin(1.5 * x)

export function buildExchange() {
  const group = new T.Group()
  const y = -2.5
  const radius = exchangeRadius
  function lining(offset, color, opacity, from, to) {
    const geo = new T.PlaneGeometry(1, 1, 124, 48)
    const position = geo.attributes.position
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i) * 52,
        a = lerp(from, to, position.getY(i) + 0.5)
      const r = radius(x) + offset
      position.setXYZ(i, x, y + r * cos(a), r * sin(a))
    }
    geo.computeVertexNormals()
    const obj = mesh(
      group,
      geo,
      new T.MeshPhongMaterial({
        color,
        transparent: opacity < 1,
        opacity,
        side: T.DoubleSide,
        depthWrite: opacity === 1,
        shininess: 20,
      }),
    )
    obj.renderOrder = 1
  }
  lining(0, 0x953947, 1, -PI, 0)
  lining(0.16, 0xf79187, 1, -PI - 0.19, 0.19)
  lining(0.28, 0xffcb98, 1, -PI - 0.16, 0.16)
  lining(0.49, 0xf19b92, 1, -PI - 0.13, 0.13)
  lining(0, 0xfe937c, 0.095, 0, PI)
  const nucleus = new T.SphereGeometry(1, 32, 16)
  const stain = new T.MeshPhongMaterial({ color: 0xb96a8e })
  for (const [x, sign] of [
    [-16, 1],
    [-6, -1],
    [13, 1],
    [18, -1],
  ]) {
    const cell = mesh(group, nucleus, stain)
    cell.position.set(x, y + sign * (radius(x) + 0.55), -0.44)
    cell.scale.set(2.24, 0.73, 1.38)
  }
  const disk = morphCell(64)
  const cells = Array.from({ length: 6 }, () =>
    mesh(group, disk, new T.MeshPhongMaterial({ shininess: 30, specular: 0x844541 })),
  )
  const beads = []
  const dot = new T.SphereGeometry(0.145, 14, 10)
  for (let sign of [1, -1]) {
    const mat = new T.MeshBasicMaterial({ color: sign === 1 ? 0x63fff0 : 0xffcf67 })
    for (let i = 0; i < 21; i++) {
      const bead = mesh(group, dot, mat)
      bead.renderOrder = 2
      beads.push({ bead, sign, i })
    }
  }
  return {
    group,
    cells,
    beads,
    width: 39,
    height: 20,
    update(t) {
      cells.forEach((cell, i) => {
        const x = ((i * 9 + t * 4.6) % 54) - 27
        cell.position.set(x, y, 0)
        const squeeze = smoothstep(x, -19, -11)
        cell.scale.x = axialCorrection(squeeze)
        cell.morphTargetInfluences[0] = squeeze
        cell.rotation.y = lerp(-0.93, 0.104, squeeze) + sin(x * 0.46) * 0.027
        cell.rotation.z = 0.068 * cos(x * 0.6 + i)
        cell.material.color.lerpColors(low, high, smoothstep(x, -8, 7))
      })
      for (const { bead, sign, i } of beads) {
        const f = (t * 0.54 + i * 0.381966) % 1
        const x = (sign === 1 ? -1.8 : 6.6) + 1.18 * sin(i * 23) + 0.35 * sin(f * 10 + i)
        bead.position.set(x, lerp(-2.7, 5.6, sign === 1 ? 1 - f : f), 0.24 + 0.14 * cos(i * 17 + f * 6))
        bead.scale.setScalar(sin(PI * f) ** 0.38)
      }
    },
  }
}
