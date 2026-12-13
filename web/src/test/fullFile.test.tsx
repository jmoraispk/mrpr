import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

import type { DiffFile } from '../api/types'
import { DiffFileSection } from '../review/DiffFileSection'
import { TransportProvider } from '../transport/context'
import type { MrprTransport } from '../transport/types'
import { createHttpTransport } from './httpTransport'

const OLD = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`)
const NEW = OLD.map((line, i) => (i === 14 ? 'changed 15' : line))

const FILE: DiffFile = {
  old_path: 'src/a.ts',
  new_path: 'src/a.ts',
  diff: [
    '@@ -12,7 +12,7 @@',
    ' line 12',
    ' line 13',
    ' line 14',
    '-line 15',
    '+changed 15',
    ' line 16',
    ' line 17',
    ' line 18',
  ].join('\n'),
  new_file: false,
  renamed_file: false,
  deleted_file: false,
  collapsed: false,
  too_large: false,
}

function renderSection(transport: MrprTransport, file = FILE) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <TransportProvider transport={transport}>
        <DiffFileSection
          file={file}
          mode="unified"
          theme="light"
          showComments={false}
          fullRefs={{ old: 'base', new: 'head' }}
        />
      </TransportProvider>
    </QueryClientProvider>,
  )
}

test('Full file reads the new file once, rebuilds the old one, and shows the lines around the change', async () => {
  const getFile = vi.fn(async (_path: string, ref: string) =>
    `${(ref === 'base' ? OLD : NEW).join('\n')}\n`,
  )
  renderSection({ ...createHttpTransport(), getFile })
  const line = (n: number) => document.querySelector(`[data-line-new-num="${n}"]`)
  expect(line(1)).toBeNull()

  await userEvent.click(screen.getByRole('button', { name: 'Full file' }))

  await waitFor(() => expect(line(1)).not.toBeNull())
  expect(line(30)).not.toBeNull()
  expect(getFile.mock.calls.map(([, ref]) => ref)).toEqual(['head'])

  await userEvent.click(screen.getByRole('button', { name: 'Changes only' }))
  await waitFor(() => expect(line(1)).toBeNull())
})

test('reads the old file too when the diff does not match the new one', async () => {
  const getFile = vi.fn(async (_path: string, ref: string) =>
    `${(ref === 'base' ? OLD : NEW.map((line) => `${line}!`)).join('\n')}\n`,
  )
  renderSection({ ...createHttpTransport(), getFile })
  await userEvent.click(screen.getByRole('button', { name: 'Full file' }))
  await screen.findByRole('button', { name: 'Changes only' })
  expect(getFile.mock.calls.map(([, ref]) => ref)).toEqual(['head', 'base'])
})

test('says why when the whole file cannot be read', async () => {
  const getFile = vi.fn(async () => {
    throw new Error('This file is binary')
  })
  renderSection({ ...createHttpTransport(), getFile })
  await userEvent.click(screen.getByRole('button', { name: 'Full file' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('This file is binary')
})

test('a new file has no Full file button: it is whole already', () => {
  renderSection({ ...createHttpTransport(), getFile: vi.fn() }, { ...FILE, new_file: true })
  expect(screen.queryByRole('button', { name: 'Full file' })).not.toBeInTheDocument()
})
