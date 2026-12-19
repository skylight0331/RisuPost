package dev.risupost.local

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.util.Base64
import android.util.Log
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.RandomAccessFile
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread

/**
 * The page's `RisuPostApp` interface (src/ts/native/shell.ts): generation
 * notifications, and files opened or shared with the app, which are copied to
 * the cache and read by the page in base64 chunks.
 */
class AppBridge(private val activity: Activity, private val currentWebView: () -> WebView) {

    /** The activity's WebView now; MainActivity replaces it when its renderer dies. */
    private val webView: WebView get() = currentWebView()


    companion object {
        private const val TAG = "PocketRisu"
        const val NAME = "RisuPostApp"
        const val REQUEST_NOTIFICATIONS = 2
        private const val CHANNEL = "responses"
        private const val NOTIFICATION_ID = 2
        private const val MAX_CHUNK = 4 * 1024 * 1024
        // .risupreset: the older preset file; it arrives through the
        // application/octet-stream filter and the page imports it like .risup.
        private val EXTENSIONS = setOf("charx", "risum", "risup", "risupreset", "png")
    }

    private class Incoming(val id: String, val name: String, val file: File)

    private val main = Handler(Looper.getMainLooper())
    private val incoming = ConcurrentHashMap<String, Incoming>()
    private val taken = ConcurrentHashMap.newKeySet<String>()
    private val incomingDir = File(activity.cacheDir, "incoming")
    @Volatile var inFront = false
    /** MainActivity: the page reports whether it is generating (or otherwise busy). */
    @Volatile var onBusy: ((Boolean) -> Unit)? = null

    init {
        // Left behind by an earlier run.
        incomingDir.listFiles()?.forEach { it.delete() }
    }

    // ---- notifications ----

    @JavascriptInterface
    fun notify(title: String, body: String) {
        if (inFront) return
        if (Build.VERSION.SDK_INT >= 33 &&
            activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val manager = activity.getSystemService(NotificationManager::class.java) ?: return
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL, "Responses", NotificationManager.IMPORTANCE_DEFAULT)
            )
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 23) PendingIntent.FLAG_IMMUTABLE else 0)
        val open = PendingIntent.getActivity(
            activity, 2,
            Intent(activity, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            flags,
        )
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(activity, CHANNEL)
        else @Suppress("DEPRECATION") Notification.Builder(activity)
        val notification = builder
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle(title.ifBlank { "RisuPost" }.take(80))
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setCategory(Notification.CATEGORY_MESSAGE)
            .apply {
                if (Build.VERSION.SDK_INT < 26) {
                    @Suppress("DEPRECATION")
                    setDefaults(Notification.DEFAULT_SOUND)
                }
            }
            .setContentText(body.take(360))
            .setStyle(Notification.BigTextStyle().bigText(body.take(360)))
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        try { manager.notify(NOTIFICATION_ID, notification) }
        catch (_: SecurityException) { /* permission changed since the check */ }
    }

    /** Numeric progress from the generation tracker, never a chat or an API key. */
    @JavascriptInterface
    fun replyProgress(text: String, since: String, count: Int) {
        val started = since.toLongOrNull() ?: return
        val summary = text.take(120).replace('\n', ' ')
        main.post {
            if (onBusy == null) return@post
            if (count <= 0) ServerService.clearReplyProgress()
            else if (pageBusy) ServerService.updateReplyProgress(summary, started)
        }
    }

    /** src/ts/native/keepAwake.svelte.ts: keeps the screen awake while this activity is visible. */
    @JavascriptInterface
    fun setKeepScreenOn(on: Boolean) {
        main.post {
            if (activity.isFinishing || activity.isDestroyed) return@post
            if (on) {
                activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } else {
                activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }
    }

    /** src/ts/native/shell.ts: true while a response is being generated. */
    @JavascriptInterface
    fun setBusy(busy: Boolean) {
        pageBusy = busy
        main.post {
            if (!busy && onBusy != null) ServerService.clearReplyProgress()
            onBusy?.invoke(busy)
        }
    }

    @Volatile private var pageBusy = false

    // ---- in-app update (src/ts/native/appUpdate.svelte.ts, AppUpdater) ----
    // Every frame can call these (plugin frames included): they only read the
    // status, start a check of the fixed address, or show the native
    // confirmation; nothing installs without the user's answer there.

    @JavascriptInterface
    fun updateStatus(): String = AppUpdater.statusJson(activity)

    @JavascriptInterface
    fun checkUpdate(force: Boolean) {
        AppUpdater.check(activity, force)
    }

    @JavascriptInterface
    fun startUpdate(): String = AppUpdater.requestInstall(activity, pageBusy)

    @JavascriptInterface
    fun notificationPermission(): String = when {
        Build.VERSION.SDK_INT < 33 -> "granted"
        activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED -> "granted"
        else -> "denied"
    }

    @JavascriptInterface
    fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT < 33) return
        main.post {
            if (activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQUEST_NOTIFICATIONS)
            }
        }
    }

    // ---- opened and shared files ----

    /** VIEW, SEND and SEND_MULTIPLE intents; anything else is ignored. */
    fun receive(intent: Intent?) {
        val uris = urisOf(intent ?: return)
        if (uris.isEmpty()) return
        val mime = intent.type
        thread(name = "pr-incoming") {
            var added = 0
            for (uri in uris) {
                try {
                    val name = fileName(uri, mime) ?: continue
                    incomingDir.mkdirs()
                    val id = UUID.randomUUID().toString()
                    val file = File(incomingDir, id)
                    activity.contentResolver.openInputStream(uri)?.use { input ->
                        file.outputStream().use { input.copyTo(it, 1 shl 16) }
                    } ?: continue
                    incoming[id] = Incoming(id, name, file)
                    added++
                } catch (error: Exception) {
                    Log.e(TAG, "Reading $uri failed", error)
                }
            }
            if (added == 0) {
                toast("RisuPost can import .charx, .risum, .risup and character card PNG files.")
                return@thread
            }
            // The page drains the list when it loads; nudge it if it already has.
            main.post { webView.evaluateJavascript("window.__risupostIncoming && window.__risupostIncoming()", null) }
        }
    }

    private fun urisOf(intent: Intent): List<Uri> = when (intent.action) {
        Intent.ACTION_VIEW -> listOfNotNull(intent.data)
        Intent.ACTION_SEND -> listOfNotNull(
            @Suppress("DEPRECATION") (intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
        )
        Intent.ACTION_SEND_MULTIPLE ->
            @Suppress("DEPRECATION") (intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM) ?: emptyList<Uri>())
        else -> emptyList()
    }

    /** A name the import code recognises by its extension, or null when the file is not importable. */
    private fun fileName(uri: Uri, mime: String?): String? {
        var name: String? = null
        try {
            activity.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) name = cursor.getString(0)
            }
        } catch (_: Exception) {
        }
        val base = (name ?: uri.lastPathSegment ?: "file").substringAfterLast('/')
        val ext = base.substringAfterLast('.', "").lowercase()
        if (ext in EXTENSIONS) return base
        val type = activity.contentResolver.getType(uri) ?: mime
        return if (type == "image/png") "$base.png" else null
    }

    @JavascriptInterface
    fun takeIncomingFiles(): String {
        val list = JSONArray()
        for (item in incoming.values) {
            // Each file is handed out once; it stays readable until released.
            if (!taken.add(item.id)) continue
            list.put(JSONObject().put("id", item.id).put("name", item.name).put("size", item.file.length()))
        }
        return list.toString()
    }

    @JavascriptInterface
    fun readIncoming(id: String, offset: Double, length: Double): String {
        val item = incoming[id] ?: return ""
        val start = offset.toLong()
        val wanted = length.toInt().coerceIn(0, MAX_CHUNK)
        RandomAccessFile(item.file, "r").use { file ->
            if (start >= file.length()) return ""
            file.seek(start)
            val buffer = ByteArray(minOf(wanted.toLong(), file.length() - start).toInt())
            file.readFully(buffer)
            return Base64.encodeToString(buffer, Base64.NO_WRAP)
        }
    }

    @JavascriptInterface
    fun releaseIncoming(id: String) {
        incoming.remove(id)?.file?.delete()
        taken.remove(id)
    }

    private fun toast(text: String) {
        main.post { Toast.makeText(activity, text, Toast.LENGTH_LONG).show() }
    }
}
