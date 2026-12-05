/** Resizable desktop split between the Inbox list and selected-message detail. */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import ResizeHandle from '../../components/ResizeHandle'

const minimumListWidth = 240
const minimumDetailWidth = 160
const dividerSpace = 24

type InboxSplitProps = {
  list: ReactNode
  detail: ReactNode
}

/** Measure available width and constrain the list pane while preserving detail space. */
function InboxSplit({ list, detail }: InboxSplitProps) {
  const shellRef = useRef<HTMLDivElement>(null)
  const [shellWidth, setShellWidth] = useState(0)
  const [listWidth, setListWidth] = useState(420)

  useEffect(() => {
    const shell = shellRef.current
    if (!shell) return
    const observer = new ResizeObserver(() => setShellWidth(shell.clientWidth))
    observer.observe(shell)
    setShellWidth(shell.clientWidth)
    return () => observer.disconnect()
  }, [])

  const maximumListWidth = shellWidth
    ? Math.max(minimumListWidth, shellWidth - dividerSpace - minimumDetailWidth)
    : Math.max(minimumListWidth, listWidth)
  const displayedWidth = shellWidth
    ? Math.max(minimumListWidth, Math.min(listWidth, maximumListWidth))
    : listWidth
  const style: CSSProperties & { '--inbox-list-width': string } = {
    '--inbox-list-width': `${displayedWidth}px`
  }

  return (
    <div className="inbox-shell" ref={shellRef} style={style}>
      {list}
      <ResizeHandle
        className="inbox-resize-handle"
        label="Resize inbox list"
        controls="inbox-message-list"
        size={displayedWidth}
        minSize={minimumListWidth}
        maxSize={maximumListWidth}
        onSizeChange={setListWidth}
      />
      {detail}
    </div>
  )
}

export default InboxSplit
