import * as T from 'three'
import { moveChestPoint } from './organ-motion.js'

const tau = Math.PI * 2
const { smoothstep } = T.MathUtils
let seed = 23
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
function texture(paper) {
  const c = document.createElement('canvas'),
    ctx = c.getContext('2d')
  c.width = c.height = 256
  if (paper) {
    ctx.fillStyle = '#f6e7c8'
    ctx.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 10500; i++) {
      ctx.fillStyle = rand() > 0.5 ? '#fffffa40' : '#59341c17'
      ctx.fillRect(rand() * 256, rand() * 256, rand() * 2, rand() * 4)
    }
    ctx.strokeStyle = '#a8907355'
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(256, 256)
    ctx.stroke()
  } else {
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 127)
    g.addColorStop(0, '#fff')
    g.addColorStop(0.32, '#ffffff88')
    g.addColorStop(1, '#ffffff00')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 256, 256)
  }
  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  return tex
}

export function demoLights() {
  const lights = new T.Object3D()
  lights.add(new T.HemisphereLight(0xd9efff, 0x344456, 1.35))
  function sun(x, y, z, c, a) {
    const l = new T.DirectionalLight(c, a)
    l.position.set(x, y, z)
    lights.add(l)
  }
  sun(-100, 160, 70, 0xfff8f1, 1.7)
  sun(30, 75, -100, 0x9cdfff, 2.65)
  sun(90, -15, 80, 0xa5d1ff, 0.5)

  return lights
}

// Same depth buffer and chest transform as the meridian layer. Only the
// props are new geometry. The subject's skin belongs to Body.
export function createProp(moxa) {
  const root = new T.Group()
  root.renderOrder = 60
  const group = new T.Object3D()
  root.add(group)
  function mesh(parent, g, color, y = 0, opt = {}) {
    const o = new T.Mesh(
      g,
      new T.MeshStandardMaterial({ color, transparent: true, depthWrite: true, roughness: 0.53, ...opt }),
    )
    o.position.y = y
    parent.add(o)
    return o
  }

  const cyl = (r, b, h, c, y, opt) => mesh(group, new T.CylinderGeometry(r, b, h, 64), c, y, opt)
  const mist = []
  const soft = texture(false)
  function cloud(parent, color) {
    const s = new T.Sprite(
      new T.SpriteMaterial({
        map: soft,
        depthWrite: false,
        color,
        transparent: true,
        blending: T.AdditiveBlending,
      }),
    )
    s.renderOrder = 2
    parent.add(s)
    return s
  }
  const hot = cloud(group, moxa ? 0xff721b : 0x76fff0)
  if (moxa) {
    const paper = texture(true)
    paper.wrapT = T.RepeatWrapping
    paper.repeat.y = 2
    cyl(8.7, 8.7, 86, 0xffffff, 51, { map: paper })
    cyl(8.7, 7.7, 4, 0x52322c, 6.25)
    cyl(7.7, 6.4, 3, 0x6b2815, 3.4, { emissive: 0xe83c0c })
    cyl(6.5, 3.8, 2.4, 0x534439, 1.2)
    for (const y of [63, 65, 79]) cyl(8.75, 8.75, 0.65, 0x915136, y)

    // Batch the individual fragments of ash into a single draw call.
    const ash = new T.InstancedMesh(
      new T.DodecahedronGeometry(1),
      new T.MeshBasicMaterial({ transparent: true }),
      430,
    )
    const palette = [0xff5804, 0xffbc51, 0xc3aea0, 0x443637, 0x2e292b, 0x655552].map((c) => new T.Color(c))
    const piece = new T.Object3D()
    for (let j = 0; j < ash.count; j++) {
      const a = rand() * tau,
        y = rand() * 8,
        r = Math.min(8.22, 4.5 + Math.sqrt(y) * 1.52)
      piece.scale.setScalar(0.28 + rand() * 0.68)
      piece.position.set(r * Math.cos(a), y, r * Math.sin(a))
      piece.updateMatrix()
      ash.setMatrixAt(j, piece.matrix)
      ash.setColorAt(j, palette[y > 5.6 ? 3 + Math.floor(rand() * 3) : Math.floor(rand() * 6)])
    }
    group.add(ash)
    for (let j = 0; j < 50; j++) {
      const puff = cloud(root, 0xbecedf)
      puff.material.blending = T.NormalBlending
      mist.push(puff)
    }
  } else {
    const metal = { roughness: 0.24, metalness: 0.48, emissive: 0x424850 }
    cyl(0.44, 0.28, 42, 0xf7fdff, 22, metal)
    cyl(1.35, 1.35, 32, 0x87532a, 59, metal)
    const spiral = []
    for (let n = 0; n <= 1100; n++)
      spiral.push(new T.Vector3(1.35 * Math.cos(n * 0.22), 43 + n * 0.029, 1.35 * Math.sin(n * 0.22)))
    mesh(group, new T.TubeGeometry(new T.CatmullRomCurve3(spiral), 1200, 0.37, 7, false), 0xf7c977, 0, metal)
    mesh(group, new T.TorusGeometry(2.65, 0.53, 10, 44), 0xffcb78, 77.6, metal)
    for (const y of [43, 74.8]) cyl(1.8, 1.8, 1.5, 0xc89a64, y, metal)
    cyl(0.29, 0.055, 1, 0xddecff, 0.5, metal)
  }

  const up = new T.Vector3(0, 1, 0)
  const lift = new T.Vector3()
  const drift = new T.Vector3()
  function bind(pose) {
    root.quaternion.setFromUnitVectors(up, pose.axis)
    root.scale.setScalar(pose.scale)
    const inv = root.quaternion.clone().invert()
    lift.copy(up).applyQuaternion(inv)
    // Start the plume at the exposed edge of the roll, with a lateral
    // drift before it rises. The plume orbits with the rest of the model.
    drift.crossVectors(pose.axis, pose.eye)
    if (drift.y < 0) drift.negate()
    drift.normalize().applyQuaternion(inv)
    if (drift.lengthSq() < 0.1) drift.set(1, 0, 0)
    lift.y = Math.max(lift.y, 0.18)
    lift.normalize()
  }
  function update(body, pin, pose, t, adjust) {
    const angle = (t / 8) * tau,
      near = smoothstep(t, 0, 2) * (1 - smoothstep(t, 6, 8))
    moveChestPoint(root.position.copy(pin.position), body.chest.value)
    const spot = body.nodes.skin.material.uniforms.demoSpot.value
    spot.copy(pin.position)
    if (moxa) {
      const gap = 32 - near * 11 + adjust
      group.position.set(pose.sway * near * Math.sin(2 * angle), gap, 0)
      hot.position.set(0, 3, 0)
      hot.scale.setScalar(36)
      hot.material.opacity = 0.76 + 0.07 * Math.cos(6 * angle) + 0.04 * Math.sin(23 * angle)
      spot.w = (0.5 + near * 0.42 - adjust * 0.015) * (0.96 + 0.04 * Math.sin(9 * angle))
      for (let j = 0; j < mist.length; j++) {
        const s = mist[j],
          u = (j / mist.length + t * 0.375) % 1
        const curl = u * (10 * Math.sin(u * 8 - angle * 3) + 7 * Math.cos(u * 14 + angle))
        s.position
          .copy(group.position)
          .addScaledVector(lift, u * 75)
          .addScaledVector(drift, 6 + u * 24 + curl)
        s.position.z += u * 7 * Math.cos(u * 9 + angle)
        s.scale.setScalar(5 + u * 27)
        s.material.opacity = 0.22 * (1 - u) * smoothstep(u, 0, 0.13)
      }
    } else {
      group.position.y = (1 - near) * 19 + 0.18
      group.rotation.y = adjust + Math.sin(3 * angle) * 1.56 * near
      hot.position.set(0, 0.45, 0)
      hot.scale.setScalar(15)
      hot.material.opacity = 0.12 + 0.42 * near
      spot.w = -0.36 - 0.6 * near
    }
  }
  // Labels are drawn on a 2D canvas after WebGL. Test the ray from a
  // marker to the camera against the tool in the body's coordinate frame.
  const start = new T.Vector3(),
    mid = new T.Vector3(),
    end = new T.Vector3()
  function covers(p, dir, margin) {
    const scale = root.scale.x
    start.copy(group.position).multiplyScalar(scale).applyQuaternion(root.quaternion).add(root.position)
    const axis = up.clone().applyQuaternion(root.quaternion)
    const ray = new T.Ray(p, dir)
    const hidden = (a, b, radius) => ray.distanceSqToSegment(a, b) < (radius * scale + margin) ** 2
    if (moxa) {
      end.copy(start).addScaledVector(axis, 94 * scale)
      return hidden(start, end, 8.7)
    }
    mid.copy(start).addScaledVector(axis, 43 * scale)
    end.copy(start).addScaledVector(axis, 80 * scale)
    return hidden(start, mid, 0.44) || hidden(mid, end, 2)
  }
  return { root, group, bind, update, covers, moxa }
}
