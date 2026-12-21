// Keep offline assets in inert blocks. Decode only the requested view.
export async function meshBytes(key) {
  const inline = document.getElementById('mesh-' + key)
  if (inline) {
    const data = inline.textContent
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(data).buffer
    const s = atob(data),
      a = new Uint8Array(s.length)
    for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i)
    return a.buffer
  }
  // The atlas keeps the same file name when registered parts are rebuilt.
  const r = await fetch('./models/' + key + '.bin', { cache: key === 'atlas' ? 'no-cache' : 'default' })
  if (!r.ok) throw Error('Missing model: ' + key)
  return r.arrayBuffer()
}
