import type { Ref } from 'react'

import { SidebarHead } from './Sidebar'
import { SidebarResizer } from './SidebarResizer'

/**
 * The left column on Changes: the list's place, width and top line, with the
 * MR's files where the list was. The review puts its file tree in the slot.
 */
export function TreeColumn({
  slotRef,
  needsYou,
  updatedAt,
  refreshing,
  onRefresh,
  width,
  onResize,
  onResizeEnd,
}: {
  slotRef: Ref<HTMLDivElement>
  needsYou: number
  updatedAt: number
  refreshing: boolean
  onRefresh: () => void
  width: number
  onResize: (width: number) => void
  onResizeEnd: (width: number) => void
}) {
  return (
    <div className="sb sb-tree">
      <SidebarHead needsYou={needsYou} updatedAt={updatedAt} refreshing={refreshing} onRefresh={onRefresh} />
      <div ref={slotRef} className="sb-tree-slot" />
      <SidebarResizer width={width} onResize={onResize} onResizeEnd={onResizeEnd} />
    </div>
  )
}
