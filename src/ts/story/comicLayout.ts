import { between, panelSets, type Box, type Cut, type Episode, type Letter } from './edition'
import { boundaries } from './pagination'
export type Frame = { cut: Cut; box: Box }
export type Sheet = { w: number; h: number; frames: Frame[]; number: number }
export function webSheets(episode: Episode): Sheet[] {
    const sheets: Sheet[] = []
    let sheet: Sheet = { w: 1080, h: 0, frames: [], number: 1 }
    for (const cut of episode.cuts) {
        const w = Math.round(10.8 * between(cut.width, 45, 100)),
            h = Math.round(w * between(cut.ratio, 0.45, 2.1))
        let gap = Math.round((1080 / 390) * between(cut.gap, 0, 550))
        if (sheet.h && (sheet.h + gap + h > 4096 || cut.breakBefore)) {
            sheets.push(sheet)
            sheet = { w: 1080, h: 0, frames: [], number: sheets.length + 1 }
        }
        gap = Math.min(4096 - h, gap)
        sheet.frames.push({
            cut,
            box: { x: Math.round(((1080 - w) * between(cut.align ?? 50, 0, 100)) / 100), y: sheet.h + gap, w, h }
        })
        sheet.h += gap + h
    }
    if (sheet.h) sheets.push(sheet)
    return sheets
}
export function autoLayout(cuts: Cut[], page: number): Episode['layout'] {
    if (!cuts.some((c) => c.purpose)) return cuts.length >= 3 && cuts.length % 2 ? 'impact' : 'even'
    if (['impact', 'reveal'].includes(cuts.at(-1)?.purpose)) return 'impact'
    if (['open', 'change', 'reveal', 'impact'].includes(cuts[0]?.purpose)) return 'opening'
    if (cuts.length <= 3 && cuts.every((c) => ['extreme', 'detail', 'wide', 'profile'].includes(c.shot)))
        return 'strips'
    if (cuts.length >= 3 && cuts.length < 5 && ['full', 'low'].includes(cuts[0]?.shot)) return 'side'
    return page % 2 || cuts.length > 2 ? 'rhythm' : 'even'
}
export function mangaSheet(cuts: Cut[], number: number, rtl: boolean, layout: Episode['layout']): Sheet {
    const w = 1440,
        h = 2048,
        margin = 48,
        gutter = 22,
        extra = 28
    const left = margin + ((number % 2 === 0) === rtl ? extra : 0)
    const cw = w - 2 * margin - extra,
        ch = h - 2 * margin
    const frames: Frame[] = []
    const n = cuts.length
    const cell = (index: number, x: number, y: number, width: number, height: number) => {
        const l = rtl ? cw - x - width : x
        frames.push({
            cut: cuts[index],
            box: { x: Math.round(left + l), y: Math.round(margin + y), w: Math.round(width), h: Math.round(height) }
        })
    }
    const style = layout === 'auto' ? autoLayout(cuts, number) : layout
    if (layout === 'auto' && n > 1 && cuts.every((c) => c.composition?.page)) {
        // A model plans reading order and emphasis. The renderer, never the
        // model, computes exact non-overlapping gutters and safe print bounds.
        const rows: { start: number; count: number; weight: number }[] = []
        const weight = (i: number) =>
            between(cuts[i].composition.scale, 0.65, 2.5) * (cuts[i].composition.focus ? 1.32 : 1)
        for (let i = 0; i < n; i++) {
            const current = cuts[i].composition,
                prev = cuts[i - 1]?.composition
            if (!prev || current.row !== prev.row || current.page !== prev.page || rows.at(-1).count === 3)
                rows.push({ start: i, count: 1, weight: weight(i) })
            else {
                const r = rows.at(-1)
                r.count++
                r.weight = Math.max(r.weight, weight(i))
            }
        }
        const sum = rows.reduce((s, r) => s + r.weight, 0),
            space = ch - gutter * (rows.length - 1)
        let y = 0
        for (const r of rows) {
            const height = (space * r.weight) / sum
            const total = Array.from({ length: r.count }, (_, j) => weight(r.start + j)).reduce((a, b) => a + b)
            let x = 0
            for (let j = 0; j < r.count; j++) {
                const k = r.start + j
                const width = ((cw - gutter * (r.count - 1)) * weight(k)) / total
                cell(k, x, y, width, height)
                x += width + gutter
            }
            y += height + gutter
        }
    } else if (n === 1) cell(0, 0, 0, cw, ch)
    else if (style === 'strips') {
        const height = (ch - (n - 1) * gutter) / n
        for (let i = 0; i < n; i++) cell(i, 0, i * (height + gutter), cw, height)
    } else if (style === 'opening' || style === 'rhythm') {
        const lead = style === 'opening'
        const count = n - Number(lead)
        const rowCount = Math.ceil(count / 2)
        const top = lead ? Math.round((ch - gutter) * (n < 4 ? 0.58 : 0.4)) : 0
        if (lead) cell(0, 0, 0, cw, top)
        const room = ch - top - gutter * (rowCount - 1 + Number(lead))
        const weights = Array.from({ length: rowCount }, (_, i) => (i % 2 ? 1.27 : 1))
        const total = weights.reduce((a, b) => a + b, 0)
        let k = Number(lead),
            y = lead ? top + gutter : 0
        for (let i = 0; i < rowCount; i++) {
            const hh = (room * weights[i]) / total
            if (k === n - 1) cell(k++, 0, y, cw, hh)
            else {
                const small = cuts[k].shot === 'detail' || cuts[k].shot === 'extreme'
                const ww = Math.round((cw - gutter) * (small || (i + number) % 2 ? 0.37 : 0.63))
                cell(k++, 0, y, ww, hh)
                cell(k++, ww + gutter, y, cw - ww - gutter, hh)
            }
            y += hh + gutter
        }
    } else if (n >= 3 && style === 'side') {
        const column = (cw - gutter) * 0.51
        const height = (ch - (n - 2) * gutter) / (n - 1)
        cell(0, 0, 0, column, ch)
        for (let i = 1; i < n; i++) cell(i, column + gutter, (height + gutter) * (i - 1), cw - column - gutter, height)
    } else {
        const accent = style === 'impact' && n > 1
        const total = n - Number(accent)
        const rows = Math.ceil(total / 2)
        const last = accent ? (n <= 3 ? 0.56 : 0.41) * (ch - gutter) : 0
        const rowHeight = (ch - last - gutter * (rows - 1 + Number(accent))) / rows
        let i = 0
        for (let r = 0; r < rows; r++) {
            const cols = total === 2 && !accent ? 1 : r === 0 && total % 2 ? 1 : 2
            // Two regular panels read top to bottom.
            if (total === 2 && !accent) {
                const half = (ch - gutter) / 2
                cell(0, 0, 0, cw, half)
                cell(1, 0, half + gutter, cw, half)
                i = 2
                break
            }
            const width = (cw - gutter * (cols - 1)) / cols
            for (let c = 0; c < cols; c++) cell(i++, (width + gutter) * c, (rowHeight + gutter) * r, width, rowHeight)
        }
        if (accent) cell(i, 0, ch - last, cw, last)
    }
    return { w, h, number, frames }
}
export function sheets(episode: Episode): Sheet[] {
    if (episode.format === 'webtoon') return webSheets(episode)
    return panelSets(episode.cuts, episode.min, episode.max).map((cuts, i) =>
        mangaSheet(cuts, i + 1, episode.rtl, episode.layout)
    )
}
export function singleSheet(cut: Cut): Sheet {
    const w = 1080,
        h = Math.round(w * between(cut.ratio, 0.45, 2.1))
    return { number: 1, w, h, frames: [{ cut, box: { x: 0, y: 0, w, h } }] }
}
/** Pack 2–4 consecutive webtoon cuts onto one portrait drawing sheet
 * (1080×1560, matching portrait image aspect) so one image request renders
 * multiple webtoon panels and `placePage` crops each cleanly. */
export function webtoonBatchSheet(cuts: Cut[], number: number): Sheet {
    const w = 1080,
        h = 1560,
        margin = 28,
        gutter = 20
    const cw = w - 2 * margin,
        ch = h - 2 * margin
    const frames: Frame[] = []
    const add = (cut: Cut, x: number, y: number, bw: number, bh: number) => {
        frames.push({
            cut,
            box: {
                x: Math.round(margin + x),
                y: Math.round(margin + y),
                w: Math.round(bw),
                h: Math.round(bh)
            }
        })
    }
    const n = cuts.length
    if (n === 1) {
        add(cuts[0], 0, 0, cw, ch)
    } else if (n === 2) {
        if (cuts.every((c) => between(c.ratio, 0.45, 2.1) >= 1.18)) {
            const col = (cw - gutter) / 2
            add(cuts[0], 0, 0, col, ch)
            add(cuts[1], col + gutter, 0, cw - col - gutter, ch)
        } else {
            const w0 = between(cuts[0].ratio, 0.65, 1.5),
                w1 = between(cuts[1].ratio, 0.65, 1.5)
            const h0 = ((ch - gutter) * w0) / (w0 + w1)
            add(cuts[0], 0, 0, cw, h0)
            add(cuts[1], 0, h0 + gutter, cw, ch - h0 - gutter)
        }
    } else if (n === 3) {
        const firstWide = between(cuts[0].ratio, 0.45, 2.1) <= 0.85
        const lastAccent =
            !firstWide &&
            (between(cuts[2].ratio, 0.45, 2.1) <= 0.85 || cuts[2].purpose === 'impact' || cuts[2].purpose === 'reveal')
        if (firstWide) {
            const top = Math.round((ch - gutter) * 0.42)
            const bot = ch - top - gutter
            const col = (cw - gutter) / 2
            add(cuts[0], 0, 0, cw, top)
            add(cuts[1], 0, top + gutter, col, bot)
            add(cuts[2], col + gutter, top + gutter, cw - col - gutter, bot)
        } else if (lastAccent) {
            const top = Math.round((ch - gutter) * 0.54)
            const bot = ch - top - gutter
            const col = (cw - gutter) / 2
            add(cuts[0], 0, 0, col, top)
            add(cuts[1], col + gutter, 0, cw - col - gutter, top)
            add(cuts[2], 0, top + gutter, cw, bot)
        } else {
            const weights = cuts.map((c) => between(c.ratio, 0.7, 1.4))
            const sum = weights.reduce((a, b) => a + b, 0)
            const avail = ch - 2 * gutter
            let y = 0
            for (let i = 0; i < 3; i++) {
                const bh = i === 2 ? ch - y : (avail * weights[i]) / sum
                add(cuts[i], 0, y, cw, bh)
                y += bh + gutter
            }
        }
    } else {
        const slice = cuts.slice(0, 4)
        const col = (cw - gutter) / 2
        const row = (ch - gutter) / 2
        add(slice[0], 0, 0, col, row)
        add(slice[1], col + gutter, 0, cw - col - gutter, row)
        add(slice[2], 0, row + gutter, col, ch - row - gutter)
        add(slice[3], col + gutter, row + gutter, cw - col - gutter, ch - row - gutter)
    }
    return { w, h, number, frames }
}
export function inPercent(box: Box, page: Sheet): Box {
    return {
        x: (box.x * 100) / page.w,
        y: (box.y * 100) / page.h,
        w: (box.w * 100) / page.w,
        h: (box.h * 100) / page.h
    }
}
export const intersects = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
export const contains = (box: Box, x: number, y: number) =>
    x >= box.x && y >= box.y && x <= box.x + box.w && y <= box.y + box.h
export function textRows(value: string, max: number, measure: (s: string) => number) {
    const rows: string[] = []
    for (const line of value.split(/\r\n|\n|\r/)) {
        if (!line) {
            rows.push('')
            continue
        }
        const ends = boundaries(line)
        let p = 0
        while (p < ends.length - 1) {
            let lo = p + 1,
                hi = Math.min(p + 140, ends.length - 1)
            while (lo < hi) {
                const mid = Math.ceil((lo + hi) / 2)
                if (measure(line.slice(ends[p], ends[mid])) <= max) lo = mid
                else hi = mid - 1
            }
            let q = lo
            if (q < ends.length - 1) {
                const min = p + Math.floor((q - p) * 0.65)
                while (q > min && !/[\s.,!?…。”’]/.test(line[ends[q] - 1])) q--
                if (q === min) q = lo
            }
            rows.push(line.slice(ends[p], ends[q]))
            p = q
        }
    }
    return rows
}
/** Keep short lines visually balanced. Explicit breaks always win. Do
 * not mutate or normalise dialogue text when choosing display breaks. */
export function dialogueRows(
    text: string,
    width: number,
    font: number,
    height: number,
    measure: (s: string) => number
) {
    const initial = textRows(text, width, measure)
    if (text.length > 160 || /[\r\n]/.test(text) || initial.length > 6) return initial
    const natural = measure(text)
    if (natural <= font * 5.9 || height < font * 4.5) return initial
    const stop = Math.min(7, Math.floor((height - font * 1.64) / (font * 1.36)))
    let best = Infinity,
        result = initial
    const consider = (rows: string[]) => {
        if (rows.length > stop || rows.some((r) => !r.trim())) return
        const widths = rows.map((row) => measure(row.trim()))
        const max = Math.max(...widths)
        if (max > width) return
        const aspect = (max + font * 1.64) / (font * (1.64 + rows.length * 1.36))
        const fragments = rows.filter(
            (row, i) =>
                i &&
                (/^[,.:;!?)。，？！…」』”’]/.test(row.trimStart()) ||
                    /[“‘「『(]$/.test(rows[i - 1].trimEnd()) ||
                    (/\s/.test(text) && /[\p{L}\d]$/u.test(rows[i - 1]) && /^[\p{L}\d]/u.test(row)))
        ).length
        const score =
            Math.abs(Math.log(aspect / 1.42)) * 1.9 +
            (max - Math.min(...widths)) / max +
            fragments * 2.2 +
            rows.length * 0.025
        if (score < best) {
            result = rows
            best = score
        }
    }
    consider(initial)
    const target = font * Math.sqrt((1.9 * natural) / font)
    for (const factor of [0.85, 1, 1.15, 1.35]) {
        const limit = target * factor
        if (limit < width) consider(textRows(text, limit, measure))
    }
    if (initial.length <= 2 && natural <= font * 22) {
        for (const m of text.matchAll(/\s+|[，。…!?.、？！]/gu)) {
            const pos = m.index + m[0].length
            if (pos > 0 && pos < text.length) consider([text.slice(0, pos), text.slice(pos)])
        }
    }
    return result
}

export type Placed = {
    letter: Letter
    rect: Box
    rows: string[]
    font: number
    line: number
    overflow: boolean
    overlap: boolean
}
export function placeLetters(
    { box, cut }: Frame,
    manga: boolean,
    measure: (text: string, font: number) => number
): Placed[] {
    const safe = Math.round(Math.min(box.w, box.h) * 0.025)
    const all: Placed[] = []
    const pinned = (l: Letter) => !l.auto || l.kind === 'cover'
    const order = cut.letters.filter(pinned).concat(cut.letters.filter((l) => !pinned(l)))
    const guard = cut.guard
        ? {
              x: box.x + (cut.guard.x * box.w) / 100,
              y: box.y + (cut.guard.y * box.h) / 100,
              w: (cut.guard.w * box.w) / 100,
              h: (cut.guard.h * box.h) / 100
          }
        : null
    for (const letter of order) {
        if (!letter.text.trim() && letter.kind !== 'cover') continue
        const centered = cut.textOnly && order.length === 1 && !pinned(letter)
        const font = Math.round((centered ? (manga ? 48 : 52) : manga ? 36 : 40) * between(letter.size, 0.55, 1.8))
        const width = Math.max(120, Math.min(box.w - 2 * safe, (box.w * letter.width) / 100))
        const pad = Math.round(font * 0.82),
            line = Math.round(font * 1.36)
        const rounded = letter.oval && (letter.kind === 'speech' || letter.kind === 'thought')
        const limit = Math.max(1, width - pad * 2)
        const rows = rounded
            ? dialogueRows(letter.text, limit, font, box.h - safe * 2, (s) => measure(s, font)).map((s) => s.trim())
            : textRows(letter.text, limit, (s) => measure(s, font))
        const h = rows.length * line + pad * 2
        const w = Math.min(width, Math.max(...rows.map((s) => measure(s, font)), font * 2) + 2 * pad)
        const travelX = Math.max(0, box.w - w - 2 * safe),
            travelY = Math.max(0, box.h - h - 2 * safe)
        const rect = {
            x: box.x + safe + travelX * (centered ? 0.5 : letter.x / 100),
            y: box.y + safe + travelY * (centered ? 0.5 : letter.y / 100),
            w,
            h
        }
        const blocked = (b: Box) => all.some((p) => intersects(p.rect, b)) || (!!guard && intersects(guard, b))
        if (!pinned(letter) && blocked(rect) && all.length < 24) {
            // Avoid moving hand-placed bubbles. Prefer the closest free edge
            // of another bubble, then try the corners of the safe rectangle.
            const gap = Math.min(safe, Math.round(font * 0.4))
            const xs = [rect.x, box.x + safe, box.x + safe + travelX]
            const ys = [rect.y, box.y + safe, box.y + safe + travelY]
            for (const b of [...all.map((a) => a.rect), guard]) {
                if (!b) continue
                xs.push(b.x - w - gap, b.x + b.w + gap)
                ys.push(b.y - h - gap, b.y + b.h + gap)
            }
            let best = Infinity,
                chosen: Box | undefined
            for (const y of ys)
                for (const x of xs) {
                    if (x < xs[1] || x > xs[2] || y < ys[1] || y > ys[2]) continue
                    const distance = (x - rect.x) ** 2 + (y - rect.y) ** 2
                    const candidate = { x, y, w, h }
                    if (distance < best && !blocked(candidate)) {
                        best = distance
                        chosen = candidate
                    }
                }
            if (chosen) Object.assign(rect, chosen)
        }
        const overlap = blocked(rect)
        const overflow = h > box.h - safe * 2 || rows.some((s) => measure(s, font) > w - pad * 2 + 1)
        all.push({ letter, rect, rows, font, line, overlap, overflow })
    }
    const byLetter = new Map(all.map((p) => [p.letter.id, p]))
    return cut.letters.map((l) => byLetter.get(l.id)).filter(Boolean)
}
