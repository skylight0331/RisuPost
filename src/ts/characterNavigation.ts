interface Entry { chaId: string, name: string, trashTime?: number }

// Same stable alphabetical order as the picker, in one pass without sorting.
export function neighborIndex(chars: Entry[], hiddenIds: string[], selected: number, direction: 1 | -1) {
    const hidden = new Set(hiddenIds)
    const listed = (c: Entry) => c?.chaId && !c.trashTime && c.chaId !== '§temp' && c.chaId !== '§playground' && !hidden.has(c.chaId)
    if (selected === -1 ? direction < 0 : !listed(chars[selected])) return -1
    const compare = (i: number, j: number) =>
        ((chars[i].name ?? '').localeCompare(chars[j].name ?? '') || i - j) * direction
    let best = -1
    for (let i = 0; i < chars.length; i++) {
        if (!listed(chars[i]) || (selected >= 0 && compare(i, selected) <= 0)) continue
        if (best < 0 || compare(i, best) < 0) best = i
    }
    return best
}
