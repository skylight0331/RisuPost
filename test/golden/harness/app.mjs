// Opens the app for one golden file and loads page-lib.js into it.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startSession, firstRun, dismiss, sleep } from './session.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PAGE_LIB = fs.readFileSync(path.join(HERE, 'page-lib.js'), 'utf-8')

export async function openApp(name, opts = {}) {
    const s = await startSession({ name, ...opts })
    try {
        s.password = await firstRun(s)
        await s.page.evaluate(PAGE_LIB)
        await s.page.waitForFunction(() => !!globalThis.__G, null, { timeout: 30000 })
    } catch (e) {
        await s.close()
        throw e
    }
    /** Run fn(__G, arg) in the page. */
    s.G = (fn, arg) => s.page.evaluate(`(${fn.toString()})(globalThis.__G, ${JSON.stringify(arg ?? null)})`)
    s.dismiss = () => dismiss(s.page)
    return s
}
export { sleep }
export const snapPath = (group, name) => path.join(HERE, '..', 'snapshots', group, name.replace(/[^\w.가-힣-]/g, '_') + '.json')
export const pretty = (v) => JSON.stringify(v, null, 2) + '\n'
