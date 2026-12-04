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

  const changeSize = (nextSize: number) => {
    onSizeChange(Math.round(Math.max(minSize, Math.min(nextSize, maxSize))))
  }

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

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (drag?.pointerId === event.pointerId) {
      const position = orientation === 'vertical' ? event.clientX : event.clientY
      changeSize(drag.startSize + position - drag.startPosition)
    }
  }

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragging(false)
  }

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
