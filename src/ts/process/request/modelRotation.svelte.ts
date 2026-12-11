// 0.9.4: main model rotation. The list and its switches live in the database
// (db.modelRotation, saved with bot presets); whose turn it is lives on this
// device only (memory + localStorage), so taking a turn never writes the
// database (no save, no sync traffic per message).
//
// Rules (send/setup.ts picks and takes the turn, request.ts retries):
// - A send takes the next model of the list and uses it for the whole send
//   (token counting, prompt shape, the request). A reroll is a new send.
// - Continue keeps the model that wrote the reply it continues when that model
//   is still in the list; otherwise the model whose turn it is now (the last
//   one used), and the turn does not move.
// - Prompt previews and token counts never move the turn.
// - A send that really goes out takes its turn the moment it picks
//   (takeRotationTurn), so two sends started together get different models.
//   A resend / auto-continue started by a send keeps that send's model.
// - Other tabs and windows of this browser follow through the storage event.
// - Only the main request of a classic-model chat rotates: aux requests
//   (memory, translation, emotion, ...), the sub model, task models and chats
//   bound to a model preset are never touched.
// - A 429 (retryOn429) sends the same prompt to the next models of the list,
//   each model id at most once per send; the turn then follows the model that
//   answered.
import type { ModelRotationSettings } from 'src/ts/storage/databaseTypes'

export const MODEL_ROTATION_TURN_KEY = 'risupost-model-rotation-turn'

export interface RotationTurn {
    /** The model the last rotated send used (undefined: none yet). */
    last?: string
    /** Its position in the list at that time. */
    index: number
}

export function normalizeModelRotation(value: unknown): ModelRotationSettings {
    const v = (value && typeof value === 'object') ? value as Partial<ModelRotationSettings> : {}
    return {
        enabled: v.enabled === true,
        models: Array.isArray(v.models) ? v.models.filter((m): m is string => typeof m === 'string' && m !== '') : [],
        retryOn429: v.retryOn429 === true,
    }
}

/** The models a send rotates through, or [] when rotation is off (off, or fewer than two models). */
export function activeRotationModels(value: unknown): string[] {
    const s = normalizeModelRotation(value)
    return s.enabled && s.models.length >= 2 ? s.models : []
}

function readTurn(): RotationTurn {
    try {
        const raw = localStorage.getItem(MODEL_ROTATION_TURN_KEY)
        if (!raw) return { index: -1 }
        const v = JSON.parse(raw)
        return {
            last: typeof v?.last === 'string' ? v.last : undefined,
            index: Number.isInteger(v?.index) ? v.index : -1,
        }
    } catch {
        return { index: -1 }
    }
}

/** This device's turn (reactive: the settings screen shows the next model). */
export const rotationTurn = $state<RotationTurn>(readTurn())

/** Reads the turn again from localStorage (another tab may have moved it). */
export function refreshRotationTurn(): void {
    const t = readTurn()
    rotationTurn.last = t.last
    rotationTurn.index = t.index
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', (e) => {
        if (e.key === MODEL_ROTATION_TURN_KEY || e.key === null) refreshRotationTurn()
    })
}

export function setRotationTurn(model: string, index: number): void {
    rotationTurn.last = model
    rotationTurn.index = index
    try {
        localStorage.setItem(MODEL_ROTATION_TURN_KEY, JSON.stringify({ last: model, index }))
    } catch { /* storage full or blocked: this page only */ }
}

/** Position of the model whose turn it is now (the last one used), or -1. */
export function currentTurnIndex(models: readonly string[], turn: RotationTurn): number {
    if (models.length === 0 || turn.last === undefined) return -1
    if (models[turn.index] === turn.last) return turn.index
    return models.indexOf(turn.last)
}

/**
 * Position of the next model. The list may have changed since the last send:
 * the last model is looked up by id (its old position first, for lists with
 * the same model twice); when it was removed, the model now at its old
 * position goes next.
 */
export function nextTurnIndex(models: readonly string[], turn: RotationTurn): number {
    const n = models.length
    if (n === 0) return -1
    const current = currentTurnIndex(models, turn)
    if (current !== -1) return (current + 1) % n
    if (turn.last !== undefined && turn.index >= 0) return turn.index % n
    return 0
}

export interface RotationPick {
    model: string
    index: number
    /** Move the turn to this model once the request is actually sent. */
    advance: boolean
}

/**
 * The model a send uses. `preview`: nothing is sent (prompt preview, token
 * count) — the next model, without moving the turn. `continueModel`: the
 * reply being continued was written by this list position (-1: unknown).
 */
export function pickRotationModel(models: readonly string[], turn: RotationTurn, opts: { preview?: boolean, continueIndex?: number } = {}): RotationPick | null {
    if (models.length < 2) return null
    if (opts.continueIndex !== undefined) {
        let index = opts.continueIndex >= 0 && opts.continueIndex < models.length ? opts.continueIndex : currentTurnIndex(models, turn)
        if (index === -1) index = nextTurnIndex(models, turn)
        return { model: models[index], index, advance: false }
    }
    const index = nextTurnIndex(models, turn)
    return { model: models[index], index, advance: !opts.preview }
}

/**
 * Picks a send's model and, when the send really goes out (pick.advance),
 * moves the turn right away, in the same synchronous step: a second send
 * started meanwhile sees the moved turn. Returns the turn it set (or null:
 * not moved), to hand to followRotationTurn after a 429.
 */
export function takeRotationTurn(models: readonly string[], opts: { preview?: boolean, continueIndex?: number } = {}): { pick: RotationPick, set: RotationTurn | null } | null {
    refreshRotationTurn()
    const pick = pickRotationModel(models, rotationTurn, opts)
    if (!pick) return null
    if (!pick.advance) return { pick, set: null }
    setRotationTurn(pick.model, pick.index)
    return { pick, set: { last: pick.model, index: pick.index } }
}

/**
 * After a 429 moved a send to `model`: the turn follows it, but only when it
 * still is what that send set (`expected`). When another send (or tab) has
 * moved it since, it is left alone, never put back. Returns the new turn
 * when it moved (the send's next `expected`), else null.
 */
export function followRotationTurn(expected: RotationTurn | null, model: string, index: number): RotationTurn | null {
    if (!expected) return null
    refreshRotationTurn()
    if (rotationTurn.last !== expected.last || rotationTurn.index !== expected.index) return null
    setRotationTurn(model, index)
    return { last: model, index }
}

/**
 * The models to try after `startIndex` answered 429, in list order, one lap,
 * each model id once (the one that failed and repeats of it are skipped).
 */
export function retryOrder(models: readonly string[], startIndex: number): { model: string, index: number }[] {
    const n = models.length
    const tried = new Set<string>([models[startIndex]])
    const out: { model: string, index: number }[] = []
    for (let k = 1; k < n; k++) {
        const index = (startIndex + k) % n
        const model = models[index]
        if (tried.has(model)) continue
        tried.add(model)
        out.push({ model, index })
    }
    return out
}

/** What a send hands to the request layer (requestChatData `rotation`). */
export interface RotationRequest {
    /** The list as it was when the send picked its model. */
    models: string[]
    /** Position of the model the send picked (its main model). */
    index: number
    retryOn429: boolean
    /** The request moved to another model of the list after a 429. */
    onSwitch?: (from: string, to: string, index: number) => void
}
