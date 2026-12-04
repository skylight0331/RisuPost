// Shared types of runTrigger and its effect handlers (0.9.0 R4). Type-only
// imports plus one constant, so this file stays outside the import cycle.
import type { Chat, character } from "../../storage/database.svelte";
import type { parseKeyValue } from "../../util";
import type { additonalSysPrompt, runTrigger, triggerEffect, triggerscript } from "../triggers";

type RunTriggerMode = Parameters<typeof runTrigger>[1]
type RunTriggerArg = Parameters<typeof runTrigger>[2]

// What a handler returns when the old case body ended runTrigger with a bare
// `return` (runTrigger then returns undefined, skipping the remaining effects,
// the remaining triggers and the code after the loop).
export const TRIGGER_EXIT: unique symbol = Symbol('triggerExit')

// The state runTrigger's effect cases shared: these were runTrigger's
// parameters, locals and helper functions (helpers: run.ts).
export interface TriggerRun {
    char: character
    mode: RunTriggerMode
    arg: RunTriggerArg
    varChanged: boolean
    stopSending: boolean
    sendAIprompt: boolean
    additonalSysPrompt: additonalSysPrompt
    defaultVariables: ReturnType<typeof parseKeyValue>
    ownerChaId: string
    ownerChatId: string | undefined
    chat: Chat
    currentChat: Chat | undefined
    tempVars: Record<string, string>
    localVarScopes: Record<number, Record<string, string>>[]
    currentIndent: number
    ownerCharIndex(): number
    ownerChatIndex(c: character): number
    ownerChat(): Chat | undefined
    setOwnerCharacter(value: character): void
    getLocalVar(key: string): string | null
    setLocalVar(key: string, value: string, indent: number): boolean
    declareLocalVar(key: string, value: string, indent: number): void
    clearLocalVarsAtIndent(indent: number): void
    getVar(key: string): string
    setVar(key: string, value: string): boolean
}

// The per-trigger loop state of runTrigger: the trigger, the effect index
// (handlers move it to jump), and the per-trigger counters (`tempVars` there,
// a different object from TriggerRun.tempVars).
export interface TriggerEffectCtx {
    trigger: triggerscript
    index: number
    tempVars: Record<string, number>
}

// The effect type a `case` label narrowed `effect` to.
export type EffectOf<T extends string> = triggerEffect extends infer E
    ? E extends { type: infer K } ? (T extends K ? E : never) : never
    : never

export type TriggerEffectHandler = (run: TriggerRun, ctx: TriggerEffectCtx, effect: any) => unknown
