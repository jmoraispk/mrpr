import { useEffect, useRef } from 'react'

export interface QueueKeyHandlers {
  move(delta: 1 | -1): void
  open(): void
  approve(): void
  reply(): void
  /** c: a comment on the MR. */
  comment(): void
  /** x: a comment that requests changes. */
  changes(): void
  nudge(): void
  snooze(): void
  /** e: mark done, or back to To do. */
  done(): void
  /** D: the code since your last review. */
  diffSince(): void
  /** d: Overview to Changes, and back. */
  diffs(): void
  /** o: the MR on GitLab, in a new tab. */
  gitlab(): void
  /** /: the search box. */
  search(): void
  /** b or Ctrl+B: hide or show the sidebar. */
  sidebar(): void
  help(): void
  /** Escape: close the help, else leave full screen, else close the MR. */
  close(): void
  /** f: full screen on or off. */
  full(): void
}

/** Typing in a field, or pressing Enter or Space on a control, is never a shortcut. */
export function belongsToTarget(event: KeyboardEvent): boolean {
  const element = event.target as HTMLElement | null
  if (!element?.tagName) return false
  if (
    element.tagName === 'INPUT' ||
    element.tagName === 'TEXTAREA' ||
    element.tagName === 'SELECT' ||
    element.isContentEditable ||
    // jsdom lacks isContentEditable; a rich reply box is a contenteditable element.
    Boolean(element.closest?.('[contenteditable="true"]'))
  ) {
    return true
  }
  return (
    (event.key === 'Enter' || event.key === ' ') &&
    (element.tagName === 'A' || element.tagName === 'BUTTON' || element.tagName === 'SUMMARY')
  )
}

/** The queue's keyboard: one key per action, and Ctrl+B as in editors. */
export function useQueueKeys(handlers: QueueKeyHandlers, enabled = true): void {
  const latest = useRef({ handlers, enabled })
  useEffect(() => {
    latest.current = { handlers, enabled }
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!latest.current.enabled || belongsToTarget(event)) return
      // A site dialog (welcome, posting rights) has the keyboard.
      if (document.querySelector('dialog.q-modal[open]')) return
      const h = latest.current.handlers
      // The one shortcut with a modifier.
      if (
        event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'b'
      ) {
        event.preventDefault()
        h.sidebar()
        return
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const actions: Record<string, () => void> = {
        j: () => h.move(1),
        k: () => h.move(-1),
        Enter: () => h.open(),
        o: () => h.gitlab(),
        a: () => h.approve(),
        r: () => h.reply(),
        c: () => h.comment(),
        x: () => h.changes(),
        n: () => h.nudge(),
        s: () => h.snooze(),
        e: () => h.done(),
        d: () => h.diffs(),
        D: () => h.diffSince(),
        '/': () => h.search(),
        b: () => h.sidebar(),
        h: () => h.help(),
        '?': () => h.help(),
        Escape: () => h.close(),
        f: () => h.full(),
      }
      const action = actions[event.key]
      if (!action) return
      event.preventDefault()
      action()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
