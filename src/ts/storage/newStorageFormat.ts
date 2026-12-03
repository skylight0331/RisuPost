// 0.8.6 guard, page side. A data folder that RisuPost 0.9.0 or later moved
// to its new storage format has no `database/database.bin`; this version's
// server then refuses every database read and write with
// `409 { code: "NEW_STORAGE_FORMAT" }` (server/rust/crates/server/src/storage_format.rs)
// instead of serving an empty database. bootstrap.ts stops on it and shows
// NewStorageFormatScreen: no fresh database, no save loop.

export const NEW_STORAGE_FORMAT_CODE = 'NEW_STORAGE_FORMAT'

export class NewStorageFormatError extends Error {
    readonly code = NEW_STORAGE_FORMAT_CODE
    constructor(message = 'The data was moved to a newer storage format (RisuPost 0.9.0 or later).') {
        super(message)
        this.name = 'NewStorageFormatError'
        Object.setPrototypeOf(this, NewStorageFormatError.prototype)
    }
}

export function isNewStorageFormatError(error: unknown): error is NewStorageFormatError {
    return error instanceof NewStorageFormatError
        || (typeof error === 'object' && error !== null && (error as { code?: unknown }).code === NEW_STORAGE_FORMAT_CODE)
}

/** The guard's refusal as an error, or null for any other response. Does not consume `response`. */
export async function newStorageFormatErrorFrom(response: Response): Promise<NewStorageFormatError | null> {
    if (response.status !== 409) return null
    try {
        const data = await response.clone().json()
        if (data?.code !== NEW_STORAGE_FORMAT_CODE) return null
        return new NewStorageFormatError(typeof data.error === 'string' ? data.error : undefined)
    } catch {
        return null
    }
}
