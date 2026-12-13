import { expect, test } from 'vitest'

import { isBot } from './bots'

test('bots and AI reviewers, flagged or not', () => {
  for (const writer of [
    { username: 'project_12_bot_3f2a', bot: true },
    { username: 'coderabbitai', name: 'CodeRabbit' },
    { username: 'greptile-apps', name: 'Greptile' },
    { username: 'review-bot' },
    { username: 'ci_bot' },
    { username: 'renovate[bot]' },
    { username: 'svc-1', name: 'GitLab Duo' },
  ]) {
    expect(isBot(writer), writer.username).toBe(true)
  }
})

test('people, including names that merely contain "bot"', () => {
  for (const writer of [
    { username: 'ana', name: 'Ana Silva' },
    { username: 'abbot', name: 'Abbot' },
    { username: 'botelho', name: 'Rui Botelho' },
    { username: 'robot-fan', name: 'Marta' },
  ]) {
    expect(isBot(writer), writer.username).toBe(false)
  }
  expect(isBot(null)).toBe(false)
})
