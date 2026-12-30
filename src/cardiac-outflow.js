import paths from './outflow-paths.json' with { type: 'json' }

// Chamber, valve and artery share one centreline, in the cutaway's local mm.
// +z is anterior. The pulmonary outflow passes IN FRONT of the aortic outflow.
// The last coordinate controls jet spread, not the radius of the vessel.
// https://pmc.ncbi.nlm.nih.gov/articles/PMC1860731/
export const valveKnot = 10
export const outflows = [
  { side: 1, labels: ['左心室', '主动脉瓣', '主动脉'], points: paths.aorta },
  { side: -1, labels: ['右心室', '肺动脉瓣', '肺动脉干'], points: paths.pulmonary },
]
