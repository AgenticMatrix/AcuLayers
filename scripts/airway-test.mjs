// Check the actual packed airway in the catalogue, body and isolated study.
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { atlas, body, buildStudy, check } from './surface-check.mjs'

// Only the catalogue splits the surface across two keys with a shared rim.
const { trachea, bronchi } = atlas
const tree = mergeGeometries([trachea, bronchi])
tree.deleteAttribute('normal')
tree.deleteAttribute('surface')
check('catalogue', mergeVertices(tree))
check('body overview', body.parts.get('trachea')[0].geometry)
await body.detail('trachea', () => {})
check('body detail', body.full[0].geometry)
check('isolated', (await buildStudy('trachea')).geometry)
