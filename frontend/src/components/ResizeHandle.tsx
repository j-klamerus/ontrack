import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

type ResizeHandleProps = {
  className: string
  label: string
  controls: string
  width: number
  minWidth: number
  maxWidth: number
  onWidthChange: (width: number) => void
}

function ResizeHandle({ className, label, controls, width, minWidth, maxWidth, onWidthChange }: ResizeHandleProps) {
  const dragRef = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null)
  const [dragging, setDragging] = useState(false)

  const changeWidth = (nextWidth: number) => {
    onWidthChange(Math.round(Math.max(minWidth, Math.min(nextWidth, maxWidth))))
  }

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || dragRef.current) return
    event.preventDefault()
    event.currentTarget.focus()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: width }
    setDragging(true)
  }

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (drag?.pointerId === event.pointerId) {
      changeWidth(drag.startWidth + event.clientX - drag.startX)
    }
  }

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragging(false)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let nextWidth: number
    switch (event.key) {
      case 'ArrowLeft': nextWidth = width - 20; break
      case 'ArrowRight': nextWidth = width + 20; break
      case 'Home': nextWidth = minWidth; break
      case 'End': nextWidth = maxWidth; break
      default: return
    }
    event.preventDefault()
    changeWidth(nextWidth)
  }

  return (
    <div
      className={`${className}${dragging ? ' is-dragging' : ''}`}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-controls={controls}
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      aria-valuenow={Math.round(width)}
      aria-valuetext={`${Math.round(width)} pixels wide`}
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
