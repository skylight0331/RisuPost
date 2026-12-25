import { initLeaveGuard, suppressUnloadPrompt } from "./ts/leaveGuard";

export { suppressUnloadPrompt };

export function preLoadCheck(){
    initLeaveGuard()
    return true;
}
