// runTrigger's condition check for one trigger (0.9.0 R4), moved verbatim:
// `pass` starts true and the loop below is the old one.
import type { TriggerRun } from "./types";
import { risuChatParser } from "../../parser/parser.svelte";
import type { triggerscript } from "../triggers";

export function triggerConditionsPass(run: TriggerRun, trigger: triggerscript): boolean {
    let pass = true
    for(const condition of trigger.conditions){
        if(condition.type === 'var' || condition.type === 'chatindex' || condition.type === 'value'){
            let varValue =  (condition.type === 'var') ? (run.getVar(condition.var) ?? 'null') :
                            (condition.type === 'chatindex') ? (run.chat.message.length.toString()) :
                            (condition.type === 'value') ? condition.var : null
                            
            if(varValue === undefined || varValue === null){
                pass = false
                break
            }
            else{
                const conditionValue = risuChatParser(condition.value,{chara:run.char})
                varValue = risuChatParser(varValue,{chara:run.char})
                switch(condition.operator){
                    case 'true': {
                        if(varValue !== 'true' && varValue !== '1'){
                            pass = false
                        }
                        break
                    }
                    case '=':
                        if(varValue !== conditionValue){
                            pass = false
                        }
                        break
                    case '!=':
                        if(varValue === conditionValue){
                            pass = false
                        }
                        break
                    case '>':
                        if(Number(varValue) <= Number(conditionValue)){
                            pass = false
                        }
                        break
                    case '<':
                        if(Number(varValue) >= Number(conditionValue)){
                            pass = false
                        }
                        break
                    case '>=':
                        if(Number(varValue) < Number(conditionValue)){
                            pass = false
                        }
                        break
                    case '<=':
                        if(Number(varValue) > Number(conditionValue)){
                            pass = false
                        }
                        break
                    case 'null':
                        if(varValue !== 'null'){
                            pass = false
                        }
                        break
                }
            }
        }
        else if(condition.type === 'exists'){
            const conditionValue = risuChatParser(condition.value,{chara:run.char})
            const val = risuChatParser(conditionValue,{chara:run.char})
            let da =  run.chat.message.slice(0-condition.depth).map((v)=>v.data).join(' ')
            if(condition.type2 === 'strict'){
                pass = da.split(' ').includes(val)
            }
            else if(condition.type2 === 'loose'){
                pass = da.toLowerCase().includes(val.toLowerCase())
            }
            else if(condition.type2 === 'regex'){
                pass = new RegExp(val).test(da)
            }
        }
        if(!pass){
            break
        }
    }
    return pass
}
