import * as T from 'three'

// A warm wash on the actual tissue close to distal feeder tips. Keep this
// qualitative: these are not measured perfusion territories or capillaries.
const maxTips = 16
export const supplyUniforms = () => ({
  feeders: { value: Array.from({ length: maxTips }, () => new T.Vector3()) },
  feederCount: { value: 0 },
  tissueScale: { value: new T.Vector3() },
  supplyStage: { value: new T.Vector3() },
  supplyClock: { value: 0 },
})

export function showSupply(mesh, network, active) {
  const u = mesh.material.uniforms
  u.feederCount.value = 0
  if (!active) return
  u.supplyStage = network.stage
  u.supplyClock = network.time
  const tips = network.tips
  const count = Math.min(maxTips, tips.length)
  const inverse = mesh.matrix.clone().invert()
  const radius = T.MathUtils.clamp(
    mesh.geometry.boundingBox.getSize(new T.Vector3()).multiply(mesh.scale).length() * 0.14,
    7,
    34,
  )
  u.tissueScale.value.copy(mesh.scale).divideScalar(radius)
  u.feederCount.value = count
  for (let i = 0; i < count; i++) {
    const p = u.feeders.value[i].copy(tips[Math.floor((i * tips.length) / count)])
    // Both eye meshes share a material in local space.
    if (mesh.name === 'eyes') p.x = Math.abs(p.x) * Math.sign(mesh.position.x)
    p.applyMatrix4(inverse)
  }
}

export const supplyVertex = `
uniform vec3 feeders[${maxTips}], tissueScale;
uniform int feederCount;
varying float bed;
float terminalField(vec3 p){
  float d=1.;
  for(int i=0;i<feederCount;i++){
    vec3 q=(p-feeders[i])*tissueScale;
    d=min(d,dot(q,q));
  }
  return 1.-smoothstep(.015,1.,d);
}`

export const supplyFragment = `
varying float bed;
uniform vec3 supplyStage;
uniform float supplyClock;
vec4 exchangeGlow(vec4 surface) {
  float wave=.82+.18*cos(6.283185*(supplyClock*.86+bed*.52));
  float amount=bed*supplyStage.y*wave;
  surface.rgb+=vec3(.97,.62,.15)*amount;
  surface.a+=amount*surface.a*(1.-surface.a);
  return surface;
}`
