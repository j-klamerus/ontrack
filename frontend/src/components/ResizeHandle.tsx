/** Accessible pointer- and keyboard-driven resize separator for split layouts. */
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

type ResizeHandleProps = {
  className: string
  label: string
  controls: string
  orientation?: 'vertical' | 'horizontal'
  size: number
  minSize: number
  maxSize: number
  onSizeChange: (size: number) => void
}

/** Clamp resize input and report rounded pixel sizes through the caller's callback. */
function ResizeHandle({
  className,
  label,
  controls,
  orientation = 'vertical',
  size,
  minSize,
  maxSize,
  onSizeChange
}: ResizeHandleProps) {
  const dragRef = useRef<{ pointerId: number; startPosition: number; startSize: number } | null>(null)
  const [dragging, setDragging] = useState(false)

  /** Clamp and round the requested size before notifying the parent. */
  const changeSize = (nextSize: number) => {
    onSizeChange(Math.round(Math.max(minSize, Math.min(nextSize, maxSize))))
  }

  /** Capture the primary pointer and save the drag's starting coordinate and size. */
  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || dragRef.current) return
    event.preventDefault()
    event.currentTarget.focus()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      pointerId: event.pointerId,
      startPosition: orientation === 'vertical' ? event.clientX : event.clientY,
      startSize: size
    }
    setDragging(true)
  }

  /** Apply pointer movement only for the pointer that began the active drag. */
  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (drag?.pointerId === event.pointerId) {
      const position = orientation === 'vertical' ? event.clientX : event.clientY
      changeSize(drag.startSize + position - drag.startPosition)
    }
  }

  /** Release drag state for the matching pointer on up, cancel, or lost capture. */
  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragging(false)
  }

  /** Support 20-pixel arrow-key steps and Home/End bounds on the active axis. */
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let nextSize: number
    if (orientation === 'vertical') {
      switch (event.key) {
        case 'ArrowLeft': nextSize = size - 20; break
        case 'ArrowRight': nextSize = size + 20; break
        case 'Home': nextSize = minSize; break
        case 'End': nextSize = maxSize; break
        default: return
      }
    } else {
      switch (event.key) {
        case 'ArrowUp': nextSize = size - 20; break
        case 'ArrowDown': nextSize = size + 20; break
        case 'Home': nextSize = minSize; break
        case 'End': nextSize = maxSize; break
        default: return
      }
    }
    event.preventDefault()
    changeSize(nextSize)
  }

  return (
    <div
      className={`${className}${dragging ? ' is-dragging' : ''}`}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={orientation}
      aria-controls={controls}
      aria-valuemin={minSize}
      aria-valuemax={maxSize}
      aria-valuenow={Math.round(size)}
      aria-valuetext={`${Math.round(size)} pixels ${orientation === 'vertical' ? 'wide' : 'high'}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onKeyDown={handleKeyDown}
    />
  )
}

export default ResizeHandle
