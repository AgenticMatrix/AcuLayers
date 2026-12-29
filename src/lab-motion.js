import { archFit, heartScale } from './circulation'
import { bindBones } from './joint-rig'
import * as T from 'three'
import { animateHeart, heartMesh } from './heart'
import { vector, animateTissue } from './lab-model'
import { breathing, chestExcursion } from './organ-motion'
import { joints, digestion, durations } from './lab-config'

// Bind only the distal segment. The boundary narrows across a bone and
// blends across the skin. No source geometry is modified during playback.
export function articulation(lab, mesh, s, pivot) {
  const angle = { value: 0 }
  const arm = ['shoulder', 'elbow', 'wrist'].includes(s.joint)
  const lateral = ['shoulder', 'wrist'].includes(s.joint)
  const side = Number(s.side)
  const rigid = mesh.name === 'skeleton'
  if (rigid) bindBones(lab, mesh, s.joint, side)
  mesh.frustumCulled = false
  mesh.material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { pivot: { value: pivot }, swing: angle })
    shader.vertexShader =
      (rigid ? 'attribute float boneWeight;\n' : '') +
      'uniform vec3 pivot; uniform float swing;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
     vec3 q=position-pivot;
     float a=position.x*${side.toFixed(1)};
     float edge=mix(175.,142.,smoothstep(900.,1300.,position.y));
     float w=${arm ? 'smoothstep(edge-6.,edge+10.,a)' : 'smoothstep(0.,19.,a)*(1.-smoothstep(150.,185.,a))'};
     float amount=swing*${rigid ? 'boneWeight' : 'w*(1.-smoothstep(-42.,38.,q.y))'};
     mat2 turn=mat2(cos(amount),sin(amount),-sin(amount),cos(amount));
     ${lateral ? 'q.xy=turn*q.xy;' : 'q.yz=turn*q.yz;'}
     vec3 transformed=pivot+q;
   `,
      )
    if (rigid)
      shader.vertexShader = shader.vertexShader.replace(
        '#include <beginnormal_vertex>',
        `
     #include <beginnormal_vertex>
     float theta=swing*boneWeight;
     mat2 twist=mat2(cos(theta),sin(theta),-sin(theta),cos(theta));
     ${lateral ? 'objectNormal.xy=twist*objectNormal.xy;' : 'objectNormal.yz=twist*objectNormal.yz;'}
   `,
      )
  }
  return (t) => {
    const deg = joints[s.joint][4] * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / durations.joint))
    angle.value = T.MathUtils.degToRad(deg) * (lateral ? side : s.joint === 'knee' ? 1 : -1)
    return joints[s.joint][0] + ' · ' + Math.round(deg) + '°'
  }
}

function pulse(lab, scene, curve, color, size, period) {
  const marker = lab.dot(scene, vector(), size, color)
  lab.effects.push((t) => {
    const u = (t % period) / period
    curve.getPointAt(u, marker.position)
  })
}

// Derive moving flow markers from the registered rings, including their
// breathing displacement. Avoid a second, unsynchronised spline per vessel.
function pulmonaryFlow(lab, scene, mesh) {
  const { spans, type } = lab.body.network.batches.get(mesh.name)
  const { position, inspiration, route } = mesh.geometry.attributes
  const temp = vector()
  for (const { first, end, sides, path } of spans) {
    if (path.points.length < 3 || route.getY(first) < 2.6) continue
    const rings = []
    for (let i = first; i < end; i += sides) {
      if (i > first && route.getX(i) === route.getX(i - sides)) break
      const p = vector(),
        shift = vector()
      for (let j = 0; j < sides; j++) {
        p.add(temp.fromBufferAttribute(position, i + j))
        if (inspiration) shift.add(temp.fromBufferAttribute(inspiration, i + j))
      }
      rings.push({ p: p.divideScalar(sides), shift: shift.divideScalar(sides), r: route.getY(i) })
    }
    if (rings.length < 2) continue
    const dot = lab.dot(scene, vector(), 1, type === 'P' ? 0x8bdbff : 0xff947b)
    lab.effects.push((t) => {
      const u = (t % 2) / 2
      const q = (type === 'P' ? u : 1 - u) * (rings.length - 1)
      const i = Math.min(Math.floor(q), rings.length - 2)
      const a = rings[i],
        b = rings[i + 1]
      dot.position
        .lerpVectors(a.p, b.p, q - i)
        .addScaledVector(temp.lerpVectors(a.shift, b.shift, q - i), chestExcursion(t))
      dot.scale.setScalar(T.MathUtils.lerp(a.r, b.r, q - i) + 0.52)
    })
  }
}
function exchange(lab) {
  const card = document.createElement('div')
  card.className = 'gas-diagram'
  card.innerHTML =
    '<b>肺泡气体交换</b><svg viewBox="0 0 210 94" role="img" aria-label="氧气由肺泡进入血液，二氧化碳从血液进入肺泡"><defs><linearGradient id="blood-gas"><stop stop-color="#5584de"/><stop offset="1" stop-color="#f5746c"/></linearGradient></defs><rect x="6" y="4" rx="18" width="198" height="32" fill="#214457"/><text x="105" y="24">肺泡</text><rect x="6" y="58" rx="16" width="198" height="31" fill="url(#blood-gas)"/><text x="105" y="78">毛细血管</text><text x="60" y="51">O₂ ↓</text><text x="152" y="51">↑ CO₂</text><circle cx="36" r="4" fill="#74f6dc"/><circle cx="180" r="4" fill="#ffda9e"/></svg>'
  lab.settings.insertBefore(card, lab.settings.querySelector('p'))
  const [o, c] = card.querySelectorAll('circle')
  const air = card.querySelector('rect')
  lab.effects.push((t) => {
    const u = (t % 2) / 2
    o.setAttribute('cy', 18 + u * 56)
    c.setAttribute('cy', 74 - u * 56)
    air.setAttribute('width', 174 + 24 * breathing(t))
    air.setAttribute('x', 18 - 12 * breathing(t))
  })
}

export function physiology(lab, scene, meshes) {
  const { id, body } = lab
  const di = id === 'digest'
  for (const mesh of meshes) {
    const beat = mesh.name === 'heart'
    if (beat) {
      const heart = heartMesh(body.hearts.heart, false)
      mesh.material.dispose()
      mesh.material = heart.material
      mesh.material.uniforms.archFit.value.set(archFit.start, archFit.end, archFit.depth / heartScale)
      mesh.material.transparent = false
      lab.effects.push((t) => {
        animateHeart(mesh, t, true)
      })
      continue
    }
    if (!di && mesh.userData.layer === 'vessel') pulmonaryFlow(lab, scene, mesh)
    const update = animateTissue(mesh)
    if (update) lab.effects.push(update)
  }
  if (di) {
    const steps = lab.settings.querySelectorAll('[data-step]')
    let current = -1
    lab.effects.push((t) => {
      const index = Math.min(4, Math.floor(t / 5))
      if (index !== current) {
        steps.forEach((step, i) => step.setAttribute('aria-pressed', String(i === index)))
        current = index
      }
      for (const mesh of meshes) {
        if (mesh.userData.layer !== 'organ') continue
        const active = mesh.name === digestion[index][0]
        mesh.material.opacity = active ? 1 : 0.25
        mesh.material.emissive.setHex(active ? 0x8c3815 : 0)
        mesh.renderOrder = active ? 2 : 1
      }
      return index + 1 + ' / 5　' + digestion[index][1]
    })
  } else {
    exchange(lab)
    lab.effects.push(
      (t) =>
        (t % 4 < 1.6 ? '吸气 · 膈肌下移' : '呼气 · 膈肌回升') + '　' + Math.round(100 * breathing(t)) + '%',
    )
  }
}
export function lymphPulse(lab, scene, item) {
  pulse(lab, scene, item.curve, 0xe1ffc1, 3.4, item.curve.getLength() > 320 ? 8 : 4)
}
