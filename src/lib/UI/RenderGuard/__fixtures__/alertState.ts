import { writable } from 'svelte/store'
export const askStore = writable<{ type: string, msg: any }>({ type: 'none', msg: '' })
