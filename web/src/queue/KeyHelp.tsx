const KEYS: [string, string][] = [
  ['j / k', 'next / previous'],
  ['Enter', 'open the MR'],
  ['o', 'open the MR on GitLab'],
  ['a', 'approve'],
  ['r', 'reply'],
  ['c', 'comment'],
  ['x', 'comment that requests changes'],
  ['n', 'nudge'],
  ['e', 'mark done (back when it changes)'],
  ['s', 'snooze (until you unsnooze)'],
  ['d', 'Changes, and back to Overview'],
  ['D', 'since last review'],
  ['/', 'search'],
  ['b or Ctrl+B', 'hide or show the sidebar'],
  ['Esc', 'leave full screen, or close the MR'],
  ['f', 'full screen'],
  ['. / ,', 'next / previous change'],
  ['> / <', 'next / previous file'],
  ['t', 'top of the file'],
  ['h or ?', 'this help, and keys on the buttons'],
]

export function KeyHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null
  return (
    <div className="q-help" role="dialog" aria-label="Keyboard shortcuts">
      <dl>
        {KEYS.map(([key, what]) => (
          <div key={key}>
            <dt>
              <kbd>{key}</kbd>
            </dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
      <button type="button" onClick={onClose}>
        Close
      </button>
    </div>
  )
}
