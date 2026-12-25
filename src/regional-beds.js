// Part of the vascular layer only. Do not add artificial organs to the catalogue.
export const regionalBeds = {
  arm: {
    name: '上肢',
    anchor: [-231, 1048, -4],
    origin: 1024,
    route: ['肱动脉及前臂动脉', '肌内及皮肤微循环', '上肢静脉'],
  },
  leg: {
    name: '下肢',
    anchor: [-85, 630, 14],
    origin: 450,
    route: ['股动脉及小腿动脉', '肌内及皮肤微循环', '下肢静脉'],
  },
  chestWall: {
    name: '前胸壁',
    anchor: [-86, 1312, 86],
    origin: 1240,
    route: ['胸廓内动脉分支', '前胸壁微循环', '胸廓内静脉'],
  },

  // These cutaneous territories use the fitted skin as a routing guide.
  // Shared parent vessels keep their original catalogue and supply routes.

  headNeck: {
    name: '头面与颈部',
    origin: 1550,
    anchor: [-48, 1560, 50],
    route: ['颈外动脉分支', '头面颈部浅层网', '面静脉及颈静脉'],
    levels: [1500, 1600],
    step: 6.5,
    pitch: 9,
    reach: 30,
  },
  back: {
    name: '肩背部',
    origin: 1230,
    anchor: [-78, 1300, -118],
    route: ['肋间及腋动脉分支', '肩背部浅层网', '腋静脉属支'],
    levels: [1140, 1330],
    step: 10.5,
    pitch: 14,
    reach: 47,
  },
  abdomenWall: {
    name: '腹壁与腰侧',
    origin: 1030,
    anchor: [-75, 1030, 98],
    route: ['腹壁动脉分支', '腹壁浅层网', '腹壁静脉属支'],
    levels: [960, 1070],
    step: 10,
    pitch: 13,
    reach: 49,
  },
  hip: {
    name: '臀髋部',
    origin: 884,
    anchor: [-94, 886, -105],
    route: ['臀动脉分支', '臀髋部浅层网', '臀静脉'],
    levels: [834, 902],
    step: 10,
    pitch: 12,
    reach: 39,
  },
}

export function regionalParent(id, path) {
  switch (id) {
    case 'headNeck':
      return ['tongue thyroid', 'face'].includes(path.region) || (path.region === 'neck' && path.type === 'V')
    case 'back':
      return path.region === 'arm' || path.region === 'thorax'
    case 'abdomenWall':
      return ['iliac', 'leg', 'chestWall'].includes(path.region)
    case 'hip':
      return path.region === 'gluteal'
  }
  return path.region === id
}
export function regionalOrigin(id, p) {
  const x = Math.abs(p.x)
  if (id === 'headNeck') return p.y > 1440 && p.y < 1593 && x > 17
  if (id === 'back') return p.y > 1140 && p.y < 1430 && x > 67 && x < 174 && p.z < 17
  if (id === 'abdomenWall') return (p.y > 832 && p.y < 890 && x < 80) || (p.y > 1230 && p.y < 1260)
  return id === 'hip' && x > 61
}
