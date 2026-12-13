# Roadmap: later features

Ideas agreed for later, so they are not lost. Not scheduled.

## Paid features

- **Remove the "via Mr. PR" signature.** Every comment Mr. PR posts (replies,
  requests for changes, nudges, review comments) ends with `*— via Mr. PR*`. A
  setting to turn it off, for paying users.
- **Team digest.** What's waiting on whom, posted to Slack or Teams every
  morning. Needs a backend.
- **Rules for agent-written MRs.** Label what agents wrote; e.g. require a second
  human reviewer above 500 lines, fold agent dependency bumps, rank agent MRs
  below human ones.
- **Every account, one inbox.** gitlab.com, a work instance and a client's,
  sorted together (partly there: several hosts already work).

## Product

- **Projects synced across devices.** Projects live in one browser today
  (with JSON export/import); an account backend would sync them.
- **Ranking polish.** Review-time estimates tuned per person, risky-path lists
  per repository, a daily review budget.
- **Giant MRs.** Every file of a 300-file MR, grouped by folder, generated and
  lock files folded.
- **GitHub.** Second target, after the review view. See below.
- **Native "request changes" state** where GitLab exposes it (newer than
  17.7), in addition to the tagged comment.

## GitHub

Reading pull requests from the browser works: api.github.com answers
cross-origin requests that carry a token. Getting the token is the hard part.

- **Sign-in needs a server step.** GitHub swaps the sign-in code for a token
  only with the app's client secret, and its sign-in endpoints
  (`github.com/login/oauth/access_token`, and the device flow's
  `github.com/login/device/code`) send no CORS headers, so a page cannot call
  them. One small function does the swap: it holds the secret, returns the
  token to the browser and stores nothing. A Vercel function next to the site
  is enough. Check first whether GitHub's PKCE support has dropped the secret
  or added CORS; if it has, no function is needed.
- **Bring your own sign-in server.** For people who do not want the token to
  pass through mrpr.dev: they create their own GitHub OAuth app and run the
  same function themselves, then paste its address in Settings.
  - A "Deploy" button for Vercel or Cloudflare Workers, with the client ID and
    secret as environment variables. Free tiers cover it.
  - Or a local helper (`npx mrpr-github`) on `localhost`, for one machine.
  - Mr. PR then sends the code to that address instead of its own.
- **No server at all.** Paste a fine-grained token, read-only on chosen
  repositories. Works today with no backend, but the landing page promises
  sign-in without tokens, so it would be an advanced option in Settings.
- **What changes on the site.** The privacy page says "no database and no
  backend"; it would say the sign-in step keeps nothing.
