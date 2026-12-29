import { readFileSync } from 'node:fs'

// Keep a single source of truth for the offline build and the geometry tests.
// Slice the already compressed data at mesh and organ boundaries, losslessly.
export function chunks() {
  const files = new Map()
  const read = (name) => readFileSync('public/models/' + name + '.bin')
  for (const id of ['heart', 'muscle']) {
    const data = read(id)
    const end = 44 + data.readUInt32LE(8) + data.readUInt32LE(12)
    files.set(id + '-base', Buffer.concat([data.subarray(0, 44), data.subarray(end)]))
    files.set(id + '-detail', data.subarray(44, end))
  }
  const fit = read('muscle-fit')
  const end = 12 + fit.readUInt32LE(8)
  files.set('fit-base', Buffer.concat([fit.subarray(0, 12), fit.subarray(end)]))
  files.set('fit-detail', fit.subarray(12, end))
  const beds = read('organ-beds')
  const n = beds.readUInt32LE(0)
  const entries = JSON.parse(beds.subarray(4, 4 + n))
  let offset = 4 + n + (n % 2)
  for (const [id, data] of Object.entries(entries)) {
    const header = Buffer.from(JSON.stringify({ [id]: data }))
    const prefix = Buffer.alloc(4 + header.length + (header.length % 2))
    prefix.writeUInt32LE(header.length)
    header.copy(prefix, 4)
    const bytes =
      data.count * (7 + 3 * data.breath + 4 * data.wave) * 2 + data.segments * (data.wide ? 12 : 6)
    files.set('bed-' + id, Buffer.concat([prefix, beds.subarray(offset, offset + bytes)]))
    offset += bytes
  }
  if (offset !== beds.length) throw Error('Incomplete microcirculation archive')
  return files
}

export function modelChunks() {
  return {
    name: 'atlas-model-chunks',
    configureServer(server) {
      let cache
      server.watcher.on('change', (path) => {
        if (path.endsWith('.bin')) cache = null
      })
      server.middlewares.use((req, res, next) => {
        const key = req.url.match(/^\/models\/parts\/([\w-]+)\.bin(?:\?|$)/)?.[1]
        if (!key) return next()
        const data = (cache ??= chunks()).get(key)
        if (!data) return next()
        res.setHeader('Content-Type', 'application/octet-stream')
        res.setHeader('Cache-Control', 'no-cache')
        res.end(data)
      })
    },
    generateBundle() {
      for (const [key, source] of chunks())
        this.emitFile({ type: 'asset', fileName: 'models/parts/' + key + '.bin', source })
    },
  }
}
