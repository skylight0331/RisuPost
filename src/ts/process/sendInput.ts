// The input step of a send from the chat screen (Send pressed with text):
// a "/" command, or the input trigger, the editinput script and the user's
// message pushed into the chat. Moved from DefaultChatScreen.svelte sendMain
// (0.9.0 R3) so it can be tested; it runs inside runPinned, in the chat's turn
// at the send lock, with that turn's hold.
//
// Everything here belongs to the send (`hold`): Stop force-releases the hold
// (stopPreparing) and then nothing more of it may run or write. The input
// trigger gets the hold as its owner, so an effect that waits (an input
// dialog, a request) and wakes after Stop ends there instead of writing back
// a copy of the character taken when the trigger started (0.9.0 verify D1).
import { DBState } from "../stores.svelte";
import { LaneReleasedError, type LaneHold } from "./generationPin";
import { locateSendTarget, type SendTargetRef } from "./sendTarget";
import { processMultiCommand } from "./command";
import { runTrigger } from "./triggers";
import { processScript } from "./scripts";

export async function runSendInputStep(
    hold: LaneHold,
    input: string,
    target: SendTargetRef,
    targetIndex: { charIndex: number, chatIndex: number },
    clearComposer: () => void,
): Promise<'send' | 'done'> {
    // After an await: force-released meanwhile, nothing more
    // may be written for it.
    const owned = async <T,>(pending: T | PromiseLike<T>): Promise<T> => {
        const value = await pending
        if(hold.lane.dead) throw new LaneReleasedError()
        return value
    }
    if(input.startsWith('/')){
        const commandProcessed = await owned(processMultiCommand(input, hold))
        if(commandProcessed !== false){
            clearComposer()
            return 'done' as const
        }
    }

    const found = locateSendTarget(DBState.db.characters ?? [], target, targetIndex)
    const char = found ? DBState.db.characters[found.charIndex] : null
    const chat = found ? char?.chats?.[found.chatIndex] : null
    // The chat was deleted (or replaced) meanwhile: nothing to send to.
    if(!char || !chat || chat._placeholder) return 'done' as const
    let cha = chat.message

    if(input === ''){
        if(cha.length === 0 || cha[cha.length - 1].role !== 'user'){
            if(DBState.db.useSayNothing){
                cha.push({
                    role: 'user',
                    data: '*says nothing*',
                    name: null
                })
            }
        }
    }
    else{
        if(char.type === 'character'){
            let triggerResult = await owned(runTrigger(char,'input', {chat: chat, owner: hold}))
            if(triggerResult){
                cha = triggerResult.chat.message
            }

            cha.push({
                role: 'user',
                data: await owned(processScript(char,input,'editinput', {}, hold)),
                time: Date.now(),
                name: null
            })
        }
        else{
            cha.push({
                role: 'user',
                data: input,
                time: Date.now(),
                name: null
            })
        }
    }
    clearComposer()
    chat.message = cha
    return 'send' as const
}
