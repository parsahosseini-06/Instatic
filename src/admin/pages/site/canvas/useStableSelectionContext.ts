import { useLayoutEffect, useRef, useState } from 'react'
import type { CanvasSelectionContextValue } from './CanvasContexts'

/**
 * The canvas selection context with fixed wrappers that call the latest
 * handlers. The handlers close over values that change on every page edit;
 * a new context value would re-render every NodeRenderer in every frame.
 */
export function useStableSelectionContext(handlers: CanvasSelectionContextValue): CanvasSelectionContextValue {
  const latest = useRef(handlers)
  useLayoutEffect(() => {
    latest.current = handlers
  })
  const [value] = useState<CanvasSelectionContextValue>(() => ({
    onNodeClick: (...args) => latest.current.onNodeClick(...args),
    onNodeHover: (...args) => latest.current.onNodeHover(...args),
    onNodeContextMenu: (...args) => latest.current.onNodeContextMenu(...args),
    onNodeDoubleClick: (...args) => latest.current.onNodeDoubleClick(...args),
  }))
  return value
}
