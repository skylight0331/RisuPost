type NamedModel = { id: string; name: string }
type ModelSource = {
    modelPresets?: readonly NamedModel[]
    customModels?: readonly NamedModel[]
}
export type PluginModelEntry = NamedModel & { kind: 'plugin' | 'custom' | 'preset' | 'builtin' }

// Construct plain data at the permission boundary. In particular never spread
// a custom model (key, url) or a preset (profile, credentials, user values).
export function pluginModelList(
    db: ModelSource,
    plugins: readonly NamedModel[],
    builtins: readonly NamedModel[],
): PluginModelEntry[] {
    const entries: PluginModelEntry[] = []
    const seen = new Set<string>()
    function append(kind: PluginModelEntry['kind'], items: readonly NamedModel[] = []) {
        for (const item of items) {
            const id = item?.id
            if (typeof id !== 'string' || !id.trim()) continue
            // Preset ids live in a separate namespace from staticModel.
            const key = (kind === 'preset' ? 'p:' : 'm:') + id
            if (seen.has(key)) continue
            seen.add(key)
            const name = typeof item.name === 'string' && item.name.trim() ? item.name : id
            entries.push({ kind, id, name })
        }
    }
    append('plugin', plugins)
    append('custom', db.customModels)
    append('preset', db.modelPresets)
    append('builtin', builtins)
    return entries
}

// getModelInfo otherwise treats unknown IDs as generic OpenAI-compatible
// models. Never send a deleted plugin/custom model request to that fallback.
export function missingRegisteredModel(
    id: string | undefined,
    db: ModelSource,
    plugins: readonly NamedModel[],
): boolean {
    if (id?.startsWith('pluginmodel:::')) return !plugins.some(model => model.id === id)
    if (id?.startsWith('xcustom:::')) return !db.customModels?.some(model => model.id === id)
    return false
}
