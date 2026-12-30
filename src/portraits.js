// Regional previews share vascular geometry with the main model.
export function disposeField(model) {
  if (!model) return
  const meshes = []
  model.group.traverse((obj) => {
    if (obj.geometry) meshes.push(obj)
  })
  const disposed = new Set()
  for (const m of meshes) {
    for (const resource of [m.material, !m.userData.shared && m.geometry]) {
      if (resource && !disposed.has(resource)) {
        resource.dispose()
        disposed.add(resource)
      }
    }
    if (m.isInstancedMesh) m.dispose()
  }
}
