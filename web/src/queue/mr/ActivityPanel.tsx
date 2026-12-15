import { FILTER_KEYS, type FilterKey } from '../activity'
import { useActivityFilters } from '../activityFilters'
import type { Person } from '../activityPeople'
import { Face } from './Face'

const SHOW_LABELS: Record<FilterKey, string> = {
  unresolved: 'Unresolved threads',
  resolved: 'Resolved threads',
  commits: 'New commits',
  bots: 'Bot and AI comments',
  other: 'Other activity',
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** How Activity is ordered: threads new to you first, or plain time order. */
export type ActivitySort = 'new' | 'time'

const SORTS: [ActivitySort, string, string][] = [
  ['new', 'New first', 'Threads new since your last look first, then the rest in time order'],
  ['time', 'Time', 'Everything in time order'],
]

/** Beside the threads: how busy the MR is, who commented (click to see only theirs), and what Activity shows. */
export function ActivityPanel({
  author,
  stats,
  lookKey,
  person,
  onPerson,
  sort,
  onSort,
}: {
  /** Who opened the MR: named here, not in the header. */
  author: { name: string; username: string; avatarUrl?: string | null } | null
  stats: {
    comments: number
    unresolved: number
    people: Person[]
    bots: number
  }
  /** The MR's look key: Show choices are this MR's own until applied to all. */
  lookKey: string
  person: string | null
  onPerson: (username: string | null) => void
  sort: ActivitySort
  onSort: (sort: ActivitySort) => void
}) {
  const settings = useActivityFilters(lookKey)
  return (
    <aside className="mr-rail mr-activity-panel" aria-label="Activity panel">
      <p className="mr-stats">
        {count(stats.comments, 'comment')} · {stats.unresolved} unresolved ·{' '}
        {count(stats.people.length, 'person', 'people')}
      </p>
      <label className="mr-only-people">
        <input
          type="checkbox"
          checked={!settings.filters.bots}
          onChange={(event) => settings.setFilter('bots', !event.target.checked)}
        />
        <span>
          Only people
          <small>
            {stats.bots
              ? `hides ${count(stats.bots, 'comment')} from bots`
              : 'hides bots'}
          </small>
        </span>
      </label>
      {author ? (
        <section>
          <h3>Author</h3>
          <p className="mr-person mr-author">
            <Face name={author.name} avatarUrl={author.avatarUrl} />
            <span className="mr-person-name">{author.name}</span>
          </p>
        </section>
      ) : null}
      {stats.people.length ? (
        <section>
          <h3>People</h3>
          {stats.people.map((p) => (
            <button
              key={p.username}
              type="button"
              className="mr-person"
              aria-pressed={person === p.username}
              aria-label={`${count(p.count, 'comment')} from ${p.name}`}
              onClick={() => onPerson(person === p.username ? null : p.username)}
            >
              <Face name={p.name} avatarUrl={p.avatarUrl} />
              <span className="mr-person-name">{p.name}</span>
              <span className="mr-count">{p.count}</span>
            </button>
          ))}
        </section>
      ) : null}
      <section>
        <h3 id="mr-sort-heading">Sort</h3>
        <div className="mr-sort" role="radiogroup" aria-labelledby="mr-sort-heading">
          {SORTS.map(([value, label, title]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={sort === value}
              title={title}
              onClick={() => onSort(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>
      <section>
        <h3>Show</h3>
        {FILTER_KEYS.filter((key) => key !== 'bots').map((key) => (
          <label key={key} className="mr-show">
            <input
              type="checkbox"
              checked={settings.filters[key]}
              onChange={(event) => settings.setFilter(key, event.target.checked)}
            />
            {SHOW_LABELS[key]}
          </label>
        ))}
        {settings.differs ? (
          <button type="button" className="mr-apply" onClick={settings.applyToAll}>
            Apply to all MRs
          </button>
        ) : null}
      </section>
    </aside>
  )
}
