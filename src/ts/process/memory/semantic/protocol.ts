import type { SemanticHit, SemanticInput } from './documents'

export type Job =
    | { type: 'open', room: string, install: boolean }
    | { type: 'add', batch: SemanticInput[] }
    | { type: 'drop', keys: string[] }
    | { type: 'query', text: string }

export type IndexSummary = { count: number, passages: number }
export type Reply = IndexSummary & {
    entries?: [key: string, stamp: string, passages: number][]
    hits?: SemanticHit[]
}
export type WorkerResult =
    | { seq: number, progress: number }
    | { seq: number, error: string }
    | { seq: number, reply: Reply }
