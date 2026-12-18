import type { MrOverview } from '../gitlab/mrOverview'
import type { QueueRow } from './model'

/**
 * Whether your approval stands. GitLab's list of approvers decides: a reviewer's
 * review state can read "unreviewed" again (after new commits) while the
 * approval still counts. Without the MR's overview, the list row's reviewer
 * state is the best there is.
 */
export function youApproved(me: string, overview: MrOverview | undefined | null, row: QueueRow | null): boolean {
  if (!me) return false
  if (overview) return overview.approvedBy.some((approver) => approver.username === me)
  return Boolean(row?.mr?.reviewers.some((reviewer) => reviewer.username === me && reviewer.state === 'APPROVED'))
}
