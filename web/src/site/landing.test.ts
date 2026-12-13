import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'

// vitest runs from web/; jsdom gives import.meta.url a non-file scheme.
const html = readFileSync(resolve(process.cwd(), 'site/index.html'), 'utf8')
const page = new DOMParser().parseFromString(html, 'text/html')
const links = (name: RegExp) =>
  [...page.querySelectorAll('a')].filter((a) => name.test(a.textContent ?? ''))

test('every sign-in and connect button opens the app', () => {
  const entries = [...links(/^\s*Sign in\s*$/), ...links(/Connect GitLab/)]
  expect(entries.length).toBeGreaterThanOrEqual(4)
  for (const link of entries) expect(link.getAttribute('href')).toBe('app/')
})

test('the landing page runs only its own script file, never inline code', () => {
  // It shares the app's origin and tokens; the policy allows 'self' scripts only.
  const scripts = [...page.querySelectorAll('script')]
  expect(scripts.map((script) => script.getAttribute('src'))).toEqual(['/landing.js'])
  expect(scripts.every((script) => !script.textContent?.trim())).toBe(true)
})

test('the theme toggle and the features tour are there for the script to drive', () => {
  expect(page.getElementById('theme-toggle')).not.toBeNull()
  expect(page.getElementById('page')).not.toBeNull()
  expect(page.querySelector('.px-app .px-callout .px-bar')).not.toBeNull()
  const parts = [...page.querySelectorAll('.px-app [data-spot]')]
  expect(parts.map((part) => part.getAttribute('data-spot')).sort()).toEqual(['1', '2', '3', '4'])
  for (const part of parts) {
    expect(part.getAttribute('data-title')).toBeTruthy()
    expect(part.getAttribute('data-text')).toBeTruthy()
  }
})

test('no read-only promise, no promise of token sign-in, and the full API access is explained', () => {
  expect(html).not.toMatch(/read-only/i)
  expect(html).toMatch(/Why does Mr. PR ask GitLab for full API access\?/)
  expect(html).not.toMatch(/personal access token/i)
  expect(html).toMatch(/Sign in with your GitLab account\./)
})

test('the page asks for nothing and posts nowhere', () => {
  // Static, with no backend left to take a submission.
  expect(page.querySelectorAll('input, textarea, form')).toHaveLength(0)
  expect(html).not.toMatch(/waitlist/i)
  expect(html).not.toMatch(/\/api\/(waitlist|feedback|users|registry)/)
})

test('the repository is linked from the hero and the closing band', () => {
  const repo = [...page.querySelectorAll('a')]
    .filter((a) => a.getAttribute('href') === 'https://github.com/jmoraispk/mrpr')
    .map((a) => a.textContent)
  expect(repo).toEqual(['Read the source', 'Read the source'])
})

test('no link on the page goes nowhere', () => {
  for (const link of page.querySelectorAll('a[href^="#"]')) {
    const id = link.getAttribute('href')!.slice(1)
    expect(page.getElementById(id), `#${id}`).not.toBeNull()
  }
  const footer = [...page.querySelectorAll('footer a')].map((a) => [a.textContent, a.getAttribute('href')])
  expect(footer).toEqual([['Privacy', 'privacy/']])
})

test('the privacy page says what the server keeps, and runs no script', () => {
  const privacy = readFileSync(resolve(process.cwd(), 'site/privacy/index.html'), 'utf8')
  const doc = new DOMParser().parseFromString(privacy, 'text/html')
  expect(doc.querySelectorAll('script')).toHaveLength(0)
  expect(doc.title).toMatch(/^Privacy · Mr\. PR/)
  for (const fact of [/never reaches our servers/, /no database and no backend/, /sign-in application ID/]) {
    expect(privacy).toMatch(fact)
  }
  // Everything the old backend kept is gone, so the page must not still claim it.
  for (const gone of [/waitlist/i, /Feedback/, /numeric user ID/, /IP address/]) {
    expect(privacy).not.toMatch(gone)
  }
})

test('it is the Mr. PR page', () => {
  expect(page.title).toMatch(/^Mr\. PR/)
})
