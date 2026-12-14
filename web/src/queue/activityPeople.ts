import type { OverviewDiscussion } from '../gitlab/mrOverview'
import { isBot } from './bots'

/** Someone who commented on the MR, and how many times. */
export interface Person {
  username: string
  name: string
  avatarUrl: string | null
  count: number
}

/**
 * Comments, unresolved threads, who wrote how many (most first), and the
 * newest note. Bots, AI reviewers and system notes are not people: their
 * comments are counted apart, and a thread one of them opened is not counted
 * as unresolved.
 */
export function activityStats(discussions: OverviewDiscussion[]): {
  comments: number
  unresolved: number
  people: Person[]
  last: string | null
  bots: number
} {
  const counts = new Map<string, Person>()
  let comments = 0
  let unresolved = 0
  let bots = 0
  let last: string | null = null
  for (const discussion of discussions) {
    const opener = discussion.notes.find((note) => !note.system)
    if (discussion.resolvable && !discussion.resolved && !isBot(opener?.author)) unresolved += 1
    for (const note of discussion.notes) {
      if (!last || Date.parse(note.createdAt) > Date.parse(last)) last = note.createdAt
      if (note.system || !note.author) continue
      if (isBot(note.author)) {
        bots += 1
        continue
      }
      comments += 1
      const seen = counts.get(note.author.username) ?? {
        username: note.author.username,
        name: note.author.name,
        avatarUrl: note.author.avatarUrl,
        count: 0,
      }
      seen.count += 1
      counts.set(seen.username, seen)
    }
  }
  const people = [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  return { comments, unresolved, people, last, bots }
}
