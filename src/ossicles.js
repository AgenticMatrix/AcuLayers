import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// The atlas contains no middle-ear ossicles. These separate teaching shapes
// are only shown in the labelled cutaway, in a local lateral-to-medial frame.
function oval(x, y, z, a, b, c) {
  return new T.SphereGeometry(1, 24, 16).scale(a, b, c).translate(x, y, z)
}
function shaft(radius, ...points) {
  const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)))
  return new T.TubeGeometry(path, 18, radius, 12)
}
const parts = {
  锤骨: () => [
    oval(2, 2.6, 1.22, 1.15, 1.34, 1.14),
    shaft(0.48, [2, 2.1, 1.22], [2.4, 0.8, 1.58], [3, 0.1, 1.92]),
    shaft(0.34, [3, 0.1, 1.92], [2.9, -1.9, 1.76], [2.25, -4.05, 1]),
    oval(2.25, -4.05, 1, 0.37, 0.42, 0.34),
    oval(3, 0.1, 1.92, 0.65, 0.52, 0.54),
  ],
  砧骨: () => [
    oval(1.54, 2.45, -0.9, 1.05, 1.2, 1.24),
    shaft(0.42, [1.5, 2.44, -1.1], [1.44, 2.12, -2.3], [1.4, 1.91, -3.6]),
    shaft(0.32, [1.46, 2.45, -0.9], [1.32, 0.68, -0.7], [1, -1.44, -0.32], [0.62, -1.68, -0.28]),
    oval(0.54, -1.68, -0.28, 0.3, 0.4, 0.38),
  ],
  镫骨: () => [
    oval(-0.12, -1.7, -0.28, 0.45, 0.49, 0.48),
    ...[-1, 1].map((s) =>
      shaft(0.17, [-0.35, -1.7, -0.28], [-1.52, -1.72, -0.28 + s * 0.88], [-2.9, -1.7, -0.28 + s * 1.12]),
    ),
    oval(-2.95, -1.7, -0.28, 0.2, 0.67, 1.5),
  ],
}
export function ossicle(name, body) {
  const side = name.startsWith('左') ? 1 : -1
  const g = mergeGeometries(parts[name.slice(1)]())
  if (side < 0) g.rotateY(Math.PI)
  g.translate(...body.landmark([46 * side, 1584, -22]))
  g.computeBoundingBox()
  return g
}
