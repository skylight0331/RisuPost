package dev.risupost.local

import android.app.Activity
import android.app.Instrumentation
import android.app.Notification
import android.app.NotificationManager
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Standalone smoke runner for a fresh CI emulator. No extra code or login in the shipped app. */
class ReplyAlertsProbe : Instrumentation() {
    private lateinit var web: WebView
    private lateinit var manager: NotificationManager

    override fun onCreate(arguments: Bundle?) {
        super.onCreate(arguments)
        start()
    }

    private fun webView(view: View): WebView? {
        if (view is WebView) return view
        if (view is ViewGroup) for (i in 0 until view.childCount) {
            webView(view.getChildAt(i))?.let { return it }
        }
        return null
    }

    private fun script(source: String): String {
        val done = CountDownLatch(1)
        var result = ""
        runOnMainSync {
            web.evaluateJavascript(source) {
                result = it ?: ""
                done.countDown()
            }
        }
        check(done.await(15, TimeUnit.SECONDS)) { "WebView did not respond" }
        return result
    }

    private fun await(description: String, test: () -> Boolean) {
        val deadline = SystemClock.uptimeMillis() + 90_000L
        do {
            if (test()) return
            Thread.sleep(300)
        } while (SystemClock.uptimeMillis() < deadline)
        error("Timeout waiting for $description")
    }

    private fun notification(id: Int) = manager.activeNotifications.firstOrNull { it.id == id }?.notification
    private fun body(id: Int) = notification(id)?.extras?.getString(Notification.EXTRA_TEXT)

    override fun onStart() {
        val info = Bundle()
        try {
            check(Build.VERSION.SDK_INT >= 33 && (Build.MODEL.contains("sdk") || Build.FINGERPRINT.contains("generic"))) {
                "Requires a disposable API 33+ emulator"
            }
            val ctx = targetContext
            manager = ctx.getSystemService(NotificationManager::class.java)!!
            check(manager.areNotificationsEnabled()) { "Install with adb install -g" }
            val activity = startActivitySync(Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            runOnMainSync { web = checkNotNull(webView(activity.window.decorView)) }
            await("first launch or home") {
                script("""(() => {
                    const fresh = [...document.querySelectorAll('button')].find(b => /새로 시작|Start fresh/.test(b.innerText))
                    if (fresh) { fresh.click(); return false }
                    const ai = [...document.querySelectorAll('[data-post-assistant]')].find(b => b.getClientRects().length)
                    return !!ai && !document.querySelector('#preloading') && typeof RisuPostApp.replyProgress === 'function'
                })()""") == "true"
            }
            info.putString("webView", WebView.getCurrentWebViewPackage()?.versionName)
            await("foreground service") { notification(1) != null }
            val start = System.currentTimeMillis() - 12000
            script("RisuPostApp.setBusy(true); RisuPostApp.replyProgress('Preparing', '$start', 1)")
            waitForIdleSync()
            check(body(1) != "Preparing") { "Foreground progress should be quiet" }
            runOnMainSync { activity.moveTaskToBack(true) }
            await("background transition") { body(1) == "Preparing" }
            script("RisuPostApp.replyProgress('Writing · 123 chars', '$start', 1)")
            await("live progress") { body(1) == "Writing · 123 chars" }
            val progress = checkNotNull(notification(1))
            check(progress.`when` == start && progress.extras.getBoolean(Notification.EXTRA_SHOW_CHRONOMETER))
            check(progress.category == Notification.CATEGORY_PROGRESS)
            script("RisuPostApp.setBusy(false); RisuPostApp.notify('RisuPost', 'Reply ready · 123 chars')")
            await("completed alert and progress cleanup") { body(2) == "Reply ready · 123 chars" && body(1) != "Writing · 123 chars" }
            val completed = checkNotNull(notification(2))
            check(completed.visibility == Notification.VISIBILITY_PRIVATE && completed.contentIntent != null)
            val channel = checkNotNull(manager.getNotificationChannel(completed.channelId))
            check(channel.sound != null && channel.importance >= NotificationManager.IMPORTANCE_DEFAULT)
            info.putString("result", "PASS WebView home, assistant, progress, elapsed, cleanup, private completion and sound channel")
            finish(Activity.RESULT_OK, info)
        } catch (e: Throwable) {
            info.putString("result", "FAIL")
            info.putString("trace", android.util.Log.getStackTraceString(e))
            finish(Activity.RESULT_CANCELED, info)
        }
    }
}
