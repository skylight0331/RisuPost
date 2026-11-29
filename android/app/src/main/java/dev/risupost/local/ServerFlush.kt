package dev.risupost.local

import android.util.Log
import android.webkit.CookieManager
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Asks the server to write its pending database changes to disk now.
 *
 * The server keeps the latest database in memory and persists it a few
 * seconds after the last change. If Android kills the app in that window
 * (low memory, swipe away plus force stop), the process (and the server in
 * it) dies with SIGKILL and the
 * change is lost. The page already calls /api/db/flush when it is hidden, but
 * a WebView's page script can be paused before that request goes out, so the
 * app sends the same request itself when it goes to the background or the
 * system warns about memory. It authenticates with the WebView's session
 * cookie, exactly like the page; without one (nobody logged in) it is skipped.
 */
object ServerFlush {
    private const val TAG = "PocketRisu"

    /** The same request, waited for (not on the main thread): true when the server answered 2xx. */
    fun flushNow(port: Int): Boolean {
        if (port <= 0) return false
        val origin = "http://127.0.0.1:$port"
        val cookie = try { CookieManager.getInstance().getCookie(origin) } catch (_: Exception) { null }
        if (cookie.isNullOrEmpty() || !cookie.contains("risu-session=")) return false
        return try {
            val connection = URL("$origin/api/db/flush").openConnection() as HttpURLConnection
            connection.requestMethod = "POST"
            connection.setRequestProperty("Cookie", cookie)
            connection.connectTimeout = 2_000
            connection.readTimeout = 30_000
            connection.doOutput = true
            connection.setFixedLengthStreamingMode(0)
            connection.outputStream.close()
            val code = connection.responseCode
            connection.disconnect()
            Log.i(TAG, "Flush before update: HTTP $code")
            code in 200..299
        } catch (error: Exception) {
            Log.w(TAG, "Flush before update failed: ${error.message}")
            false
        }
    }

    fun request(port: Int) {
        if (port <= 0) return
        val origin = "http://127.0.0.1:$port"
        val cookie = try {
            CookieManager.getInstance().getCookie(origin)
        } catch (_: Exception) {
            null
        }
        if (cookie.isNullOrEmpty() || !cookie.contains("risu-session=")) return
        thread(name = "pr-flush", isDaemon = true) {
            try {
                val connection = URL("$origin/api/db/flush").openConnection() as HttpURLConnection
                connection.requestMethod = "POST"
                connection.setRequestProperty("Cookie", cookie)
                connection.connectTimeout = 2_000
                connection.readTimeout = 15_000
                connection.doOutput = true
                connection.setFixedLengthStreamingMode(0)
                connection.outputStream.close()
                val code = connection.responseCode
                connection.disconnect()
                Log.i(TAG, "Flush on background: HTTP $code")
            } catch (error: Exception) {
                Log.w(TAG, "Flush on background failed: ${error.message}")
            }
        }
    }
}
