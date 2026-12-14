// Deliver even a same-task open/close. Clear the callback before invoking it
// so the field can safely start another session from its change handler.
export class PopupEditorState {
    private visible = $state(false)
    private callback: ((value: string) => void) | undefined
    value = $state('')
    mode = $state<'default'>('default')
    language = $state('markdown')

    get open() { return this.visible }
    set open(next: boolean) {
        this.visible = next
        if (!next) {
            const callback = this.callback
            this.callback = undefined
            callback?.(this.value)
        }
    }

    onDismiss(callback: (value: string) => void) {
        const listener = (value: string) => callback(value)
        this.callback = listener
        return () => {
            if (this.callback === listener) this.callback = undefined
        }
    }
}
