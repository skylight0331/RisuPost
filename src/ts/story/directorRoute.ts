// The same selector follows the active chat's legacy, preset or plugin binding.
// Store the slot only. Never duplicate the preset, server URL or API key in a book.
export const directorRoutes = {
    submodel: ['보조 모델', 'Submodel'],
    model: ['주 모델', 'Main model'],
    otherAx: ['기타 보조 모델', 'Other auxiliary'],
    emotion: ['감정 모델', 'Emotion model'],
    translate: ['번역 모델', 'Translation model']
} as const
export type DirectorRoute = keyof typeof directorRoutes
export function directorRoute(value: unknown): DirectorRoute {
    return typeof value === 'string' && Object.hasOwn(directorRoutes, value) ? (value as DirectorRoute) : 'submodel'
}
