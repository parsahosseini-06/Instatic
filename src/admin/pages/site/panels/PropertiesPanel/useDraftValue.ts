import { useEffect, useRef, useState } from 'react'

const COMMIT_DELAY_MS = 150

interface Pending<T> {
  value: T
  commit: (next: T) => void
  timer: ReturnType<typeof setTimeout>
}

/**
 * A field value that shows every edit at once and writes it to the store once
 * edits pause, on blur, or when the field unmounts. Each store write re-renders
 * the canvas, which is slow enough that writing on every stepper click or
 * keystroke makes the field lag behind the input.
 */
export function useDraftValue<T>(value: T, commit: (next: T) => void) {
  const [draft, setDraft] = useState<{ value: T } | null>(null)
  const pending = useRef<Pending<T> | null>(null)

  function flush() {
    const p = pending.current
    if (!p) return
    clearTimeout(p.timer)
    pending.current = null
    p.commit(p.value)
    setDraft(null)
  }

  function change(next: T) {
    if (pending.current) clearTimeout(pending.current.timer)
    setDraft({ value: next })
    pending.current = { value: next, commit, timer: setTimeout(flush, COMMIT_DELAY_MS) }
  }

  // Keep an edit still waiting when the field goes away (another node selected, effect removed).
  useEffect(() => {
    const ref = pending
    return () => {
      const p = ref.current
      if (!p) return
      clearTimeout(p.timer)
      p.commit(p.value)
    }
  }, [])

  return { value: draft ? draft.value : value, change, flush }
}
