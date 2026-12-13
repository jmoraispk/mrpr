import type { GitLabClient } from './client'
import { GitLabError } from './errors'

/** Past this, a file is shown as its diff only: the whole of it would be slow to lay out. */
export const MAX_FILE_BYTES = 2_000_000

/**
 * One file as it was at one commit, as text. Binary files and very large ones
 * are refused with a code the page can explain.
 */
export async function getFileAt(
  client: GitLabClient,
  project: string,
  path: string,
  ref: string,
  signal?: AbortSignal,
): Promise<string> {
  const text = await client.requestText(
    `/projects/${encodeURIComponent(project)}/repository/files/${encodeURIComponent(path)}/raw`,
    { params: { ref }, signal },
  )
  if (text.length > MAX_FILE_BYTES) {
    throw new GitLabError(413, 'This file is too large to show whole', 'file_too_large')
  }
  if (text.includes('\u0000')) {
    throw new GitLabError(415, 'This file is binary', 'file_binary')
  }
  return text
}
