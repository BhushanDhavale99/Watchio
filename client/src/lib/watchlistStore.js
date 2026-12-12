// Batched, de-duplicated status loader (framework-free so it is unit-testable).
export function createStatusStore({ fetchStatuses, onChange, delayMs = 25, chunkSize = 100 }) {
  const known = new Map() // uid -> 'completed' | 'plan_to_watch' | null
  const inflight = new Set()
  const mutVersion = new Map() // uid -> monotonic count guarding in-flight status reads against newer mutations
  let queue = new Map() // uid -> { content_type, tmdb_id }
  let timer = null
  let generation = 0

  const bumpMutation = (uid) => {
    mutVersion.set(uid, (mutVersion.get(uid) || 0) + 1)
    inflight.delete(uid)
    queue.delete(uid)
  }

  async function flush() {
    timer = null
    const gen = generation
    const batch = [...queue.values()]
    queue = new Map()
    for (let i = 0; i < batch.length; i += chunkSize) {
      const chunk = batch.slice(i, i + chunkSize)
      const versionAtStart = new Map(
        chunk.map((it) => {
          const uid = `${it.content_type}:${it.tmdb_id}`
          return [uid, mutVersion.get(uid) || 0]
        })
      )
      try {
        const map = await fetchStatuses(chunk)
        if (gen !== generation) return
        for (const it of chunk) {
          const uid = `${it.content_type}:${it.tmdb_id}`
          inflight.delete(uid)
          if ((mutVersion.get(uid) || 0) !== versionAtStart.get(uid)) continue
          known.set(uid, map?.[uid] ?? null)
        }
        onChange()
      } catch {
        if (gen !== generation) return
        for (const it of chunk) inflight.delete(`${it.content_type}:${it.tmdb_id}`)
      }
    }
  }

  return {
    get: (uid) => (known.has(uid) ? known.get(uid) : undefined),
    snapshot: () => Object.fromEntries(known),
    ensure(items) {
      let added = false
      for (const it of items) {
        if (!it?.uid || known.has(it.uid) || inflight.has(it.uid)) continue
        inflight.add(it.uid)
        queue.set(it.uid, { content_type: it.apiType, tmdb_id: it.tmdbId })
        added = true
      }
      if (added && !timer) timer = setTimeout(flush, delayMs)
    },
    set(uid, status) {
      bumpMutation(uid)
      known.set(uid, status ?? null)
      onChange()
    },
    /** Bulk-seeds statuses from an authoritative list read (ONE change notification). */
    setMany(pairs) {
      for (const [uid, status] of pairs) {
        bumpMutation(uid)
        known.set(uid, status ?? null)
      }
      onChange()
    },
    reset() {
      generation += 1
      known.clear()
      inflight.clear()
      mutVersion.clear()
      queue = new Map()
      if (timer) clearTimeout(timer)
      timer = null
      onChange()
    }
  }
}
