<script lang="ts">
    // Asset manager: list/gallery of one character's or module's assets with
    // multi-select, bulk rename (with reference rewriting), removal, file
    // swap, duplicate cleanup, copy to another owner and ZIP export/import.
    // Opened by openAssetEditor (src/ts/assetEditor/open.ts) on top of
    // everything, so it fits the classic editor, the New UI panel tab and the
    // New UI "large view" alike.
    import { onMount, untrack } from 'svelte'
    import { SvelteSet } from 'svelte/reactivity'
    import {
        X, Search as SearchIcon, List as ListIcon, LayoutGrid, Pencil, Trash2, RefreshCw, Copy, Undo2,
        FileArchive, FileDown, FilePlus, Layers, Music, Film, File as FileIcon, CheckSquare, Square,
    } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { notifyError, notifySuccess } from 'src/ts/alert'
    import { selectFileByDom } from 'src/ts/util'
    import ShButton from 'src/lib/UI/GUI/ShButton.svelte'
    import ProgressBar from 'src/lib/UI/ProgressBar.svelte'
    import { startBackHandling, syncLayer } from 'src/lib/NewUI/nav.svelte'
    import { longPressRelease, selectionModifier } from 'src/lib/UI/Organize/longPress'
    import {
        applyRenameRule, defaultDuplicateRemovals, duplicateGroups, kindOfExt, nameKey, planRenames,
        renameMapFor, RenameRuleError, tupleExt, uniqueName, type AssetKind, type RenamePlanRow, type RenameRule,
    } from 'src/ts/assetEditor/names'
    import { appendOps, reinsertOps, removeOps, renameOps, type ListOp, type Tuple } from 'src/ts/assetEditor/listOps'
    import {
        applyOps, assetSize, assetSrc, copyTargets, followFileSwap, isAssetManifestConflict, isManifestOwner, loadAssets,
        namesOf, ownerName, readAssetBytes, revertReferences, rewriteReferences, scanReferences, storeAssetFile, totalRefs,
        type OwnerRef, type RefChangeRecord, type RefReport, type RewriteResult,
    } from 'src/ts/assetEditor/service.svelte'
    import { buildAssetZip, downloadBlob, EXPORT_WARN_BYTES, IMPORT_EXTS, importAssetZip } from 'src/ts/assetEditor/zip'

    interface Props {
        owner: OwnerRef
        onclose: () => void
    }
    let { owner, onclose }: Props = $props()

    const L = $derived(language.assetEditor)
    const isChar = $derived(owner.kind === 'character')

    let items = $state<Tuple[]>([])
    let loading = $state(true)
    let loadError = $state('')
    let title = $state('')

    let search = $state('')
    let kindFilter = $state<'all' | AssetKind>('all')
    let sortBy = $state<'added' | 'name'>('added')
    let view = $state<'list' | 'gallery'>('list')

    const selected = new SvelteSet<number>()
    let selectMode = $state(false)
    let anchorIndex = -1

    interface Busy { label: string; done: number; total: number }
    let busy = $state<Busy | null>(null)

    interface UndoEntry { label: string; ops: ListOp[]; record?: RefChangeRecord }
    let undo = $state<UndoEntry | null>(null)

    type ConflictMode = 'skip' | 'overwrite' | 'number'
    type RenameMode = 'single' | 'replace' | 'prefix' | 'suffix' | 'number'
    type Panel =
        | { kind: 'rename'; targets: number[]; mode: RenameMode; single: string; find: string; replace: string; regex: boolean; caseSensitive: boolean; prefix: string; suffix: string; base: string; start: number; pad: number; keepExt: boolean; fixRefs: boolean; step: 'edit' | 'review'; review: RewriteResult | null }
        | { kind: 'delete'; targets: number[]; report: RefReport | null; names: Set<string> }
        | { kind: 'dupes'; groups: number[][]; report: RefReport | null; removals: Set<number> }
        | { kind: 'copy'; targets: number[]; dest: number; conflict: ConflictMode }
        | { kind: 'import'; conflict: ConflictMode }
        | { kind: 'exportConfirm'; targets: number[]; bytes: number }
    let panel = $state<Panel | null>(null)

    // ── loading ─────────────────────────────────────────────────────────
    async function reload() {
        loading = true
        loadError = ''
        try {
            title = ownerName(owner)
            items = await loadAssets(owner)
        } catch (error) {
            loadError = String(error instanceof Error ? error.message : error)
        } finally {
            loading = false
        }
    }

    onMount(() => {
        void reload()
        const onKey = (e: KeyboardEvent) => {
            // An app dialog opened on top (an error, a confirm) gets the keys.
            if (document.querySelector('[data-dialog-content]')) return
            const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea, select')
            if (e.key === 'Escape') {
                // Handled here only: screens underneath (settings, side
                // panels) must not close on the same key.
                e.stopPropagation()
                e.preventDefault()
                if (busy) return
                if (panel) panel = null
                else if (selected.size > 0 && !typing) clearSelection()
                else onclose()
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !typing && !panel) {
                e.stopPropagation()
                e.preventDefault()
                selectAllVisible()
            }
        }
        document.addEventListener('keydown', onKey, true)
        // Android back / browser back: close the open panel first, then the editor.
        startBackHandling()
        const closeByBack = () => { if (busy) syncLayer('assetEditor', true, closeByBack); else onclose() }
        syncLayer('assetEditor', true, closeByBack)
        return () => {
            document.removeEventListener('keydown', onKey, true)
            syncLayer('assetEditor', false, () => {})
        }
    })
    $effect(() => { syncLayer('assetEditorPanel', !!panel, () => { panel = null }) })

    // ── rows ────────────────────────────────────────────────────────────
    interface Row { index: number; name: string; path: string; ext: string; kind: AssetKind }
    const allRows = $derived<Row[]>(items.map((t, index) => {
        const ext = tupleExt(t)
        return { index, name: t[0], path: t[1], ext, kind: kindOfExt(ext) }
    }))
    const rows = $derived.by(() => {
        const q = search.trim().toLocaleLowerCase()
        let r = allRows
        if (q) r = r.filter((x) => x.name.toLocaleLowerCase().includes(q))
        if (kindFilter !== 'all') r = r.filter((x) => x.kind === kindFilter)
        if (sortBy === 'name') r = [...r].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
        return r
    })

    // Selection is kept as list indices. Anything that reorders/removes
    // entries clears it.
    function clearSelection() {
        selected.clear()
        selectMode = false
        anchorIndex = -1
    }

    function selectAllVisible() {
        for (const r of rows) selected.add(r.index)
    }

    function toggle(index: number) {
        if (selected.has(index)) selected.delete(index)
        else selected.add(index)
        if (selected.size === 0) selectMode = false
    }

    function onItemClick(e: MouseEvent, row: Row) {
        const mod = selectionModifier(e)
        if (mod === 'range' && anchorIndex >= 0) {
            const a = rows.findIndex((r) => r.index === anchorIndex)
            const b = rows.findIndex((r) => r.index === row.index)
            if (a >= 0 && b >= 0) {
                for (let i = Math.min(a, b); i <= Math.max(a, b); i++) selected.add(rows[i].index)
                return
            }
        }
        if (mod === 'toggle' || selectMode) toggle(row.index)
        else {
            const only = selected.size === 1 && selected.has(row.index)
            selected.clear()
            if (!only) selected.add(row.index)
        }
        anchorIndex = row.index
    }

    function onCheck(e: MouseEvent, row: Row) {
        e.stopPropagation()
        selectMode = true
        if (e.shiftKey && anchorIndex >= 0) { onItemClick(e, row); return }
        toggle(row.index)
        anchorIndex = row.index
    }

    /** Selected list indices in display order, or the given row alone. */
    function targetsOf(row?: Row): number[] {
        if (row) return [row.index]
        const order = new Map(rows.map((r, i) => [r.index, i]))
        return [...selected].sort((a, b) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9) || a - b)
    }

    // ── virtual scroll ──────────────────────────────────────────────────
    let scrollTop = $state(0)
    let viewH = $state(600)
    let viewW = $state(800)
    let scroller = $state<HTMLDivElement | null>(null)
    const ROW_H = 56
    const GAP = 8
    const cols = $derived(view === 'gallery' ? Math.max(3, Math.floor((viewW - 16 + GAP) / (128 + GAP))) : 1)
    const tile = $derived(view === 'gallery' ? Math.floor((viewW - 16 - (cols - 1) * GAP) / cols) : 0)
    const lineH = $derived(view === 'gallery' ? tile + 26 + GAP : ROW_H)
    const lineCount = $derived(Math.ceil(rows.length / cols))
    const firstLine = $derived(Math.max(0, Math.floor(scrollTop / lineH) - 3))
    const lastLine = $derived(Math.min(lineCount, Math.ceil((scrollTop + viewH) / lineH) + 3))
    const visible = $derived.by(() => {
        const out: { row: Row; pos: number }[] = []
        for (let p = firstLine * cols; p < Math.min(rows.length, lastLine * cols); p++) out.push({ row: rows[p], pos: p })
        return out
    })

    $effect(() => {
        // New filter / view → back to the top.
        search; kindFilter; sortBy; view
        untrack(() => { if (scroller) scroller.scrollTop = 0; scrollTop = 0 })
    })

    // ── thumbnails & sizes (only for rendered items) ────────────────────
    function thumb(node: HTMLImageElement, path: string) {
        let current = path
        const load = (p: string) => assetSrc(p).then((url) => { if (current === p && url) node.src = url }).catch(() => {})
        void load(path)
        return {
            update(next: string) {
                if (next === current) return
                current = next
                node.removeAttribute('src')
                void load(next)
            },
        }
    }

    function formatBytes(n: number | null | undefined): string {
        if (n == null) return ''
        if (n < 1024) return `${n} B`
        if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
        if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`
        return `${(n / 1024 ** 3).toFixed(2)} GB`
    }

    function sizeOf(node: HTMLElement, path: string) {
        let current = path
        const load = (p: string) => assetSize(p).then((n) => { if (current === p) node.textContent = formatBytes(n) })
        void load(path)
        return { update(next: string) { if (next !== current) { current = next; node.textContent = ''; void load(next) } } }
    }

    function kindLabel(k: AssetKind) {
        return k === 'image' ? L.kindImage : k === 'audio' ? L.kindAudio : k === 'video' ? L.kindVideo : L.kindOther
    }

    // ── running jobs ────────────────────────────────────────────────────
    async function run<T>(label: string, fn: (progress: (done: number, total: number) => void) => Promise<T>): Promise<T | undefined> {
        busy = { label, done: 0, total: 0 }
        try {
            return await fn((done, total) => { if (busy) { busy.done = done; busy.total = total } })
        } catch (error) {
            if (isAssetManifestConflict(error)) {
                notifyError(L.conflictError)
                await reload()
                clearSelection()
                undo = null
            } else {
                notifyError(L.failed(String(error instanceof Error ? error.message : error)))
            }
            return undefined
        } finally {
            busy = null
        }
    }

    const refCtx = () => ({ allNames: namesOf(items) })

    // ── rename ──────────────────────────────────────────────────────────
    function openRename(row?: Row) {
        const targets = targetsOf(row)
        if (targets.length === 0) return
        const single = targets.length === 1
        panel = {
            kind: 'rename', targets, mode: single ? 'single' : 'replace', single: single ? items[targets[0]][0] : '',
            find: '', replace: '', regex: false, caseSensitive: false, prefix: '', suffix: '', base: '', start: 1, pad: 2,
            keepExt: true, fixRefs: true, step: 'edit', review: null,
        }
    }

    const renamePreview = $derived.by((): { rows: RenamePlanRow[]; error: string } => {
        if (panel?.kind !== 'rename') return { rows: [], error: '' }
        const p = panel
        let names: string[]
        try {
            if (p.mode === 'single') names = [p.single]
            else {
                const rule: RenameRule = p.mode === 'replace' ? { type: 'replace', find: p.find, replace: p.replace, regex: p.regex, caseSensitive: p.caseSensitive }
                    : p.mode === 'prefix' ? { type: 'prefix', text: p.prefix }
                    : p.mode === 'suffix' ? { type: 'suffix', text: p.suffix }
                    : { type: 'number', base: p.base, start: Number(p.start) || 0, pad: Number(p.pad) || 0 }
                names = applyRenameRule(p.targets.map((i) => ({ name: items[i][0], ext: tupleExt(items[i]) })), rule, { keepExt: p.keepExt })
            }
        } catch (error) {
            return { rows: [], error: error instanceof RenameRuleError ? L.ruleError(error.message) : String(error) }
        }
        return { rows: planRenames(items.map((t) => t[0]), new Map(p.targets.map((idx, k) => [idx, names[k]]))), error: '' }
    })
    const renameProblems = $derived(renamePreview.rows.filter((r) => r.problem).length)
    const renameChanges = $derived(renamePreview.rows.filter((r) => r.changed && !r.problem).length)

    async function renameNext() {
        if (panel?.kind !== 'rename') return
        const p = panel
        if (!p.fixRefs) { await renameApply(); return }
        const map = renameMapFor(items.map((t) => t[0]), renamePreview.rows)
        const review = await run(L.scanning, (progress) => rewriteReferences(owner, map, refCtx(), { chats: isChar, dryRun: true }, (x) => progress(x.done, x.total)))
        if (review && panel === p) { p.review = review; p.step = 'review' }
    }

    async function renameApply() {
        if (panel?.kind !== 'rename') return
        const p = panel
        const rows = renamePreview.rows.filter((r) => r.changed && !r.problem)
        if (rows.length === 0) return
        const allNames = items.map((t) => t[0])
        const map = p.fixRefs ? renameMapFor(allNames, renamePreview.rows) : new Map<string, string>()
        const ctx = refCtx()
        const renames = new Map(rows.map((r) => [r.index, r.newName]))
        const back = new Map(rows.map((r) => [r.index, r.oldName]))
        const chatIds = p.review ? new Set(p.review.record.chats.map((c) => c.chatId)) : undefined
        const done = await run(L.working, async (progress) => {
            items = await applyOps(owner, items, renameOps(renames))
            let result: RewriteResult | null = null
            if (map.size > 0) result = await rewriteReferences(owner, map, ctx, { chats: isChar, chatIds }, (x) => progress(x.done, x.total))
            return { result }
        })
        if (!done) return
        undo = { label: L.undoRename, ops: renameOps(back), record: done.result?.record }
        panel = null
        notifySuccess(L.renamed(rows.length), done.result && done.result.refs > 0 ? { description: L.renamedRefs(done.result.refs, done.result.chatCount) } : undefined)
        if (done.result?.failedChats.length) notifyError(L.failedChats(done.result.failedChats.length))
    }

    // ── delete ──────────────────────────────────────────────────────────
    async function openDelete(row?: Row) {
        const targets = targetsOf(row)
        if (targets.length === 0) return
        const removing = new Set(targets)
        // A name another remaining entry still carries keeps resolving.
        const kept = new Set(items.filter((_, i) => !removing.has(i)).map((t) => nameKey(t[0])))
        const names = new Set(targets.map((i) => nameKey(items[i][0])).filter((k) => !kept.has(k)))
        panel = { kind: 'delete', targets, report: null, names }
        const p = panel
        const report = await run(L.scanning, (progress) => scanReferences(owner, names, refCtx(), (x) => progress(x.done, x.total)))
        if (panel === p && report) p.report = report
        else if (!report && panel === p) panel = null
    }

    async function removeIndices(targets: number[]) {
        const removed = targets.map((index) => ({ index, item: [...items[index]] as Tuple }))
        // The panel indexes into the list: close it before the list shrinks.
        panel = null
        clearSelection()
        const done = await run(L.working, async () => { items = await applyOps(owner, items, removeOps(targets)); return true })
        if (!done) return
        undo = { label: L.undoDelete, ops: reinsertOps(removed) }
        notifySuccess(L.removed(targets.length), { description: L.deleteNote })
    }

    function refSummary(report: RefReport, names: Set<string>) {
        let total = 0
        for (const k of names) total += totalRefs(report, k)
        const cardRefs = [...names].reduce((n, k) => n + (report.card.get(k) ?? 0), 0)
        return { total, cardRefs, chats: report.chats.length }
    }

    function topNames(report: RefReport, names: Set<string>) {
        return [...names].map((k) => [k, totalRefs(report, k)] as const).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 12)
    }

    // ── duplicates ──────────────────────────────────────────────────────
    async function openDupes() {
        const groups = duplicateGroups(items)
        panel = { kind: 'dupes', groups, report: null, removals: new Set() }
        const p = panel
        if (groups.length === 0) return
        const names = new Set(groups.flat().map((i) => nameKey(items[i][0])))
        const report = await run(L.scanning, (progress) => scanReferences(owner, names, refCtx(), (x) => progress(x.done, x.total)))
        if (panel !== p) return
        p.report = report ?? null
        const refOf = (i: number) => report ? totalRefs(report, nameKey(items[i][0])) : 1
        p.removals = new Set(groups.flatMap((g) => defaultDuplicateRemovals(g, refOf)))
    }

    function toggleRemoval(p: Extract<Panel, { kind: 'dupes' }>, i: number) {
        const next = new Set(p.removals)
        if (next.has(i)) next.delete(i)
        else next.add(i)
        p.removals = next
    }

    // ── replace file ────────────────────────────────────────────────────
    async function replaceFile(row: Row) {
        const files = await selectFileByDom(IMPORT_EXTS, 'single')
        const file = files?.[0]
        if (!file) return
        const ext = (file.name.split('.').pop() ?? '').toLowerCase()
        const done = await run(L.working, async () => {
            const bytes = new Uint8Array(await file.arrayBuffer())
            const path = await storeAssetFile(bytes, ext)
            const old = items[row.index]
            const item: Tuple = [old[0], path, ext]
            items = await applyOps(owner, items, [{ type: 'replace', index: row.index, item }])
            followFileSwap(owner, old[1], path)
            return true
        })
        if (done) { undo = null; notifySuccess(L.replaced) }
    }

    // ── add / import with name conflicts ────────────────────────────────
    function conflictOps(current: readonly Tuple[], incoming: Tuple[], mode: ConflictMode) {
        const ops: ListOp[] = []
        const taken = namesOf(current)
        let added = 0, replaced = 0, skipped = 0
        const firstIndex = new Map<string, number>()
        current.forEach((t, i) => { const k = nameKey(t[0]); if (!firstIndex.has(k)) firstIndex.set(k, i) })
        for (const t of incoming) {
            const k = nameKey(t[0])
            if (taken.has(k)) {
                if (mode === 'skip') { skipped++; continue }
                if (mode === 'overwrite' && firstIndex.has(k)) { ops.push({ type: 'replace', index: firstIndex.get(k)!, item: [current[firstIndex.get(k)!][0], t[1], t[2]] }); replaced++; continue }
                const name = uniqueName(t[0], taken, t[2])
                ops.push(...appendOps([[name, t[1], t[2]]]))
                taken.add(nameKey(name))
                added++
                continue
            }
            ops.push(...appendOps([t]))
            taken.add(k)
            added++
        }
        return { ops, added, replaced, skipped }
    }

    async function addFiles() {
        const files = await selectFileByDom(IMPORT_EXTS, 'multiple')
        if (!files || files.length === 0) return
        const done = await run(L.working, async (progress) => {
            const incoming: Tuple[] = []
            for (const [i, f] of files.entries()) {
                const dot = f.name.lastIndexOf('.')
                const ext = dot > 0 ? f.name.slice(dot + 1).toLowerCase() : ''
                const name = dot > 0 ? f.name.slice(0, dot) : f.name
                const path = await storeAssetFile(new Uint8Array(await f.arrayBuffer()), ext)
                incoming.push([name, path, ext])
                progress(i + 1, files.length)
            }
            const plan = conflictOps(items, incoming, 'number')
            items = await applyOps(owner, items, plan.ops)
            return plan
        })
        if (done) { undo = null; notifySuccess(L.added(done.added)) }
    }

    async function importZip(conflict: ConflictMode) {
        const files = await selectFileByDom(['zip'], 'single')
        const file = files?.[0]
        if (!file) return
        const done = await run(L.importing, async (progress) => {
            const res = await importAssetZip(file, storeAssetFile, (p) => progress(p.bytes, p.total))
            const plan = conflictOps(items, res.entries.map((e) => [e.name, e.path, e.ext] as Tuple), conflict)
            items = await applyOps(owner, items, plan.ops)
            return { plan, skipped: res.skipped }
        })
        if (!done) return
        undo = null
        panel = null
        notifySuccess(L.imported(done.plan.added, done.plan.replaced, done.plan.skipped))
        if (done.skipped.length) notifyError(L.importSkipped(done.skipped.slice(0, 10).map((s) => s.file).join(', ') + (done.skipped.length > 10 ? ' …' : '')))
    }

    // ── copy ────────────────────────────────────────────────────────────
    const targetsList = $derived(panel?.kind === 'copy' ? copyTargets(owner) : [])

    async function copyApply(p: Extract<Panel, { kind: 'copy' }>) {
        const dest = targetsList[p.dest]
        if (!dest) return
        const incoming = p.targets.map((i) => [items[i][0], items[i][1], tupleExt(items[i])] as Tuple)
        const done = await run(L.working, async () => {
            const destItems = await loadAssets(dest.ref)
            const plan = conflictOps(destItems, incoming, p.conflict)
            await applyOps(dest.ref, destItems, plan.ops)
            return plan
        })
        if (!done) return
        panel = null
        notifySuccess(L.copied(done.added, done.replaced, done.skipped), { description: dest.name })
    }

    // ── export ──────────────────────────────────────────────────────────
    async function startExport() {
        const targets = selected.size > 0 ? targetsOf() : rows.map((r) => r.index)
        if (targets.length === 0) return
        const bytes = await run(L.exportEstimating, async (progress) => {
            let sum = 0, done = 0
            const paths = [...new Set(targets.map((i) => items[i][1]))]
            let next = 0
            await Promise.all(Array.from({ length: Math.min(8, paths.length) }, async () => {
                while (next < paths.length) {
                    const p = paths[next++]
                    sum += (await assetSize(p)) ?? 0
                    progress(++done, paths.length)
                }
            }))
            return sum
        })
        if (bytes === undefined) return
        if (bytes > EXPORT_WARN_BYTES) { panel = { kind: 'exportConfirm', targets, bytes }; return }
        await doExport(targets)
    }

    async function doExport(targets: number[]) {
        panel = null
        const tuples = targets.map((i) => items[i])
        const res = await run(L.exporting, (progress) => buildAssetZip(tuples, readAssetBytes, (p) => progress(p.done, p.total)))
        if (!res) return
        const safe = (title || 'assets').replace(/[\\/:*?"<>|]/g, '_')
        downloadBlob(`${safe}-assets.zip`, res.blob)
        notifySuccess(L.exported(tuples.length - res.failed.length))
        if (res.failed.length) notifyError(L.exportFailed(res.failed.slice(0, 10).join(', ')))
    }

    // ── undo ────────────────────────────────────────────────────────────
    async function doUndo() {
        const u = undo
        if (!u) return
        const done = await run(L.working, async (progress) => {
            items = await applyOps(owner, items, u.ops)
            if (u.record) return revertReferences(owner, u.record, (x) => progress(x.done, x.total))
            return null
        })
        if (done === undefined) return
        undo = null
        clearSelection()
        notifySuccess(L.undone)
        if (done?.failedChats.length) notifyError(L.failedChats(done.failedChats.length))
    }

    function setConflict(p: { conflict: ConflictMode }, value: ConflictMode) {
        p.conflict = value
    }

    const selCount = $derived(selected.size)
    const manifest = $derived(!loading && !loadError ? isManifestOwner(owner) : false)
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="fixed inset-0 z-50 flex flex-col bg-bgcolor text-textcolor" data-asset-editor role="dialog" aria-modal="true" aria-label={L.title}>
    <!-- header -->
    <div class="shrink-0 flex items-center gap-2 px-3 py-2 border-b border-darkborderc">
        <span class="font-semibold truncate min-w-0">{L.title}<span class="text-textcolor2 font-normal"> · {title}</span></span>
        <span class="text-xs text-textcolor2 shrink-0 tabular-nums">{L.count(rows.length, items.length)}</span>
        <button class="ml-auto w-9 h-9 shrink-0 rounded-md flex items-center justify-center hover:bg-selected" title={L.close} aria-label={L.close} onclick={onclose} disabled={!!busy}>
            <X size={18} />
        </button>
    </div>

    <!-- filters -->
    <div class="shrink-0 flex flex-wrap items-center gap-2 px-3 py-2 border-b border-darkborderc">
        <div class="relative flex-1 min-w-36">
            <SearchIcon size={14} class="absolute left-2 top-1/2 -translate-y-1/2 text-textcolor2 pointer-events-none" />
            <input class="w-full h-9 pl-7 pr-2 rounded-md bg-darkbg border border-darkborderc text-sm focus:outline-none focus:border-borderc" placeholder={L.search} bind:value={search} data-ae="search" />
        </div>
        <select class="h-9 px-2 rounded-md bg-darkbg border border-darkborderc text-sm" bind:value={kindFilter} aria-label={L.kindAll} data-ae="kind">
            <option value="all">{L.kindAll}</option>
            <option value="image">{L.kindImage}</option>
            <option value="audio">{L.kindAudio}</option>
            <option value="video">{L.kindVideo}</option>
            <option value="other">{L.kindOther}</option>
        </select>
        <select class="h-9 px-2 rounded-md bg-darkbg border border-darkborderc text-sm" bind:value={sortBy} aria-label={L.sortAdded} data-ae="sort">
            <option value="added">{L.sortAdded}</option>
            <option value="name">{L.sortName}</option>
        </select>
        <div class="flex rounded-md border border-darkborderc overflow-hidden">
            <button class="w-9 h-9 flex items-center justify-center" class:bg-selected={view === 'list'} title={L.viewList} aria-label={L.viewList} onclick={() => view = 'list'} data-ae="view-list"><ListIcon size={16} /></button>
            <button class="w-9 h-9 flex items-center justify-center" class:bg-selected={view === 'gallery'} title={L.viewGallery} aria-label={L.viewGallery} onclick={() => view = 'gallery'} data-ae="view-gallery"><LayoutGrid size={16} /></button>
        </div>
    </div>

    <!-- actions -->
    <div class="shrink-0 flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-darkborderc">
        {#if selCount > 0}
            <span class="text-sm text-textcolor2 mr-1 tabular-nums">{L.selected(selCount)}</span>
            <ShButton size="sm" variant="outline" onclick={() => openRename()} disabled={!!busy} data-ae="rename"><Pencil size={14} />{L.rename}</ShButton>
            <ShButton size="sm" variant="outline" onclick={() => openDelete()} disabled={!!busy} data-ae="delete"><Trash2 size={14} />{L.delete}</ShButton>
            <ShButton size="sm" variant="outline" onclick={() => panel = { kind: 'copy', targets: targetsOf(), dest: 0, conflict: 'number' }} disabled={!!busy} data-ae="copy"><Copy size={14} />{L.copy}</ShButton>
            <ShButton size="sm" variant="outline" onclick={startExport} disabled={!!busy} data-ae="export"><FileDown size={14} />{L.exportZip}</ShButton>
            <ShButton size="sm" variant="ghost" onclick={selectAllVisible} disabled={!!busy}><CheckSquare size={14} />{L.selectAll}</ShButton>
            <ShButton size="sm" variant="ghost" onclick={clearSelection} disabled={!!busy} data-ae="clear">{L.clearSelection}</ShButton>
        {:else}
            <ShButton size="sm" variant="outline" onclick={addFiles} disabled={!!busy || loading} data-ae="add"><FilePlus size={14} />{L.add}</ShButton>
            <ShButton size="sm" variant="outline" onclick={() => panel = { kind: 'import', conflict: 'number' }} disabled={!!busy || loading} data-ae="import"><FileArchive size={14} />{L.importZip}</ShButton>
            <ShButton size="sm" variant="outline" onclick={startExport} disabled={!!busy || loading || items.length === 0} data-ae="export"><FileDown size={14} />{L.exportZip}</ShButton>
            <ShButton size="sm" variant="outline" onclick={openDupes} disabled={!!busy || loading} data-ae="dupes"><Layers size={14} />{L.duplicates}</ShButton>
            <ShButton size="sm" variant="ghost" onclick={selectAllVisible} disabled={!!busy || rows.length === 0} data-ae="select-all"><CheckSquare size={14} />{L.selectAll}</ShButton>
        {/if}
        {#if undo}
            <ShButton size="sm" variant="secondary" className="ml-auto" onclick={doUndo} disabled={!!busy} data-ae="undo"><Undo2 size={14} />{L.undo(undo.label)}</ShButton>
        {/if}
    </div>

    {#if busy}
        <div class="shrink-0 px-3 py-2 border-b border-darkborderc" data-ae="busy">
            <ProgressBar label={busy.label} percent={busy.total > 0 ? (busy.done / busy.total) * 100 : null} />
        </div>
    {/if}

    <!-- list / gallery -->
    <div
        class="flex-1 min-h-0 overflow-y-auto relative"
        bind:this={scroller}
        bind:clientHeight={viewH}
        bind:clientWidth={viewW}
        onscroll={(e) => scrollTop = (e.currentTarget as HTMLDivElement).scrollTop}
        use:longPressRelease={{ itemSelector: '[data-pos]', onLongPress: (el) => { const r = rows[Number(el.dataset.pos)]; if (r) { selectMode = true; if (!selected.has(r.index)) selected.add(r.index); anchorIndex = r.index } } }}
        data-ae="scroller"
    >
        {#if loading}
            <div class="p-6 text-textcolor2 text-sm">{L.loading}</div>
        {:else if loadError}
            <div class="p-6 text-draculared text-sm">{L.loadFailed} {loadError}</div>
        {:else if items.length === 0}
            <div class="p-6 text-textcolor2 text-sm">{L.empty}</div>
        {:else if rows.length === 0}
            <div class="p-6 text-textcolor2 text-sm">{L.noMatch}</div>
        {:else}
            <div class="relative" style:height={`${lineCount * lineH + 8}px`}>
                {#each visible as { row, pos } (row.index)}
                    {@const sel = selected.has(row.index)}
                    {#if view === 'list'}
                        <div
                            class="absolute left-0 right-0 flex items-center gap-2 px-2 border-b border-darkborderc/60 cursor-pointer select-none"
                            class:bg-selected={sel}
                            style:top={`${pos * ROW_H}px`}
                            style:height={`${ROW_H}px`}
                            data-pos={pos}
                            data-ae-row={row.name}
                            onclick={(e) => onItemClick(e, row)}
                            role="option"
                            aria-selected={sel}
                            tabindex="-1"
                            onkeydown={() => {}}
                        >
                            <button class="w-7 h-7 shrink-0 flex items-center justify-center text-textcolor2" onclick={(e) => onCheck(e, row)} aria-label={L.select} data-ae="check">
                                {#if sel}<CheckSquare size={16} class="text-primary" />{:else}<Square size={16} />{/if}
                            </button>
                            <div class="w-11 h-11 shrink-0 rounded bg-darkbg overflow-hidden flex items-center justify-center">
                                {#if row.kind === 'image'}
                                    <img use:thumb={row.path} alt="" class="w-full h-full object-cover" loading="lazy" decoding="async" />
                                {:else if row.kind === 'audio'}<Music size={18} class="text-textcolor2" />
                                {:else if row.kind === 'video'}<Film size={18} class="text-textcolor2" />
                                {:else}<FileIcon size={18} class="text-textcolor2" />{/if}
                            </div>
                            <div class="flex-1 min-w-0">
                                <div class="truncate text-sm" title={row.name}>{row.name}</div>
                                <div class="text-xs text-textcolor2 truncate">{row.ext || '—'} · {kindLabel(row.kind)} · <span use:sizeOf={row.path}></span></div>
                            </div>
                            <div class="flex shrink-0">
                                <button class="w-8 h-8 rounded flex items-center justify-center text-textcolor2 hover:text-textcolor hover:bg-darkbutton" title={L.rename} aria-label={L.rename} onclick={(e) => { e.stopPropagation(); openRename(row) }} disabled={!!busy} data-ae="row-rename"><Pencil size={15} /></button>
                                <button class="w-8 h-8 rounded flex items-center justify-center text-textcolor2 hover:text-textcolor hover:bg-darkbutton" title={L.replace} aria-label={L.replace} onclick={(e) => { e.stopPropagation(); void replaceFile(row) }} disabled={!!busy} data-ae="row-replace"><RefreshCw size={15} /></button>
                                <button class="w-8 h-8 rounded flex items-center justify-center text-textcolor2 hover:text-draculared hover:bg-darkbutton" title={L.delete} aria-label={L.delete} onclick={(e) => { e.stopPropagation(); void openDelete(row) }} disabled={!!busy} data-ae="row-delete"><Trash2 size={15} /></button>
                            </div>
                        </div>
                    {:else}
                        {@const line = Math.floor(pos / cols)}
                        {@const col = pos % cols}
                        <div
                            class="absolute rounded-md overflow-hidden border cursor-pointer select-none bg-darkbg"
                            class:border-primary={sel}
                            class:border-darkborderc={!sel}
                            style:left={`${8 + col * (tile + GAP)}px`}
                            style:top={`${8 + line * lineH}px`}
                            style:width={`${tile}px`}
                            style:height={`${tile + 26}px`}
                            data-pos={pos}
                            data-ae-row={row.name}
                            onclick={(e) => onItemClick(e, row)}
                            role="option"
                            aria-selected={sel}
                            tabindex="-1"
                            onkeydown={() => {}}
                        >
                            <div class="flex items-center justify-center bg-bgcolor" style:height={`${tile}px`}>
                                {#if row.kind === 'image'}
                                    <img use:thumb={row.path} alt="" class="w-full h-full object-contain" loading="lazy" decoding="async" />
                                {:else if row.kind === 'audio'}<Music size={28} class="text-textcolor2" />
                                {:else if row.kind === 'video'}<Film size={28} class="text-textcolor2" />
                                {:else}<FileIcon size={28} class="text-textcolor2" />{/if}
                            </div>
                            <div class="h-[26px] px-1.5 flex items-center text-xs truncate" title={row.name}>{row.name}</div>
                            <button class="absolute top-1 left-1 w-6 h-6 rounded bg-bgcolor/80 flex items-center justify-center" onclick={(e) => onCheck(e, row)} aria-label={L.select} data-ae="check">
                                {#if sel}<CheckSquare size={14} class="text-primary" />{:else}<Square size={14} class="text-textcolor2" />{/if}
                            </button>
                        </div>
                    {/if}
                {/each}
            </div>
        {/if}
    </div>
    {#if manifest}
        <div class="shrink-0 px-3 py-1 text-[11px] text-textcolor2 border-t border-darkborderc">{L.manifestNote}</div>
    {/if}

    <!-- panels -->
    {#if panel}
        <div class="absolute inset-0 bg-black/50 flex items-end sm:items-center justify-center z-10" data-ae-panel={panel.kind}>
            <div class="w-full sm:max-w-xl max-h-[92%] overflow-y-auto bg-bgcolor border border-darkborderc rounded-t-xl sm:rounded-xl p-4 flex flex-col gap-3 shadow-xl">
                {#if panel.kind === 'rename'}
                    {@const p = panel}
                    <h3 class="font-semibold">{L.renameTitle(p.targets.length)}</h3>
                    {#if p.step === 'edit'}
                        {#if p.targets.length > 1}
                            <select class="h-9 px-2 rounded-md bg-darkbg border border-darkborderc text-sm" bind:value={p.mode} data-ae="rename-mode">
                                <option value="replace">{L.modeReplace}</option>
                                <option value="prefix">{L.modePrefix}</option>
                                <option value="suffix">{L.modeSuffix}</option>
                                <option value="number">{L.modeNumber}</option>
                            </select>
                        {/if}
                        {#if p.mode === 'single'}
                            <label class="flex flex-col gap-1 text-sm">{L.modeSingle}
                                <input class="h-9 px-2 rounded-md bg-darkbg border border-darkborderc" bind:value={p.single} data-ae="rename-single" />
                            </label>
                        {:else if p.mode === 'replace'}
                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <label class="flex flex-col gap-1 text-sm">{L.find}<input class="h-9 px-2 rounded-md bg-darkbg border border-darkborderc" bind:value={p.find} data-ae="rename-find" /></label>
                                <label class="flex flex-col gap-1 text-sm">{L.replaceWith}<input class="h-9 px-2 rounded-md bg-darkbg border border-darkborderc" bind:value={p.replace} data-ae="rename-replace" /></label>
                            </div>
                            <div class="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                                <label class="flex items-center gap-1.5"><input type="checkbox" bind:checked={p.regex} />{L.useRegex}</label>
                                <label class="flex items-center gap-1.5"><input type="checkbox" bind:checked={p.caseSensitive} />{L.caseSensitive}</label>
                            </div>
                        {:else if p.mode === 'prefix'}
                            <label class="flex flex-col gap-1 text-sm">{L.prefixText}<input class="h-9 px-2 rounded-md bg-darkbg border border-darkborderc" bind:value={p.prefix} data-ae="rename-prefix" /></label>
                        {:else if p.mode === 'suffix'}
                            <label class="flex flex-col gap-1 text-sm">{L.suffixText}<input class="h-9 px-2 rounded-md bg-darkbg border border-darkborderc" bind:value={p.suffix} data-ae="rename-suffix" /></label>
                        {:else}
                            <div class="grid grid-cols-3 gap-2">
                                <label class="col-span-3 sm:col-span-1 flex flex-col gap-1 text-sm">{L.numberBase}<input class="h-9 px-2 rounded-md bg-darkbg border border-darkborderc" bind:value={p.base} data-ae="rename-base" /></label>
                                <label class="flex flex-col gap-1 text-sm">{L.numberStart}<input type="number" class="h-9 px-2 rounded-md bg-darkbg border border-darkborderc" bind:value={p.start} /></label>
                                <label class="flex flex-col gap-1 text-sm">{L.numberPad}<input type="number" min="0" max="8" class="h-9 px-2 rounded-md bg-darkbg border border-darkborderc" bind:value={p.pad} /></label>
                            </div>
                        {/if}
                        {#if p.mode !== 'single'}
                            <label class="flex items-start gap-1.5 text-sm"><input type="checkbox" class="mt-1" bind:checked={p.keepExt} />{L.keepExt}</label>
                        {/if}
                        <label class="flex items-start gap-1.5 text-sm"><input type="checkbox" class="mt-1" bind:checked={p.fixRefs} data-ae="rename-fixrefs" />
                            <span>{L.fixRefs}<span class="block text-xs text-textcolor2">{isChar ? L.fixRefsCharDesc : L.fixRefsModuleDesc}</span></span>
                        </label>
                        <p class="text-xs text-textcolor2">{L.refsLimit}</p>
                        {#if renamePreview.error}
                            <p class="text-sm text-draculared">{renamePreview.error}</p>
                        {:else}
                            <div class="border border-darkborderc rounded-md max-h-56 overflow-y-auto text-sm" data-ae="rename-preview">
                                <div class="px-2 py-1 text-xs text-textcolor2 border-b border-darkborderc sticky top-0 bg-bgcolor">{L.previewHeader}</div>
                                {#each renamePreview.rows.slice(0, 300) as r (r.index)}
                                    <div class="px-2 py-1 flex flex-wrap gap-x-2 border-b border-darkborderc/50" class:text-textcolor2={!r.changed}>
                                        <span class="break-all">{r.oldName}</span><span class="text-textcolor2">→</span>
                                        <span class="break-all" class:text-draculared={!!r.problem}>{r.newName}</span>
                                        {#if r.problem}<span class="text-xs text-draculared">({r.problem === 'empty' ? L.problemEmpty : r.problem === 'duplicate' ? L.problemDuplicate : r.problem === 'taken' ? L.problemTaken : L.problemInvalid})</span>
                                        {:else if !r.changed}<span class="text-xs">({L.unchanged})</span>{/if}
                                    </div>
                                {/each}
                                {#if renamePreview.rows.length > 300}<div class="px-2 py-1 text-xs text-textcolor2">{L.moreRows(renamePreview.rows.length - 300)}</div>{/if}
                            </div>
                            {#if renameProblems > 0}<p class="text-sm text-draculared" data-ae="rename-problems">{L.problems(renameProblems)}</p>{/if}
                        {/if}
                        <div class="flex justify-end gap-2">
                            <ShButton variant="ghost" onclick={() => panel = null} disabled={!!busy}>{L.cancel}</ShButton>
                            <ShButton variant="primary" onclick={renameNext} disabled={!!busy || renameProblems > 0 || renameChanges === 0 || !!renamePreview.error} data-ae="rename-next">{p.fixRefs ? L.next : L.apply}</ShButton>
                        </div>
                    {:else}
                        {@const rv = p.review}
                        <p class="text-sm">{L.renameSummary(renameChanges)}</p>
                        {#if rv}
                            <p class="text-sm" data-ae="rename-review">
                                {#if rv.refs === 0}{L.reviewNoRefs}
                                {:else if isChar}{L.reviewRefs(rv.cardPlaces, rv.chatCount, rv.messageCount, rv.refs)}
                                {:else}{L.reviewRefsModule(rv.cardPlaces, rv.refs)}{/if}
                            </p>
                            {#if !isChar}<p class="text-xs text-textcolor2">{L.moduleChatsUntouched}</p>{/if}
                            {#if rv.failedChats.length}<p class="text-sm text-draculared">{L.failedChats(rv.failedChats.length)}</p>{/if}
                        {/if}
                        <div class="flex justify-end gap-2">
                            <ShButton variant="ghost" onclick={() => { p.step = 'edit'; p.review = null }} disabled={!!busy}>{L.back}</ShButton>
                            <ShButton variant="primary" onclick={renameApply} disabled={!!busy} data-ae="rename-apply">{L.apply}</ShButton>
                        </div>
                    {/if}
                {:else if panel.kind === 'delete'}
                    {@const p = panel}
                    <h3 class="font-semibold">{L.deleteTitle(p.targets.length)}</h3>
                    {#if p.report}
                        {@const s = refSummary(p.report, p.names)}
                        {#if s.total > 0}
                            <p class="text-sm text-warning" data-ae="delete-inuse">{isChar ? L.inUse(s.total, s.cardRefs, s.chats) : L.inUseModule(s.total)}</p>
                            <ul class="text-xs text-textcolor2 list-disc pl-5">
                                {#each topNames(p.report, p.names) as [name, n] (name)}<li>{name} · {n}</li>{/each}
                            </ul>
                        {:else}
                            <p class="text-sm text-textcolor2" data-ae="delete-unused">{isChar ? L.notInUse : L.notInUseModule}</p>
                        {/if}
                    {:else}
                        <p class="text-sm text-textcolor2">{L.scanning}</p>
                    {/if}
                    <p class="text-xs text-textcolor2">{L.deleteNote}</p>
                    <div class="flex justify-end gap-2">
                        <ShButton variant="ghost" onclick={() => panel = null} disabled={!!busy}>{L.cancel}</ShButton>
                        <ShButton variant="destructive" onclick={() => removeIndices(p.targets)} disabled={!!busy || !p.report} data-ae="delete-confirm">{L.delete}</ShButton>
                    </div>
                {:else if panel.kind === 'dupes'}
                    {@const p = panel}
                    <h3 class="font-semibold">{L.dupTitle}</h3>
                    {#if p.groups.length === 0}
                        <p class="text-sm text-textcolor2" data-ae="dupes-none">{L.dupNone}</p>
                        <div class="flex justify-end"><ShButton variant="ghost" onclick={() => panel = null}>{L.close}</ShButton></div>
                    {:else}
                        <p class="text-xs text-textcolor2">{L.dupDesc}</p>
                        <div class="flex flex-col gap-2 max-h-80 overflow-y-auto" data-ae="dupes-list">
                            {#each p.groups as g, gi (gi)}
                                <div class="border border-darkborderc rounded-md p-2 flex gap-2 items-start">
                                    {#if kindOfExt(tupleExt(items[g[0]])) === 'image'}
                                        <img use:thumb={items[g[0]][1]} alt="" class="w-12 h-12 object-cover rounded shrink-0" />
                                    {/if}
                                    <div class="flex flex-col gap-1 min-w-0 text-sm">
                                        {#each g as i (i)}
                                            <label class="flex items-center gap-1.5 min-w-0">
                                                <input type="checkbox" checked={p.removals.has(i)} onchange={() => toggleRemoval(p, i)} disabled={!p.report} />
                                                <span class="truncate" class:line-through={p.removals.has(i)}>{items[i][0]}</span>
                                                {#if p.report}<span class="text-xs text-textcolor2 shrink-0">{L.dupRefs(totalRefs(p.report, nameKey(items[i][0])))}</span>{/if}
                                            </label>
                                        {/each}
                                    </div>
                                </div>
                            {/each}
                        </div>
                        <div class="flex justify-end gap-2">
                            <ShButton variant="ghost" onclick={() => panel = null} disabled={!!busy}>{L.cancel}</ShButton>
                            <ShButton variant="destructive" onclick={() => removeIndices([...p.removals])} disabled={!!busy || !p.report || p.removals.size === 0} data-ae="dupes-apply">{L.dupApply(p.removals.size)}</ShButton>
                        </div>
                    {/if}
                {:else if panel.kind === 'copy'}
                    {@const p = panel}
                    <h3 class="font-semibold">{L.copyTitle(p.targets.length)}</h3>
                    <label class="flex flex-col gap-1 text-sm">{L.copyTarget}
                        <select class="h-9 px-2 rounded-md bg-darkbg border border-darkborderc" bind:value={p.dest} data-ae="copy-dest">
                            {#each targetsList as t, i (i)}
                                <option value={i}>{t.kind === 'character' ? L.copyCharacter : L.copyModule}: {t.name}</option>
                            {/each}
                        </select>
                    </label>
                    {@render conflictPicker(p)}
                    <p class="text-xs text-textcolor2">{L.copyNote}</p>
                    <div class="flex justify-end gap-2">
                        <ShButton variant="ghost" onclick={() => panel = null} disabled={!!busy}>{L.cancel}</ShButton>
                        <ShButton variant="primary" onclick={() => copyApply(p)} disabled={!!busy || targetsList.length === 0} data-ae="copy-apply">{L.copy}</ShButton>
                    </div>
                {:else if panel.kind === 'import'}
                    {@const p = panel}
                    <h3 class="font-semibold">{L.importTitle}</h3>
                    <p class="text-xs text-textcolor2">{L.importDesc}</p>
                    {@render conflictPicker(p)}
                    <div class="flex justify-end gap-2">
                        <ShButton variant="ghost" onclick={() => panel = null} disabled={!!busy}>{L.cancel}</ShButton>
                        <ShButton variant="primary" onclick={() => importZip(p.conflict)} disabled={!!busy} data-ae="import-pick">{L.pickZip}</ShButton>
                    </div>
                {:else if panel.kind === 'exportConfirm'}
                    {@const p = panel}
                    <p class="text-sm">{L.exportBig(formatBytes(p.bytes))}</p>
                    <div class="flex justify-end gap-2">
                        <ShButton variant="ghost" onclick={() => panel = null}>{L.cancel}</ShButton>
                        <ShButton variant="primary" onclick={() => doExport(p.targets)}>{L.exportZip}</ShButton>
                    </div>
                {/if}
            </div>
        </div>
    {/if}
</div>

{#snippet conflictPicker(p: { conflict: ConflictMode })}
    <fieldset class="flex flex-col gap-1 text-sm">
        <legend class="mb-1">{L.conflictLabel}</legend>
        <div class="flex flex-wrap gap-x-4 gap-y-1">
            {#each [['number', L.conflictNumber], ['skip', L.conflictSkip], ['overwrite', L.conflictOverwrite]] as [value, label] (value)}
                <label class="flex items-center gap-1.5"><input type="radio" name="ae-conflict" {value} checked={p.conflict === value} onchange={() => setConflict(p, value as ConflictMode)} data-ae={`conflict-${value}`} />{label}</label>
            {/each}
        </div>
    </fieldset>
{/snippet}
