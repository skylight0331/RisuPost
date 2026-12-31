// The app's one popup menu (right-click menus and small "pick one" menus like
// the character list's "+"): item types and the pure parts — where the menu
// goes on screen and how the keyboard moves through it. The state and the
// open/close API are in contextMenu.svelte.ts, the drawing in ContextMenuHost.svelte.
import type { Component } from 'svelte'

export interface MenuAction {
    type?: 'item'
    /** Stable id for tests and plugins/themes (data-menu-item). */
    id?: string
    label: string
    icon?: Component<any>
    /** Optional props for non-Lucide icons (for example a plugin menu icon). */
    iconProps?: Record<string, unknown>
    /** Shown on the right, e.g. "Ctrl+K". Display only. */
    shortcut?: string
    /** Red: deletes or moves to the trash. The action keeps its own confirmation. */
    danger?: boolean
    disabled?: boolean
    /** Why it is disabled (tooltip); also read by screen readers. */
    hint?: string
    /** Checked state for toggles (menuitemcheckbox). */
    checked?: boolean
    /** One level only: items of a submenu cannot have a submenu. */
    submenu?: MenuEntry[]
    onSelect?: () => void | Promise<void>
}

export interface MenuSeparator {
    type: 'separator'
}

export type MenuEntry = MenuAction | MenuSeparator

/** Omit an empty group and avoid making a lone item a two-step action. */
export function menuGroup(id: string, label: string, icon: MenuAction['icon'],
    entries: (MenuEntry | null | undefined | false)[], keepGroup = false): MenuEntry | null {
    const submenu = tidyEntries(entries)
    if (!submenu.length) return null
    if (!keepGroup && submenu.length === 1) return submenu[0]
    return { id, label, icon, submenu }
}

export interface Point { x: number, y: number }
export interface Size { width: number, height: number }
export interface Rect { left: number, top: number, right: number, bottom: number }

/** Space kept between the menu and the window edge. */
export const EDGE_MARGIN = 8

export function isAction(e: MenuEntry | undefined | null): e is MenuAction {
    return !!e && e.type !== 'separator'
}

/** An action the keyboard or mouse can pick (not a separator, not disabled). */
export function isSelectable(e: MenuEntry | undefined | null): e is MenuAction {
    return isAction(e) && !e.disabled
}

/**
 * Drops separators at the start, the end and next to each other, so callers
 * can build lists with conditional parts and never show a stray line.
 */
export function tidyEntries(entries: (MenuEntry | null | undefined | false)[]): MenuEntry[] {
    const out: MenuEntry[] = []
    for (const e of entries) {
        if (!e) continue
        if (e.type === 'separator') {
            if (out.length === 0 || out[out.length - 1].type === 'separator') continue
            out.push(e)
        } else {
            out.push(e.submenu ? { ...e, submenu: tidyEntries(e.submenu) } : e)
        }
    }
    while (out.length && out[out.length - 1].type === 'separator') out.pop()
    return out
}

/**
 * Top-left corner for a menu opened at a pointer position: down-right of the
 * pointer; flipped to the left / upward when it would leave the window, and
 * clamped so it always stays inside (a menu taller than the window starts at
 * the top margin and scrolls).
 */
export function placeAtPoint(p: Point, size: Size, viewport: Size, margin = EDGE_MARGIN): Point & { flippedX: boolean, flippedY: boolean } {
    let x = p.x
    let y = p.y
    let flippedX = false
    let flippedY = false
    if (x + size.width > viewport.width - margin) {
        x = p.x - size.width
        flippedX = true
    }
    if (y + size.height > viewport.height - margin) {
        y = p.y - size.height
        flippedY = true
    }
    return { x: clamp(x, margin, viewport.width - margin - size.width), y: clamp(y, margin, viewport.height - margin - size.height), flippedX, flippedY }
}

/**
 * Top-left corner for a menu opened from a button: under the button, left
 * edges aligned ('start') or right edges aligned ('end'); above the button
 * when there is no room below (and more room above), clamped to the window.
 */
export function placeAtAnchor(anchor: Rect, size: Size, viewport: Size, align: 'start' | 'end' = 'start', gap = 4, margin = EDGE_MARGIN): Point & { flippedX: boolean, flippedY: boolean } {
    let flippedY = false
    let y = anchor.bottom + gap
    if (y + size.height > viewport.height - margin) {
        const above = anchor.top - gap - size.height
        const roomBelow = viewport.height - margin - anchor.bottom
        const roomAbove = anchor.top - margin
        if (above >= margin || roomAbove > roomBelow) {
            y = above
            flippedY = true
        }
    }
    let flippedX = false
    let x = align === 'end' ? anchor.right - size.width : anchor.left
    if (align === 'start' && x + size.width > viewport.width - margin) {
        x = anchor.right - size.width
        flippedX = true
    } else if (align === 'end' && x < margin) {
        x = anchor.left
        flippedX = true
    }
    return { x: clamp(x, margin, viewport.width - margin - size.width), y: clamp(y, margin, viewport.height - margin - size.height), flippedX, flippedY }
}

/** Space kept between a long-press point and a menu opened by it (a fingertip's half height and some). */
export const FINGER_CLEARANCE = 28

/**
 * Top-left corner for a menu opened by a long press: centered on the finger,
 * above it (the hand is below the fingertip), or below it when there is no
 * room above; when it fits neither way, on the side with more room, clamped
 * inside the window (it may then cover the finger, which has lifted by the
 * time the menu is used).
 */
export function placeAtTouch(p: Point, size: Size, viewport: Size, clearance = FINGER_CLEARANCE, margin = EDGE_MARGIN): Point & { flippedX: boolean, flippedY: boolean } {
    const above = p.y - clearance - size.height
    const below = p.y + clearance
    let y: number
    let flippedY: boolean
    if (above >= margin) { y = above; flippedY = true }
    else if (below + size.height <= viewport.height - margin) { y = below; flippedY = false }
    else if (p.y - margin > viewport.height - margin - p.y) { y = above; flippedY = true }
    else { y = below; flippedY = false }
    const x = p.x - size.width / 2
    return { x: clamp(x, margin, viewport.width - margin - size.width), y: clamp(y, margin, viewport.height - margin - size.height), flippedX: false, flippedY }
}

/** A submenu beside its parent item: to the right, or to the left when it does not fit. */
export function placeSubmenu(item: Rect, size: Size, viewport: Size, margin = EDGE_MARGIN): Point & { flippedX: boolean } {
    let x = item.right - 2
    let flippedX = false
    if (x + size.width > viewport.width - margin) {
        x = item.left - size.width + 2
        flippedX = true
    }
    const y = item.top - 4
    return { x: clamp(x, margin, viewport.width - margin - size.width), y: clamp(y, margin, viewport.height - margin - size.height), flippedX }
}

/** Keep the nearer edge in place when a phone replaces the list with
 * its children. Never push the Back control outside the viewport. */
export function placeSubpage(parent: Rect, size: Size, viewport: Size, margin = EDGE_MARGIN): Point {
    const right = parent.left + parent.right > viewport.width
    const bottom = parent.top + parent.bottom > viewport.height
    return {
        x: clamp(right ? parent.right - size.width : parent.left, margin, viewport.width - margin - size.width),
        y: clamp(bottom ? parent.bottom - size.height : parent.top, margin, viewport.height - margin - size.height),
    }
}

function clamp(v: number, min: number, max: number): number {
    // max < min: larger than the window; keep the start edge visible.
    if (max < min) return min
    return Math.min(Math.max(v, min), max)
}

/**
 * Next selectable index for ArrowDown (+1) / ArrowUp (-1), wrapping around.
 * From -1 (nothing active) ArrowDown goes to the first, ArrowUp to the last.
 * -1 when nothing can be selected.
 */
export function moveIndex(entries: readonly MenuEntry[], current: number, dir: 1 | -1): number {
    const n = entries.length
    if (n === 0) return -1
    let i = current
    for (let step = 0; step < n; step++) {
        i = i < 0 ? (dir === 1 ? 0 : n - 1) : (i + dir + n) % n
        if (isSelectable(entries[i])) return i
    }
    return -1
}

export function firstIndex(entries: readonly MenuEntry[]): number {
    return moveIndex(entries, -1, 1)
}

export function lastIndex(entries: readonly MenuEntry[]): number {
    return moveIndex(entries, -1, -1)
}

/**
 * First-letter jump: the next selectable item after `current` whose label
 * starts with `char` (case-insensitive), wrapping around. -1 when none.
 */
export function typeaheadIndex(entries: readonly MenuEntry[], current: number, char: string): number {
    const key = char.toLocaleLowerCase()
    if (!key.trim()) return -1
    const n = entries.length
    for (let step = 1; step <= n; step++) {
        const i = ((current < 0 ? -1 : current) + step + n) % n
        const e = entries[i]
        if (isSelectable(e) && e.label.trim().toLocaleLowerCase().startsWith(key)) return i
    }
    return -1
}
