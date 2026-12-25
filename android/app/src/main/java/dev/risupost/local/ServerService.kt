package dev.risupost.local

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.wifi.WifiManager
import android.provider.Settings
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.system.Os
import android.util.Log
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.URL
import java.util.concurrent.CopyOnWriteArraySet
import kotlin.concurrent.thread

/**
 * Runs the RisuPost server (the native library, see [NativeServer]) for as
 * long as the service lives. It is a foreground service so the server (and
 * any generation it is running) survives the activity going to the background.
 */
class ServerService : Service() {

    enum class State { STOPPED, STARTING, READY, FAILED }

    companion object {
        private const val TAG = "PocketRisu"
        private const val CHANNEL = "server"
        private const val NOTIFICATION_ID = 1
        const val ACTION_STOP = "dev.risupost.local.STOP"
        const val ACTION_RESTART = "dev.risupost.local.RESTART"

        // Keeps the WebView origin (and so its cookies and storage) stable across
        // launches, and stays clear of 6001, which a Termux PocketRisu would use.
        private const val FIRST_PORT = 6117
        private const val PORT_ATTEMPTS = 20
        private const val STOP_GRACE_MS = 8_000L

        @Volatile var state = State.STOPPED
            private set
        @Volatile var port = 0
            private set
        @Volatile var failure: String? = null
            private set
        /** Per-start secret for /api/shell-login; MainActivity hands it to the page. */
        @Volatile var shellToken: String? = null
            private set
        /** 0..100 while the program files are being unpacked, else -1. */
        @Volatile var unpackProgress = -1
            private set

        private val listeners = CopyOnWriteArraySet<() -> Unit>()
        private val main = Handler(Looper.getMainLooper())
        @Volatile private var activeInstance: ServerService? = null
        @Volatile private var screenVisible = false

        fun updateReplyProgress(text: String, since: Long) {
            val service = activeInstance ?: return
            val now = System.currentTimeMillis()
            if (text.isBlank() || since !in (now - 86_400_000L)..(now + 5_000L)) return
            service.progressText = text
            service.progressStart = minOf(now, since)
            if (!screenVisible) service.refreshNotification()
        }

        fun clearReplyProgress() {
            val service = activeInstance ?: return
            if (service.progressText == null) return
            service.progressText = null
            service.refreshNotification()
        }

        fun addListener(listener: () -> Unit) { listeners.add(listener) }
        fun removeListener(listener: () -> Unit) { listeners.remove(listener) }

        /**
         * Hold the Wi-Fi multicast lock only while the UI is visible so LAN
         * discovery works when pairing/using the app without waking the Wi-Fi
         * radio on every broadcast/multicast packet during background standby.
         */
        fun setScreenVisible(visible: Boolean) {
            screenVisible = visible
            activeInstance?.updateMulticastLock()
            activeInstance?.let { if (it.progressText != null) it.refreshNotification() }
        }

        private fun publish(next: State, error: String? = null) {
            state = next
            failure = error
            main.post { listeners.forEach { it() } }
        }
    }

    @Volatile private var running = false
    private var foregroundRefused = false
    private val serverLock = Any()
    private var multicastLock: WifiManager.MulticastLock? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    @Volatile private var lastTrimAt = 0L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        activeInstance = this
        val notification = buildNotification()
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (error: Exception) {
            // Android 12+ may refuse when the system restarts this (sticky)
            // service while the app is in the background. Crashing here would
            // only repeat; stop instead and start again when the app is opened.
            Log.e(TAG, "Could not run in the foreground; stopping until the app is opened", error)
            foregroundRefused = true
            stopSelf()
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            thread(name = "pr-stop") {
                stopServer()
                main.post { stopSelf() }
            }
            return START_NOT_STICKY
        }
        if (foregroundRefused) return START_NOT_STICKY
        if (intent?.action == ACTION_RESTART) {
            if (state != State.STARTING) {
                publish(State.STARTING)
                thread(name = "pr-restart") {
                    stopServer(publishStopped = false)
                    startServer()
                }
            }
            return START_STICKY
        }
        if (!running && state != State.STARTING) {
            publish(State.STARTING)
            thread(name = "pr-start") { startServer() }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        main.removeCallbacks(refreshLater)
        unregisterNetworkCallback()
        if (activeInstance === this) activeInstance = null
        stopServer()
        releaseMulticast()
        super.onDestroy()
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        // Shed rebuildable server caches FIRST on memory pressure so low-RAM
        // phones do not LMK-kill the process and force a server reboot.
        // Never fire a full DB flush concurrently on foreground RUNNING_* pressure
        // (serializing database.bin spikes RAM right before LMK kills the process).
        if (level >= TRIM_MEMORY_RUNNING_MODERATE && state == State.READY) {
            val now = android.os.SystemClock.elapsedRealtime()
            val critical = level >= TRIM_MEMORY_RUNNING_CRITICAL || level == TRIM_MEMORY_UI_HIDDEN
            if (!critical && now - lastTrimAt < 3_000L) return
            lastTrimAt = now
            Log.i(TAG, "onTrimMemory($level)")
            val shouldFlush = level == TRIM_MEMORY_UI_HIDDEN || level >= TRIM_MEMORY_COMPLETE
            val currentPort = port
            // Off the main thread: trim first to drop caches & purge bionic heap,
            // and only flush to disk afterwards when actually backgrounded.
            thread(name = "pr-trim", isDaemon = true) {
                NativeServer.tryCall("trimMemory") { NativeServer.trimMemory(level) }
                if (shouldFlush && currentPort > 0) {
                    ServerFlush.request(currentPort)
                }
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onLowMemory() {
        @Suppress("DEPRECATION")
        super.onLowMemory()
        onTrimMemory(TRIM_MEMORY_COMPLETE)
    }

    /**
     * Device sync announces and discovers devices by UDP broadcast. Holding a
     * multicast lock permanently drains battery because the Wi-Fi chip wakes
     * the CPU on every multicast/broadcast packet on the network, so only hold
     * it while the server is running and the app screen is visible.
     */
    @Synchronized private fun updateMulticastLock() {
        if (running && screenVisible) {
            acquireMulticast()
        } else {
            releaseMulticast()
        }
    }

    @Synchronized private fun acquireMulticast() {
        if (multicastLock != null) return
        try {
            val wifi = applicationContext.getSystemService(WifiManager::class.java) ?: return
            multicastLock = wifi.createMulticastLock("RisuPost device sync").apply {
                setReferenceCounted(false)
                acquire()
            }
        } catch (error: Exception) {
            Log.w(TAG, "Could not take the Wi-Fi multicast lock", error)
        }
    }

    @Synchronized private fun releaseMulticast() {
        try { multicastLock?.release() } catch (_: Exception) {}
        multicastLock = null
    }

    @Synchronized private fun registerNetworkCallback() {
        if (Build.VERSION.SDK_INT < 24 || networkCallback != null) return
        try {
            val cm = applicationContext.getSystemService(ConnectivityManager::class.java) ?: return
            val cb = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    Log.i(TAG, "Network available; refreshing multicast lock")
                    updateMulticastLock()
                }
            }
            cm.registerDefaultNetworkCallback(cb)
            networkCallback = cb
        } catch (error: Exception) {
            Log.w(TAG, "Could not register network callback", error)
        }
    }

    @Synchronized private fun unregisterNetworkCallback() {
        val cb = networkCallback ?: return
        networkCallback = null
        try {
            val cm = applicationContext.getSystemService(ConnectivityManager::class.java) ?: return
            cm.unregisterNetworkCallback(cb)
        } catch (_: Exception) {}
    }

    private fun startServer() {
        try {
            val started = System.currentTimeMillis()
            val layout = AppFiles.prepare(this)
            // The server runs in this process; give its temp files a writable home.
            Os.setenv("TMPDIR", layout.tempDir.absolutePath, true)
            Os.setenv("HOME", layout.dataDir.absolutePath, true)
            val chosenPort = pickPort()
            val token = ByteArray(32).also { java.security.SecureRandom().nextBytes(it) }
                .joinToString("") { "%02x".format(it) }
            synchronized(serverLock) {
                // Port, host 127.0.0.1, app zip, shell token and device name go
                // to the server's Config; it also gets RISUPOST_SHELL_PLATFORM=android
                // and the tunnel and update check switched off (crates/android).
                // The device name is the one other devices see in device sync.
                val bound = startNative(layout, chosenPort, token, deviceName())
                if (bound <= 0) throw IllegalStateException("Server did not start")
                running = true
                port = bound
                shellToken = token
            }
            updateMulticastLock()
            registerNetworkCallback()
            Log.i(TAG, "Server ready on port $port after ${System.currentTimeMillis() - started} ms")
            publish(State.READY)
        } catch (error: Throwable) {
            Log.e(TAG, "Failed to start server", error)
            unpackProgress = -1
            releaseMulticast()
            publish(State.FAILED, error.message ?: error.toString())
        }
    }

    /**
     * Serves the screen straight from payload.zip inside the APK. If that
     * cannot start or does not answer GET /, falls back to unpacking the zip
     * into app storage and serving the folder (the first 0.4.0 builds' way).
     */
    private fun startNative(layout: AppFiles.Layout, chosenPort: Int, token: String, name: String): Int {
        val data = layout.dataDir.absolutePath
        val appRoot = AppFiles.appRoot(this).absolutePath
        val zip = layout.zip
        if (zip != null) {
            try {
                val bound = NativeServer.start(data, appRoot, zip.path, zip.offset, zip.length, chosenPort, token, name)
                val served = bound > 0 && (pageServes(bound) || run {
                    try { Thread.sleep(1_000L) } catch (_: InterruptedException) {}
                    pageServes(bound)
                })
                if (served) {
                    Log.i(TAG, "Serving the screen from the APK (offset ${zip.offset}, ${zip.length} bytes)")
                    AppFiles.dropUnpacked(this)
                    return bound
                }
                Log.w(TAG, "The screen does not load from the APK; stopping to unpack it instead")
                NativeServer.stop(STOP_GRACE_MS)
            } catch (error: Exception) {
                Log.w(TAG, "Serving from the APK failed (${error.message}); unpacking instead")
            }
        }
        var lastPublished = -1
        val root = AppFiles.unpack(this) { percent ->
            unpackProgress = percent
            if (percent != lastPublished) {
                lastPublished = percent
                publish(State.STARTING)
            }
        }
        unpackProgress = -1
        return NativeServer.start(data, root.absolutePath, "", 0L, -1L, chosenPort, token, name)
    }

    /** True when GET / answers 200 with an HTML page. */
    private fun pageServes(port: Int): Boolean = try {
        val connection = URL("http://127.0.0.1:$port/").openConnection() as HttpURLConnection
        connection.connectTimeout = 5_000
        connection.readTimeout = 15_000
        connection.setRequestProperty("Accept-Encoding", "identity")
        val code = connection.responseCode
        val head = if (code == 200) {
            connection.inputStream.use { stream ->
                val buffer = ByteArray(4096)
                val read = stream.read(buffer).coerceAtLeast(0)
                String(buffer, 0, read, Charsets.UTF_8)
            }
        } else ""
        connection.disconnect()
        val ok = code == 200 && head.contains("<html", ignoreCase = true)
        if (!ok) Log.w(TAG, "GET / answered HTTP $code")
        ok
    } catch (error: Exception) {
        Log.w(TAG, "GET / failed: ${error.message}")
        false
    }

    /** Saves pending changes and stops the server (at most [STOP_GRACE_MS]). */
    private fun stopServer(publishStopped: Boolean = true) {
        synchronized(serverLock) {
            if (!running) return
            running = false
            val finished = try {
                NativeServer.stop(STOP_GRACE_MS)
            } catch (error: Throwable) {
                Log.e(TAG, "Stopping the server failed", error)
                false
            }
            if (!finished) Log.w(TAG, "Server did not finish stopping within $STOP_GRACE_MS ms; it continues in the background")
        }
        releaseMulticast()
        if (publishStopped) publish(State.STOPPED)
    }

    /** The name the user gave this device in system settings, else maker and model. */
    private fun deviceName(): String {
        val userSet = if (Build.VERSION.SDK_INT >= 25) {
            try {
                Settings.Global.getString(contentResolver, Settings.Global.DEVICE_NAME)
            } catch (_: Exception) {
                null
            }
        } else null
        if (!userSet.isNullOrBlank()) return userSet.trim()
        val maker = Build.MANUFACTURER.orEmpty().trim()
        val model = Build.MODEL.orEmpty().trim()
        // Some models already start with the maker's name ("Xiaomi 14"); avoid "Xiaomi Xiaomi 14".
        return when {
            model.isEmpty() -> maker.ifEmpty { "Android" }
            maker.isEmpty() || model.startsWith(maker, ignoreCase = true) -> model
            else -> "${maker.replaceFirstChar { it.uppercase() }} $model"
        }
    }

    private fun pickPort(): Int {
        val loopback = InetAddress.getByName("127.0.0.1")
        for (candidate in FIRST_PORT until FIRST_PORT + PORT_ATTEMPTS) {
            try {
                ServerSocket(candidate, 1, loopback).close()
                return candidate
            } catch (_: Exception) {
                // in use, try the next one
            }
        }
        throw IllegalStateException("No free port in $FIRST_PORT..${FIRST_PORT + PORT_ATTEMPTS - 1}")
    }

    // Reuse the service notification. The system clock keeps ticking even
    // while WebView timers are throttled, without waking the phone each second.
    private var progressText: String? = null
    private var progressStart = 0L
    private var lastNotification = 0L
    private val refreshLater = Runnable { refreshNotification() }

    private fun refreshNotification() {
        main.removeCallbacks(refreshLater)
        if (activeInstance !== this || foregroundRefused) return
        val now = android.os.SystemClock.elapsedRealtime()
        if (now - lastNotification < 800L) {
            main.postDelayed(refreshLater, 800L - (now - lastNotification))
            return
        }
        lastNotification = now
        try {
            getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, buildNotification())
        } catch (_: SecurityException) { /* permission revoked in the background */ }
    }

    private fun buildNotification(): Notification {
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL, "Local server", NotificationManager.IMPORTANCE_LOW)
            )
        }
        val immutable = if (Build.VERSION.SDK_INT >= 23) PendingIntent.FLAG_IMMUTABLE else 0
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), immutable)
        val stop = PendingIntent.getService(
            this, 1, Intent(this, ServerService::class.java).setAction(ACTION_STOP), immutable
        )
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL)
        else @Suppress("DEPRECATION") Notification.Builder(this)
        val progress = if (!screenVisible) progressText else null
        if (progress != null) {
            builder.setWhen(progressStart).setUsesChronometer(true).setShowWhen(true)
                .setProgress(0, 0, true)
                .setStyle(Notification.BigTextStyle().bigText(progress))
                .setCategory(Notification.CATEGORY_PROGRESS)
        }
        val korean = java.util.Locale.getDefault().language == "ko"
        return builder
            .setSmallIcon(android.R.drawable.stat_notify_sync_noanim)
            .setContentTitle("RisuPost")
            .setContentText(progress ?: if (korean) "로컬 서버 실행 중" else "The local server is running")
            .setOnlyAlertOnce(true)
            .setContentIntent(open)
            .setOngoing(true)
            .addAction(Notification.Action.Builder(null, if (korean) "서버 종료" else "Stop server", stop).build())
            .build()
    }
}
