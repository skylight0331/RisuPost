// 0.9.0 R3: the state of one send (sendChatPinned), shared by its stages
// (send/*.ts). These were sendChatPinned's parameters and the locals that more
// than one stage reads; a stage's own temporaries stay local to it. The
// fields keep the old local names so the moved code reads the same.
// Type-only imports: this file stays outside the import cycle.
import type { character, Chat, MessageGenerationInfo, MessagePresetInfo } from "../../storage/database.svelte";
import type { PromptItem } from "../prompt";
import type { ChatTokenizer } from "../../tokenizer";
import type { RotationTurn } from "../request/modelRotation.svelte";
import type { LaneHold } from "../generationPin";
import type { SendTargetRef } from "../sendTarget";
import type { SendTargetSlot } from "./writers";
import type { loadLoreBookV3Prompt } from "../lorebook.svelte";
import type { runTrigger } from "../triggers";
import type { requestChatData } from "../request/request";
import type { OpenAIChat, PinnedRun, SendChatArg } from "../index.svelte";

type LorebookPrompt = Awaited<ReturnType<typeof loadLoreBookV3Prompt>>

export interface SendContext {
    // ─── sendChatPinned's parameters ───────────────────────────────────────
    chatProcessIndex: number
    arg: SendChatArg
    run: PinnedRun
    /** index.svelte.ts module state the stages assign (previewBody / previewFormated). */
    mod: { previewBody: string, previewFormated: OpenAIChat[] }

    // ─── setup (from run) ───────────────────────────────────────────────────
    genKey: string
    generationId: string
    abortSignal: AbortSignal
    hold: LaneHold
    realChatId: string | undefined
    stillOwned: () => boolean
    stopEndsSend: boolean
    owned: <T>(pending: T | PromiseLike<T>) => Promise<T>
    responseStartedAt: number
    selectedChar: number
    selectedChat: number
    currentChar: character
    generationInfo: MessageGenerationInfo | undefined
    stageTimings: {
        stage1Start: number, stage2Start: number, stage3Start: number, stage4Start: number,
        stage1Duration: number, stage2Duration: number, stage3Duration: number, stage4Duration: number,
    }
    sendTarget: SendTargetRef
    relocateSendTarget: () => boolean
    /** The send's chat, found again by id; null when gone or force-released (send/writers.ts). */
    ownTarget: () => SendTargetSlot | null
    /** The slot at the last found indices; throws LaneReleasedError when force-released. */
    target: () => SendTargetSlot
    /** target() that gives null instead of throwing. */
    peekTarget: () => SendTargetSlot | null
    /** ownTarget() without the release check (writes kept after a force release). */
    settleTarget: (opts?: { noAbort?: boolean }) => SendTargetSlot | null
    /** Force-released, and a newer send of the same chat is running (send/writers.ts). */
    superseded: () => boolean
    findCharacterbyIdwithCache: (id: string) => character
    runCurrentChatFunction: (chat: Chat) => Chat
    reformatContent: (data: string) => string
    throwError: (error: string) => void

    // ─── target, model, budget ──────────────────────────────────────────────
    nowChatroom: character
    promptInfo: MessagePresetInfo
    mainModel: string
    /** 0.9.4: the model this send took from the rotation list (send/setup.ts sendPickRotation); absent without rotation. */
    rotation?: {
        models: string[]
        /** Position of the model the send uses now (moves after a 429). */
        index: number
        retryOn429: boolean
        advance: boolean
        /** The turn this send set when it picked (or after a 429), null: it set none. */
        turnSet: RotationTurn | null
    }
    caculatedChatTokens: number
    tokenizer: ChatTokenizer
    currentChat: Chat
    initialTurn?: import('../../chatTools/rpgStateSnapshots').TurnVarSnapshot
    maxContextTokens: number
    maxResponseTokens: number
    presetVisionCapable: boolean
    maxContextSource: string

    // ─── prompt parts ───────────────────────────────────────────────────────
    unformated: {
        main: OpenAIChat[], jailbreak: OpenAIChat[], chats: OpenAIChat[], lorebook: OpenAIChat[], globalNote: OpenAIChat[],
        authorNote: OpenAIChat[], lastChat: OpenAIChat[], description: OpenAIChat[], postEverything: OpenAIChat[], personaPrompt: OpenAIChat[],
    }
    promptTemplate: PromptItem[] | undefined
    usingPromptTemplate: boolean
    baseDescriptionPrompt: OpenAIChat | null
    beforeDescriptionPrompts: OpenAIChat[]
    afterDescriptionPrompts: OpenAIChat[]
    lorepmt: LorebookPrompt
    resolvePosition: (text: string, maxDepth?: number) => string
    injectionLorebooks: LorebookPrompt['actives']
    injectionLorePosSet: Set<string>
    currentTokens: number
    supaMemoryCardUsed: boolean
    positionParser: (text: string, loc: string) => string
    hasCachePoint: boolean
    convertPromptRole: { readonly system: 'system', readonly user: 'user', readonly bot: 'assistant' }
    applyPromptBlockRole: (chats: OpenAIChat[], role?: 'user' | 'bot' | 'system') => void
    getDescriptionPrompts: (role?: 'user' | 'bot' | 'system') => OpenAIChat[]
    chats: OpenAIChat[]
    historyCosts?: number[]
    historyOrigins?: import('../memory/historyOrigins').HistoryOrigins
    triggerResult: Awaited<ReturnType<typeof runTrigger>>
    depthPrompts: LorebookPrompt['actives']

    // ─── request ────────────────────────────────────────────────────────────
    biases: [string, number][]
    formated: OpenAIChat[]
    inputTokens: number
    generationModel: string
    req: Awaited<ReturnType<typeof requestChatData>>

    // ─── reply ──────────────────────────────────────────────────────────────
    result: string
    emoChanged: boolean
    resendChat: boolean
}
