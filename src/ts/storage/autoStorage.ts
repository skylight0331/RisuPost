import { standaloneWeb } from '../web/standalone'
import {
    NodeStorage,
    type PatchItemResult,
    type ExportBackupOptions,
    type AssetManifestDescriptor,
    type AssetManifestOperation,
} from "./nodeStorage"

export class AutoStorage{
    isAccount:boolean = false

    realStorage:NodeStorage

    async setItem(key:string, value:Uint8Array, etag?:string):Promise<string|null> {
        await this.realStorage.setItem(key, value, etag)
        return null
    }
    async getItem(key:string, boot = false):Promise<Buffer> {
        return await this.realStorage.getItem(key, boot)
    }
    confirmBootRead(bytes: Uint8Array, valid: boolean): boolean {
        return this.realStorage.confirmBootRead?.(bytes, valid) ?? false
    }
    async keys(prefix: string = ''):Promise<string[]>{
        await this.Init()
        return await this.realStorage.keys(prefix)
    }
    async removeItem(key:string){
        return await this.realStorage.removeItem(key)
    }

    async checkAccountSync(){
        return false
    }

    async Init(){
        if(!this.realStorage){
            if (standaloneWeb) {
                const { BrowserStorage } = await import('../web/storage')
                this.realStorage ??= new BrowserStorage()
            } else {
                this.realStorage = new NodeStorage()
            }
        }
    }

    async createAuth(forceRefresh = false): Promise<string> {
        await this.Init()
        return this.realStorage.createAuth(forceRefresh)
    }

    async authFetch(input: RequestInfo | URL, init: RequestInit = {}, retry = true, transientRetry = true): Promise<Response> {
        await this.Init()
        return this.realStorage.authFetch(input, init, retry, transientRetry)
    }

    async getSessionId(): Promise<string> {
        await this.Init()
        return this.realStorage.getSessionId()
    }

    async downloadBackupExport(opts?: ExportBackupOptions) {
        await this.Init()
        return this.realStorage.downloadBackupExport(opts)
    }

    async settingsBackupEstimate() {
        await this.Init()
        return this.realStorage.settingsBackupEstimate()
    }

    async importBackup(file: Blob, onProgress?: (loaded: number, total: number, phase?: string) => void) {
        await this.Init()
        return this.realStorage.importBackup(file, onProgress)
    }

    async importBackupFromLocalToken(token: string, totalSize: number, onProgress?: (loaded: number, total: number, phase?: string) => void) {
        await this.Init()
        return this.realStorage.importBackupFromLocalToken(token, totalSize, onProgress)
    }

    async patchItem(key: string, patchData: { patch: any[], expectedHash: string }): Promise<PatchItemResult> {
        return await this.realStorage.patchItem(key, patchData)
    }

    /** Writer-lock state for the reload-on-return check (see NodeStorage). */
    async getWriterLockState() {
        await this.Init()
        return this.realStorage.getWriterLockState()
    }

    /** Takes the writer lock for this tab's next page load (see NodeStorage). */
    async claimWriterLock() {
        await this.Init()
        return this.realStorage.claimWriterLock()
    }

    /** Get cached boot flags returned by combined native shell login, if any. */
    getBootFlags() {
        return this.realStorage?.getBootFlags?.() ?? null
    }

    /** Get the last known ETag for database.bin */
    getDbEtag(): string | null {
        return this.realStorage._lastDbEtag
    }

    /** Update cached ETag for database.bin */
    setDbEtag(etag: string | null) {
        this.realStorage.setDbEtag(etag)
    }

    listItem = this.keys

    // ── Bulk asset operations ──────────────────────────────────────────────────
    async getItems(keys: string[]) { return this.realStorage.getItems(keys) }
    async setItems(entries: {key: string, value: Uint8Array}[]) { return this.realStorage.setItems(entries) }

    // ── Plugin storage (server kv, per key) ───────────────────────────────────
    async getPluginStorageIndex() { await this.Init(); return this.realStorage.getPluginStorageIndex() }
    async getPluginStorageAll(onEntry: (key: string, text: string) => void) { await this.Init(); return this.realStorage.getPluginStorageAll(onEntry) }

    // ── Lazy asset-reference manifests ────────────────────────────────────────
    async getAssetManifestPage(manifest: string | AssetManifestDescriptor, options?: { offset?: number; limit?: number; search?: string }) {
        await this.Init()
        return this.realStorage.getAssetManifestPage(manifest, options)
    }
    async getAssetManifestOwner(ownerKind: string, ownerId: string) {
        await this.Init()
        return this.realStorage.getAssetManifestOwner(ownerKind, ownerId)
    }
    async getAllAssetManifestItems(manifest: AssetManifestDescriptor) {
        await this.Init()
        return this.realStorage.getAllAssetManifestItems(manifest)
    }
    async resolveAssetManifestNames(
        owners: Array<{ kind?: string; ownerId?: string; manifestId?: string; fuzzy?: boolean }>,
        names: string[],
        maxDistance: number,
    ) {
        await this.Init()
        return this.realStorage.resolveAssetManifestNames(owners, names, maxDistance)
    }
    async editAssetManifest(
        ownerKind: string,
        ownerId: string,
        expectedManifestId: string,
        operations: AssetManifestOperation[],
    ) {
        await this.Init()
        return this.realStorage.editAssetManifest(ownerKind, ownerId, expectedManifestId, operations)
    }

    // ── Server-side backup ─────────────────────────────────────────────────────
    async saveServerBackup(onProgress?: (current: number, total: number, bytes: number, totalBytes: number) => void) { await this.Init(); return this.realStorage.saveServerBackup(onProgress) }
    async listServerBackups() { await this.Init(); return this.realStorage.listServerBackups() }
    async restoreServerBackup(filename: string, onProgress?: (bytes: number, totalBytes: number) => void) { await this.Init(); return this.realStorage.restoreServerBackup(filename, onProgress) }
    async deleteServerBackup(filename: string) { await this.Init(); return this.realStorage.deleteServerBackup(filename) }
    async downloadServerBackup(filename: string) { await this.Init(); return this.realStorage.downloadServerBackup(filename) }

    // ── RisuAI account import ─────────────────────────────────────────────────
    async getRisuAccountImportConfig() { await this.Init(); return this.realStorage.getRisuAccountImportConfig() }
    async getRisuAccountImportStatus() { await this.Init(); return this.realStorage.getRisuAccountImportStatus() }
    async prepareRisuAccountImport(token: string, id: string) { await this.Init(); return this.realStorage.prepareRisuAccountImport(token, id) }
    async startRisuAccountDownload() { await this.Init(); return this.realStorage.startRisuAccountDownload() }
    async cancelRisuAccountImport() { await this.Init(); return this.realStorage.cancelRisuAccountImport() }
    async applyRisuAccountImport() { await this.Init(); return this.realStorage.applyRisuAccountImport() }

    // ── Save-folder migration ─────────────────────────────────────────────────
    async scanSaveFolder(folderPath?: string) { await this.Init(); return this.realStorage.scanSaveFolder(folderPath) }
    async executeSaveFolderImport(folderPath?: string) { await this.Init(); return this.realStorage.executeSaveFolderImport(folderPath) }
    async uploadSaveFolderZip(file: Blob, onProgress?: (loaded: number, total: number) => void) { await this.Init(); return this.realStorage.uploadSaveFolderZip(file, onProgress) }
    async scanCleanup() { await this.Init(); return this.realStorage.scanCleanup() }
    async executeCleanup() { await this.Init(); return this.realStorage.executeCleanup() }
}
