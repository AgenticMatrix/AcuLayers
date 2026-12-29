// Local control knots fitted against the registered airway, urinary tract,
// abdominal, pelvic and cranial surfaces. Forks and tips are shared with the
// microcirculation and must not move. Keys use the original knot in atlas mm.
const offsets = new Map([
  ['lung/-88.32,1259.23,-34.67', [-87, 1260, -36]],
  ['lung/-95.84,1293.58,4.93', [-97, 1293, 7]],
  ['lung/-90.64,1242.23,-36.17', [-92, 1241, -35]],
  ['lung/90.64,1245.95,-36.17', [89, 1246, -34]],
  ['lung/73.78,1253.75,-45.27', [75, 1252, -44]],
  ['lung/92.02,1271.53,28.57', [94, 1272, 26]],
  ['kidney/-56,1110,-20', [-53, 1112, -20]],
  ['kidney/-61,1114,-19', [-61, 1116, -20]],
  ['adrenal/-31,1132,5', [-23, 1134, 1]],
  ['pancreas/-32,1140,55', [-29, 1137, 55]],
  ['stomach/2,1173,27', [1, 1180, 20]],
  ['bowel/-14,1079,61', [-11, 1075, 59]],
  ['colon/-13,1064,56', [-13, 1063, 57]],
  ['colon/-98,1087,43', [-101, 1085, 44]],
  ['colon/-98,1096,43', [-90, 1094, 39]],
  ['bowel/26,1091,61', [22, 1087, 53]],
  ['bowel/49,1082,53', [48, 1080, 50]],
  ['bowel/-11,969,57', [-9, 977, 57]],
  ['bowel/59,980,33', [58, 981, 28]],
  ['colon/66,1055,41', [66, 1055, 39]],
  ['colon/98,1087,43', [98, 1081, 44]],
  ['ovary/-31,1050,25', [-36, 1050, 25]],
  ['ovary/-39,1008,13', [-41, 1008, 12]],
  ['bladder/-39,901,-28', [-40, 904, -27]],
  ['uterus/-21,900,-16', [-18, 899, -23]],
  ['bladder/-29,899,-12', [-28, 894, -13]],
  ['uterus/-21,895,-23', [-22, 893, -25]],
  ['thorax/-10,1183,-4', [-10, 1179, 0]],
  ['thorax/-29,1196,-53', [-36, 1197, -49]],
  ['thorax/-110,1166,-47', [-104, 1165, -45]],
  ['bladder/39,901,-28', [34, 909, -26]],
  ['bladder/29,899,-5', [28, 900, -5]],
  ['bladder/29,875,-19', [33, 871, -20]],
  ['uterus/21,900,-16', [14, 902, -17]],
  ['bladder/29,899,-12', [30, 894, -12]],
])

export function alignBranches(paths) {
  const fixed = new Set(paths.flatMap(({ from, confluence }) => [from, confluence]))
  for (const { region, points } of paths) {
    for (const p of points.slice(1, -1)) {
      const target = offsets.get(
        region +
          '/' +
          p
            .slice(0, 3)
            .map((v) => Math.round(v * 100) / 100)
            .join(','),
      )
      if (target && !fixed.has(p)) p.splice(0, 3, ...target)
    }
  }
}
