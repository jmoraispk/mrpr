import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import './styles/tokens.css'
import './queue/queue.css'
import './queue/mr/mr.css'
import './queue/sidebar/sidebar.css'
import './index.css'
import { createLocalStore } from './platform/localStore'
import { createSitePlatform } from './platform/site'
import { installPlatform } from './platform/platform'
import { siteConfig } from './site/config'
import { loadCustomHosts, adoptSite } from './site/servers'
import { finishSignInIfReturning } from './site/returning'
import { SiteApp } from './site/SiteApp'
import { FetchBar } from './site/FetchBar'
import { requestLog, requestStats } from './gitlab/requestMeter'

const config = siteConfig()
const store = createLocalStore()

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // The client already waited out a 429 twice; asking once more only adds to the load.
      retry: (failures, error) => failures < 1 && (error as { status?: number }).status !== 429,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  },
})

// For measuring from the console: mrprRequests() or mrprRequests(1) for the last minute;
// mrprLog() copies every request of the last ten minutes, one per line, to paste in a report.
Object.assign(window, {
  mrprRequests: (minutes?: number) => requestStats(minutes),
  mrprLog: () => {
    const log = requestLog()
    void navigator.clipboard?.writeText(log).then(
      () => console.info('mrpr: request log copied to the clipboard'),
      () => console.info('mrpr: could not copy; select the text below instead'),
    )
    return log
  },
})


async function start(): Promise<void> {
  // Servers set up in this browser join the ones built in; never override a
  // built-in id, which the operator may rotate.
  const builtIn = new Set(config.hosts.map((site) => site.host))
  for (const site of await loadCustomHosts(store)) {
    if (!builtIn.has(site.host)) adoptSite(config, site)
  }
  installPlatform(createSitePlatform(config, store))
  const { notice, closing } = await finishSignInIfReturning(new URL(window.location.href), config)
  // Going away (a posting window, or back to GitLab): render nothing, poll nothing.
  if (closing) return
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <FetchBar />
        <SiteApp config={config} notice={notice} />
      </QueryClientProvider>
    </StrictMode>,
  )
}

void start()
