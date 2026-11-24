// Set right before a reload the app starts on its own when nothing would be
// lost (session handoff, device sync), so the browser's leave prompt does not
// turn that reload into a question.
let unloadPromptSuppressed = false

export function suppressUnloadPrompt(){
    unloadPromptSuppressed = true
}

export function preLoadCheck(){
    //Add beforeunload event listener to prevent the user from leaving the page
    window.addEventListener('beforeunload', (e) => {
        if (unloadPromptSuppressed) return
        e.preventDefault()
        //legacy browser
        e.returnValue = true
    })

    return true;
}
