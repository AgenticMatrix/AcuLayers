// Organ IDs with registered capillary beds, in overview order.
export const bedOrgans = [
  'brain', 'heart', 'lung', 'liver', 'stomach', 'kidney', 'pancreas',
  'spleen', 'bowel', 'colon', 'gall', 'bladder', 'trachea', 'diaphragm',
  'food', 'tongue', 'ureter', 'hindbrain', 'spinal', 'eyes', 'thyroid',
  'pituitary', 'adrenal', 'thymus', 'uterus', 'ovary', 'prostate',
]

// Some named trunks continue into one organ past the last side branch.
const distal = {
  'liver gall': 'liver',
  'spleen pancreas': 'spleen',
  'spleen pancreas colon': 'spleen',
  'bowel colon': 'bowel',
}
export function territory(path) {
  return distal[path.region] || path.region
}

// Select terminal territories, then walk *back* to each fork. A shared
// parent stops at the furthest required junction, not at its physical end.
// Both inputs of the basilar artery are required. Portal branches enter
// the liver but carry return flow when studying a digestive organ.
export function supplyRoute(paths, id) {
  const route = new Map()
  function follow(knot) {
    const path = knot.path
    if (route.get(path)?.distance >= knot.distance) return
    route.set(path, knot)
    if (path.from) follow(path.from)
    if (path.confluence) follow(path.confluence)
  }
  for (const path of paths) {
    if (territory(path) === id) follow(path.points.at(-1))
    // Show where the splenic and superior mesenteric veins meet.
    if (id === 'liver' && path.type === 'H' && ['spleen pancreas colon', 'bowel colon'].includes(path.region))
      follow(path.points.at(-1))
  }
  return route
}

export function inflow(type, id) {
  return type === 'A' || type === 'P' || (type === 'H' && id === 'liver')
}
