package dev.risupost.local

import android.content.Context
import android.content.pm.ApplicationInfo
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.zip.ZipInputStream

/**
 * Lays out what the server needs on disk.
 *
 * The screen (dist/) ships as assets/payload.zip, stored uncompressed in the
 * APK (build.gradle.kts noCompress "zip"). The server normally reads it in
 * place: [Layout.zip] is that byte range of the APK file (Config.app_zip).
 * Only when that does not work (the asset is not a plain range of the APK,
 * or the server cannot read it) the zip is unpacked into
 * filesDir/app/<payloadId>/ as up to 0.4.0's first builds, see [unpack].
 *
 * The user's data lives in filesDir/data (the Node server's working
 * directory up to 0.3.1, so an update opens the same data). Nothing here
 * touches it.
 */
object AppFiles {
    private const val TAG = "PocketRisu"

    /** payload.zip as a byte range of the installed APK. */
    class ZipSource(val path: String, val offset: Long, val length: Long)

    class Layout(val dataDir: File, val tempDir: File, val zip: ZipSource?)

    /** Debug builds only: this file in cacheDir makes [prepare] hand out a wrong offset (fallback test). */
    private const val TEST_BAD_ZIP = "risupost-test-bad-zip"

    fun prepare(context: Context): Layout {
        // Left behind by the Node runtime (0.3.1 and earlier).
        File(context.filesDir, "runtime").takeIf { it.exists() }?.deleteRecursively()
        File(context.cacheDir, "node-tmp").takeIf { it.exists() }?.deleteRecursively()
        val dataDir = File(context.filesDir, "data").apply { mkdirs() }
        val tempDir = File(context.cacheDir, "tmp").apply { mkdirs() }
        return Layout(dataDir, tempDir, zipSource(context))
    }

    /** Where unpacked payloads live; also the app root handed to the server. */
    fun appRoot(context: Context): File = File(context.filesDir, "app")

    private fun zipSource(context: Context): ZipSource? = try {
        context.assets.openFd("payload.zip").use { fd ->
            // ABI-split APKs are complete APKs; in an app bundle install the
            // assets sit in the base APK, which sourceDir names.
            val apk = context.applicationInfo.sourceDir
            var offset = fd.startOffset
            val debuggable = (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
            if (debuggable && File(context.cacheDir, TEST_BAD_ZIP).exists()) {
                Log.w(TAG, "Test: handing the server a wrong payload offset")
                offset += 1
            }
            ZipSource(apk, offset, fd.length)
        }
    } catch (error: Exception) {
        // openFd fails when the asset is stored compressed.
        Log.w(TAG, "payload.zip is not readable in place (${error.message}); it will be unpacked")
        null
    }

    /**
     * The server serves the screen from the APK: earlier unpacked payloads
     * (0.3.1's held server/ and node_modules/ too, ~150 MB) are not needed.
     */
    fun dropUnpacked(context: Context) {
        val root = appRoot(context)
        if (!root.exists()) return
        val started = System.currentTimeMillis()
        root.deleteRecursively()
        Log.i(TAG, "Removed unpacked program files in ${System.currentTimeMillis() - started} ms")
    }

    private fun payloadInfo(context: Context): JSONObject =
        JSONObject(context.assets.open("payload.json").bufferedReader().use { it.readText() })

    /**
     * Fallback: unpacks payload.zip once per payload into
     * filesDir/app/<payloadId>/ and returns that folder (the server's app root).
     *
     * @param onProgress called with 0..100 while a new payload is being
     *   unpacked; not called when it is already there.
     */
    @Throws(IOException::class)
    fun unpack(context: Context, onProgress: (Int) -> Unit = {}): File {
        val info = payloadInfo(context)
        val id = info.getString("id")
        val root = appRoot(context)
        val target = File(root, id)
        if (File(target, ".complete").isFile) return target

        // stage.py records the entry count; without it progress just stays at 0.
        val total = info.optInt("files", 0)
        var reported = -1
        onProgress(0)
        val started = System.currentTimeMillis()
        // Also removes earlier payloads (0.3.1's held server/ and node_modules/).
        root.deleteRecursively()
        val staging = File(root, "$id.partial")
        staging.mkdirs()
        val stagingPath = staging.canonicalPath + File.separator
        var count = 0
        ZipInputStream(context.assets.open("payload.zip").buffered(1 shl 16)).use { zip ->
            val buffer = ByteArray(1 shl 16)
            while (true) {
                val entry = zip.nextEntry ?: break
                val out = File(staging, entry.name)
                if (!out.canonicalPath.startsWith(stagingPath)) {
                    throw IOException("Unsafe path in payload: ${entry.name}")
                }
                if (entry.isDirectory) {
                    out.mkdirs()
                    continue
                }
                out.parentFile?.mkdirs()
                out.outputStream().use { stream ->
                    while (true) {
                        val read = zip.read(buffer)
                        if (read < 0) break
                        stream.write(buffer, 0, read)
                    }
                }
                count++
                if (total > 0) {
                    val percent = minOf(99, count * 100 / total)
                    if (percent != reported) {
                        reported = percent
                        onProgress(percent)
                    }
                }
            }
        }
        if (!staging.renameTo(target)) throw IOException("Could not activate payload at $target")
        File(target, ".complete").writeText(id)
        onProgress(100)
        Log.i(TAG, "Unpacked payload $id: $count files in ${System.currentTimeMillis() - started} ms")
        return target
    }
}
