import { createContext, useContext } from 'react'

/**
 * Where the review puts its file tree: the queue's left column, which holds the
 * MR list on Overview and the files on Changes. Null: the review keeps its own rail.
 */
export const RailSlot = createContext<HTMLElement | null>(null)

export const useRailSlot = () => useContext(RailSlot)
