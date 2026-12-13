/** Anyone who wrote a note, as far as telling bots from people goes. */
export interface Writer {
  username: string
  name?: string
  /** GitLab's own flag: project and group tokens, service accounts. */
  bot?: boolean | null
}

/**
 * AI reviewers and bots that post from ordinary accounts, which GitLab does
 * not flag: matched on the start of the username or the display name.
 */
const KNOWN = [
  'coderabbit',
  'greptile',
  'copilot',
  'sourcery',
  'codium',
  'qodo',
  'sonarqube',
  'sonarcloud',
  'renovate',
  'dependabot',
  'gitlab-duo',
  'duo-code-review',
]

/** A username that says it is a bot: `foo-bot`, `foo_bot`, `foo.bot`, `foo[bot]`, `bot`. */
const BOT_NAME = /(^|[-_.])bot$|\[bot\]$/i

/** Bots and AI reviewers, so Activity can show only what people wrote. */
export function isBot(writer: Writer | null | undefined): boolean {
  if (!writer) return false
  if (writer.bot) return true
  const username = writer.username.toLowerCase()
  const name = writer.name?.trim().toLowerCase().replace(/\s+/g, '-') ?? ''
  if (BOT_NAME.test(username)) return true
  return KNOWN.some((known) => username.startsWith(known) || name.startsWith(known))
}
