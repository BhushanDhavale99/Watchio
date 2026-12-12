import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CompareContext } from '@/context/compareContext'
import { useAuth } from '@/hooks/useAuth'
import { STORAGE_KEYS } from '@/config/constants'
import { toggleCompareSelection, parseStoredSelection } from '@/lib/compareSelection'

const snapshot = (i) => ({
  uid: i.uid,
  id: i.id,
  contentType: i.contentType,
  title: i.title,
  posterUrl: i.posterUrl ?? null,
  year: i.year ?? null
})

function readStored() {
  try {
    return parseStoredSelection(sessionStorage.getItem(STORAGE_KEYS.compareSelection))
  } catch {
    return []
  }
}

export function CompareSelectionProvider({ children }) {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const userIdRef = useRef(userId)
  const [list, setList] = useState(readStored)
  const listRef = useRef(list)

  useEffect(() => {
    listRef.current = list
  }, [list])

  useLayoutEffect(() => {
    if (userIdRef.current !== userId) {
      userIdRef.current = userId
      listRef.current = []
      setList([])
      try {
        sessionStorage.removeItem(STORAGE_KEYS.compareSelection)
      } catch {
        // Ignore storage errors
      }
    }
  }, [userId])

  useEffect(() => {
    try {
      if (list.length) sessionStorage.setItem(STORAGE_KEYS.compareSelection, JSON.stringify(list))
      else sessionStorage.removeItem(STORAGE_KEYS.compareSelection)
    } catch {
      // Ignore storage errors
    }
  }, [list])

  /** @returns {'added'|'removed'|'replaced'|'rejected_type'} */
  const toggle = useCallback((item) => {
    const r = toggleCompareSelection(listRef.current, snapshot(item))
    listRef.current = r.list
    setList(r.list)
    return r.result
  }, [])

  const setSlot = useCallback((index, item) => {
    const cur = [...listRef.current]
    if (!item) {
      cur.splice(index, 1)
    } else {
      const snap = snapshot(item)
      const dupIdx = cur.findIndex((s) => s.uid === snap.uid)
      if (dupIdx !== -1 && dupIdx !== index) {
        return 'duplicate'
      }
      if (cur.length > 0 && cur.some((s, i) => i !== index && s.contentType !== snap.contentType)) {
        listRef.current = [snap]
        setList([snap])
        return 'replaced'
      }
      cur[index] = snap
    }
    const clean = cur.filter(Boolean).slice(0, 2)
    listRef.current = clean
    setList(clean)
    return 'updated'
  }, [])

  const replaceSelection = useCallback((items) => {
    const next = (Array.isArray(items) ? items : []).filter(Boolean).slice(0, 2).map(snapshot)
    listRef.current = next
    setList(next)
  }, [])

  const clear = useCallback(() => {
    listRef.current = []
    setList([])
  }, [])

  const value = useMemo(
    () => ({
      selection: list,
      selectedUids: list.map((s) => s.uid),
      toggle,
      setSlot,
      replaceSelection,
      clear
    }),
    [list, toggle, setSlot, replaceSelection, clear]
  )

  return <CompareContext.Provider value={value}>{children}</CompareContext.Provider>
}
