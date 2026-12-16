import { enterWebLibrary, reportWebError } from './ts/web/session'
import { installBrowserFetch } from './ts/web/requests'
import { registerOffline } from './ts/web/offline'

async function start() {
    installBrowserFetch()
    void registerOffline()
    await enterWebLibrary()
    await import('./main')
}
void start().catch(reportWebError)
