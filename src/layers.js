export const layerNames = {
  shell: '皮肤',
  muscle: '肌肉',
  bones: '骨骼',
  organs: '内脏',
  vascular: '血管',
  capillaries: '毛细血管',
  meridians: '经络穴位',
}
export const presets = {
  combined: { name: '综合', shell: 70, muscle: 70, bones: 70, organs: 100, vascular: 100, capillaries: 100 },
  skin: { name: '皮肤', shell: 100, muscle: 0, bones: 0, organs: 0, vascular: 0 },
  muscle: { name: '肌肉', shell: 0, muscle: 100, bones: 0, organs: 0, vascular: 0 },
  skeleton: { name: '骨骼', shell: 0, muscle: 0, bones: 100, organs: 0, vascular: 0 },
  organs: { name: '内脏', shell: 0, muscle: 0, bones: 0, organs: 100, vascular: 0 },
  vascular: { name: '血管', shell: 0, muscle: 0, bones: 0, organs: 12, vascular: 100, capillaries: 100 },
}
export const xrayLayers = { shell: 58, muscle: 48, bones: 36, organs: 100, vascular: 100 }
export const outerLayers = { skin: 'shell', muscle: 'muscle', skeleton: 'bones' }
export const layerFor = (id) => outerLayers[id] || (['aorta', 'cava'].includes(id) ? 'vascular' : 'organs')
// The surface and magnified overlays are independent of the anatomical presets.
const anatomy = Object.keys(xrayLayers)
export const defaultLayers = (preset = 'combined') =>
  Object.fromEntries(Object.keys(layerNames).map((key) => [key, presets[preset][key] ?? 0]))
export const matchPreset = (layers) =>
  Object.keys(presets).find((id) => anatomy.every((key) => presets[id][key] === layers[key]))
