import { useMutation, useQueryClient } from '@tanstack/react-query'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize from 'rehype-sanitize'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'

import type { Discussion, DiscussionNote } from '../api/types'
import { shortTime } from '../hub/relativeTime'
import { useTransport } from '../transport/context'
import { discussionsQueryKey } from './discussionCache'
import { ReplyBox } from './ReplyBox'
import { ReviewerMark } from './ReviewerMark'

const remarkPlugins = [remarkGfm]
const rehypePlugins = [rehypeRaw, rehypeSanitize]

interface DiscussionThreadProps {
  discussion: Discussion
  rangeLabel?: string
  /** Called after a reply or resolve settles, for views that show the thread from other data. */
  onChanged?: () => void
  /** 'chat': bubbles, the opener left and everyone else right (the MR page's Activity). */
  variant?: 'default' | 'chat'
  /** Start with the reply box focused (a reply asked for from the MR header). */
  autoFocusReply?: boolean
  /** A chat thread standing alone (in the code): a slim line with its range and state. */
  heading?: boolean
}

/** Taller than this, a chat bubble folds to it with Show more. */
const FOLD_PX = 260

/** A note's text; in Activity a long one (a bot's report, say) folds until opened. */
function NoteBody({ body, fold }: { body: string; fold: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [tall, setTall] = useState(false)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (fold && ref.current) setTall(ref.current.scrollHeight > FOLD_PX + 40)
  }, [body, fold])
  const clipped = tall && !open
  return (
    <>
      <div
        ref={ref}
        className={`note-markdown${fold ? ' chat-bubble' : ''}${clipped ? ' is-clipped' : ''}`}
        style={clipped ? { maxHeight: FOLD_PX } : undefined}
      >
        <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins}>
          {body}
        </ReactMarkdown>
      </div>
      {tall ? (
        <button type="button" className="note-fold" onClick={() => setOpen((value) => !value)}>
          {open ? 'Show less' : 'Show more'}
        </button>
      ) : null}
    </>
  )
}

function updateCachedDiscussion(
  discussions: Discussion[] | undefined,
  discussionId: string,
  update: (discussion: Discussion) => Discussion,
): Discussion[] | undefined {
  return discussions?.map((discussion) =>
    discussion.id === discussionId ? update(discussion) : discussion,
  )
}

export function DiscussionThread({
  discussion,
  rangeLabel,
  onChanged,
  variant = 'default',
  autoFocusReply = false,
  heading = false,
}: DiscussionThreadProps) {
  const chat = variant === 'chat'
  const queryClient = useQueryClient()
  const transport = useTransport()
  const queryKey = discussionsQueryKey(transport.targetKey)
  const [current, setCurrent] = useState(discussion)
  const [draft, setDraft] = useState('')
  // In Activity the reply box stays a button until asked for; a draft keeps it open.
  const [replyOpened, setReplyOpened] = useState(false)
  const replyOpen = !chat || replyOpened || autoFocusReply || Boolean(draft)

  useEffect(() => setCurrent(discussion), [discussion])

  const reply = useMutation({
    mutationFn: (body: string) =>
      transport.replyToDiscussion(current.id, body),
    onMutate: async (body) => {
      await queryClient.cancelQueries({ queryKey })
      const snapshot = queryClient.getQueryData<Discussion[]>(queryKey)
      const previous = current
      const optimisticNote: DiscussionNote = {
        id: `optimistic-${Date.now()}`,
        body,
        author: { name: 'You', username: 'you' },
      }
      const update = (value: Discussion): Discussion => ({
        ...value,
        notes: [...value.notes, optimisticNote],
      })
      setCurrent(update)
      queryClient.setQueryData<Discussion[]>(queryKey, (values) =>
        updateCachedDiscussion(values, current.id, update),
      )
      return { snapshot, previous, optimisticId: optimisticNote.id }
    },
    onError: (_error, _body, context) => {
      if (context) {
        setCurrent(context.previous)
        queryClient.setQueryData(queryKey, context.snapshot)
      }
    },
    onSuccess: (note, _body, context) => {
      const replaceOptimistic = (value: Discussion): Discussion => ({
        ...value,
        notes: value.notes.map((existing) =>
          existing.id === context.optimisticId ? note : existing,
        ),
      })
      setCurrent(replaceOptimistic)
      queryClient.setQueryData<Discussion[]>(queryKey, (values) =>
        updateCachedDiscussion(values, current.id, replaceOptimistic),
      )
      setDraft('')
    },
    onSettled: () => {
      onChanged?.()
      return queryClient.invalidateQueries({ queryKey })
    },
  })

  const resolvableNote = current.notes.find((note) => note.resolvable)
  const isResolved = Boolean(resolvableNote?.resolved)
  const resolution = useMutation({
    mutationFn: (resolved: boolean) =>
      transport.setResolved(current.id, resolved),
    onMutate: async (resolved) => {
      await queryClient.cancelQueries({ queryKey })
      const snapshot = queryClient.getQueryData<Discussion[]>(queryKey)
      const previous = current
      const update = (value: Discussion): Discussion => ({
        ...value,
        notes: value.notes.map((note) =>
          note.resolvable ? { ...note, resolved } : note,
        ),
      })
      setCurrent(update)
      queryClient.setQueryData<Discussion[]>(queryKey, (values) =>
        updateCachedDiscussion(values, current.id, update),
      )
      return { snapshot, previous }
    },
    onError: (_error, _resolved, context) => {
      if (context) {
        setCurrent(context.previous)
        queryClient.setQueryData(queryKey, context.snapshot)
      }
    },
    onSettled: () => {
      onChanged?.()
      return queryClient.invalidateQueries({ queryKey })
    },
  })

  function submitReply(event?: FormEvent) {
    event?.preventDefault()
    const body = draft.trim()
    if (body && !reply.isPending) reply.mutate(body)
  }

  const opener = current.notes[0]?.author?.username
  return (
    <article
      className={`discussion-thread${chat ? ' is-chat' : ''}`}
      data-discussion-id={current.id}
      tabIndex={-1}
    >
      {/* Open is the usual state and Resolve already says it, so the strip shows only for a range or a resolved thread. */}
      {chat && heading && (rangeLabel || (resolvableNote && isResolved)) ? (
        <header className="thread-heading is-slim">
          {rangeLabel ? <span className="discussion-range-label">{rangeLabel}</span> : null}
          {resolvableNote ? (
            <span className={`resolution-state ${isResolved ? 'is-resolved' : ''}`}>
              {isResolved ? 'Resolved' : 'Open'}
            </span>
          ) : null}
        </header>
      ) : null}
      {chat ? null : (
        // In Activity the line above the thread says where it is and whether it is open.
        <header className="thread-heading">
          <span className="thread-author">
            {current.notes[0]?.author?.name ?? 'GitLab reviewer'}
          </span>
          {rangeLabel ? (
            <span className="discussion-range-label">{rangeLabel}</span>
          ) : null}
          {resolvableNote ? (
            <span
              className={`resolution-state ${isResolved ? 'is-resolved' : ''}`}
            >
              {isResolved ? 'Resolved' : 'Open'}
            </span>
          ) : null}
        </header>
      )}

      <div className="thread-notes">
        {current.notes.map((note) =>
          chat ? (
            <div
              className={`thread-note chat-note ${
                note.author?.username === opener ? 'is-opener' : 'is-reply'
              }`}
              key={note.id}
            >
              <ReviewerMark author={note.author} />
              <div className="chat-body">
                <p className="chat-meta">
                  <strong>{note.author?.name ?? 'Reviewer'}</strong>
                  {note.created_at ? (
                    <>
                      {' · '}
                      <time dateTime={note.created_at}>
                        {shortTime(note.created_at)}
                      </time>
                    </>
                  ) : null}
                </p>
                <NoteBody body={note.body} fold />
              </div>
            </div>
          ) : (
            <div className="thread-note" key={note.id}>
              <ReviewerMark author={note.author} />
              <div>
                {note !== current.notes[0] ? (
                  <strong>{note.author?.name ?? 'Reviewer'}</strong>
                ) : null}
                <div className="note-markdown">
                  <ReactMarkdown
                    remarkPlugins={remarkPlugins}
                    rehypePlugins={rehypePlugins}
                  >
                    {note.body}
                  </ReactMarkdown>
                </div>
              </div>
            </div>
          ),
        )}
      </div>

      {replyOpen ? null : (
        <div className="thread-actions is-folded">
          <button
            type="button"
            className="reply-open"
            onClick={() => setReplyOpened(true)}
          >
            Reply…
          </button>
          {resolvableNote ? (
            <button
              type="button"
              disabled={resolution.isPending}
              onClick={() => resolution.mutate(!isResolved)}
            >
              {isResolved ? 'Unresolve' : 'Resolve'}
            </button>
          ) : null}
        </div>
      )}
      <form
        className="reply-form"
        onSubmit={submitReply}
        // The folded row above has the actions; the form's own CSS would show it through hidden.
        style={replyOpen ? undefined : { display: 'none' }}
      >
        {replyOpen ? (
          <ReplyBox
            label="Reply"
            value={draft}
            onChange={setDraft}
            onSubmit={() => submitReply()}
            autoFocus={autoFocusReply || replyOpened}
          />
        ) : null}
        <div className="thread-actions">
          {chat && replyOpened && !draft ? (
            <button type="button" onClick={() => setReplyOpened(false)}>
              Cancel
            </button>
          ) : null}
          {resolvableNote ? (
            <button
              type="button"
              disabled={resolution.isPending}
              onClick={() => resolution.mutate(!isResolved)}
            >
              {isResolved ? 'Unresolve' : 'Resolve'}
            </button>
          ) : null}
          <button
            className="primary-action"
            type="submit"
            disabled={!draft.trim() || reply.isPending}
          >
            Reply
          </button>
        </div>
      </form>
      {reply.error || resolution.error ? (
        <p className="mutation-error" role="alert">
          {(reply.error ?? resolution.error)?.message}
        </p>
      ) : null}
    </article>
  )
}
