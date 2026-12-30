import { meshBytes } from './asset'
import { loadHeart } from './heart'
import { PulmonaryPlexus } from './pulmonary'
import { readBeds } from './organ-beds'
import { regionalBeds } from './regional-beds'
import { perfusion } from './perfusion'
import { includesBed, bedOverview } from './capillary-renderer'

export const standalone = !!document.getElementById('mesh-atlas')
const fields = [...Object.keys(perfusion), ...Object.keys(regionalBeds)]

// Limit background concurrency. New foreground selections bypass the queue.
export function streamDetails(body, refresh) {
  const net = body.network
  const errors = new Map(),
    pending = new Map()
  const banner = document.createElement('button')
  banner.id = 'part-retry'
  banner.hidden = true
  document.querySelector('#stage').append(banner)
  function announce() {
    banner.hidden = !errors.size
    banner.textContent = '有 ' + errors.size + ' 项精细数据未加载 · 点击重试'
    banner.title = [...errors.keys()].join(' / ')
  }
  function request(key, fn) {
    if (errors.has(key)) return Promise.resolve(false)
    if (!pending.has(key)) {
      pending.set(
        key,
        Promise.resolve()
          .then(fn)
          .then(() => {
            refresh()
            return true
          })
          .catch((err) => {
            console.warn('Optional atlas part:', key, err)
            errors.set(key, fn)
            announce()
            return false
          })
          .finally(() => pending.delete(key)),
      )
    }
    return pending.get(key)
  }
  banner.onclick = () => {
    for (const [key, fn] of [...errors]) {
      errors.delete(key)
      request(key, fn)
    }
    announce()
  }
  function bed(id) {
    if (!fields.includes(id) || (id === 'lung' ? net.plexus : net.beds.data[id])) return
    return request('bed/' + id, async () => {
      if (id === 'lung') net.plexus = new PulmonaryPlexus(body, await meshBytes('pulmonary'))
      else Object.assign(net.beds.data, readBeds(await meshBytes('parts/bed-' + id)))
    })
  }
  const heart = body.hearts.heart,
    muscle = body.models.male.muscle
  const refineMuscle = () =>
    muscle.refine &&
    request('muscle', async () => {
      await muscle.refine()
      body.refineMuscle()
    })
  const refineHeart = () => heart.refine && request('heart', () => heart.refine())
  let queue = [],
    active = 0,
    warmed = false
  async function pump() {
    if (active >= 2) return
    active++
    try {
      while (queue.length) {
        const id = queue.shift()
        await bed(id)
        await new Promise((r) => setTimeout(r, 45))
      }
    } finally {
      active--
    }
  }
  function select() {
    const { mode, id, layers, focus } = body.state
    if (mode === 0 && (focus || body.located) && id === 'heart') refineHeart()
    if (mode === 0 && id === 'muscle') refineMuscle()
    if (mode === 2 || !layers.capillaries || (!mode && !layers.vascular)) {
      queue = []
      return
    }
    const chosen = body.meridianCourse ? body.courseOrgans[0] : id
    if (body.located || focus || body.meridianCourse) bed(chosen)
    if (bedOverview(body)) bed('lung')
    queue =
      warmed || bedOverview(body)
        ? fields.filter(
            (k) =>
              includesBed(body, k) &&
              !errors.has('bed/' + k) &&
              !(k === 'lung' ? net.plexus : net.beds.data[k]),
          )
        : []
    pump()
    pump()
  }
  if (!standalone)
    setTimeout(() => {
      warmed = !navigator.connection?.saveData
      select()
      if (!navigator.connection?.saveData) {
        refineHeart()
        refineMuscle()
      }
    }, 1800)
  return {
    select,
    bed,
    refineHeart,
    refineMuscle,
    cutaway: () =>
      request('open', async () => {
        body.hearts.open = await loadHeart('open')
      }),
  }
}
