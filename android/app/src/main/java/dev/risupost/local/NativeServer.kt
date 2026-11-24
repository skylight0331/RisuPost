package dev.risupost.local

/**
 * The RisuPost server (Rust, server/rust/crates/android), loaded from the
 * APK's lib/<abi>/librisupost_android.so. It runs on its own threads inside
 * this process; its log goes to logcat with the tag "RisuPost".
 */
object NativeServer {
    init {
        System.loadLibrary("risupost_android")
    }

    /**
     * Starts the server (or returns the port of the one already running).
     * Blocks until it listens. Throws IllegalStateException with the reason
     * when it cannot start.
     *
     * The screen comes from the zip at [appZipOffset] in [appZip] (length
     * [appZipLength], < 0 = to the end), or with [appZip] "" from
     * appRoot/dist on disk.
     */
    @JvmStatic
    external fun start(
        dataDir: String,
        appRoot: String,
        appZip: String,
        appZipOffset: Long,
        appZipLength: Long,
        port: Int,
        shellToken: String,
        deviceName: String,
    ): Int

    /**
     * Saves pending changes, checkpoints the database and stops. True when
     * that finished within [timeoutMs]; otherwise it keeps going in the
     * background and the next [start] waits for it.
     */
    @JvmStatic
    external fun stop(timeoutMs: Long): Boolean

    /** Memory pressure (an onTrimMemory level): hands freed heap back to the system. */
    @JvmStatic
    external fun trimMemory(level: Int)

    /** The screen is showing or not; heavy optional server work waits while it is hidden. */
    @JvmStatic
    external fun setScreenVisible(visible: Boolean)

    /** [trimMemory] / [setScreenVisible], tolerating a library built before they existed. */
    fun tryCall(what: String, call: () -> Unit) {
        try {
            call()
        } catch (error: Throwable) {
            android.util.Log.w("PocketRisu", "NativeServer.$what is not in this build of the library")
        }
    }
}
