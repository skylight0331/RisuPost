package dev.risupost.local

import android.app.Activity
import android.app.AlertDialog
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlin.concurrent.thread

/**
 * In-app update for the Android app. The page asks through AppBridge
 * (updateStatus / checkUpdate / startUpdate); everything that decides what
 * gets installed is here:
 *
 *  - The manifest address is BuildConfig.UPDATE_MANIFEST_URL, fixed at build
 *    time (the latest GitHub release of ../release-repo.txt, asset
 *    android.json). A test build (-Prisupost.updateTestManifest) is the only
 *    other source, and only on http://127.0.0.1.
 *  - https only; every address and redirect must be a GitHub release host
 *    (UpdateManifest.urlAllowed). Redirects are followed by hand to check each.
 *  - Only a strictly newer versionCode AND versionName is offered or installed.
 *  - The APK must match the manifest's size and SHA-256, be this package, at
 *    exactly the announced version, signed with the same certificate as the
 *    installed app (Android checks the signature again and refuses any other).
 *  - The user confirms in a native dialog (the page and its plugin frames can
 *    only ask for it), then Android's own install screen as the system requires.
 *  - Before the install the server writes what it holds to disk (ServerFlush).
 */
object AppUpdater {
    private const val TAG = "PocketRisu"
    const val ACTION_INSTALL_STATUS = "dev.risupost.local.UPDATE_INSTALL_STATUS"
    private const val CHANNEL = "updates"
    private const val NOTIFICATION_ID = 3
    private const val MAX_REDIRECTS = 6
    private const val MAX_MANIFEST_BYTES = 256 * 1024
    private const val AUTO_RECHECK_MS = 10 * 60_000L
    private const val FORCED_RECHECK_MS = 15_000L

    private enum class Phase(val id: String) {
        IDLE("idle"), CHECKING("checking"), UP_TO_DATE("upToDate"), AVAILABLE("available"),
        CONFIRMING("confirming"), DOWNLOADING("downloading"), VERIFYING("verifying"),
        INSTALLING("installing"), FAILED("failed");
        val busy get() = this == CHECKING || this == CONFIRMING || this == DOWNLOADING || this == VERIFYING || this == INSTALLING
    }

    private val lock = Any()
    private val main = Handler(Looper.getMainLooper())
    private var phase = Phase.IDLE
    private var offer: UpdateManifest.Manifest? = null
    private var checkedAt: Long? = null
    private var lastAttempt = 0L
    private var errorCode: String? = null
    private var errorMessage = ""
    private var received = 0L
    private var total: Long? = null

    private fun installed(context: Context): PackageInfo = context.packageManager.getPackageInfo(context.packageName, 0)

    @Suppress("DEPRECATION")
    private fun versionCode(info: PackageInfo): Long =
        if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()

    fun statusJson(context: Context): String = synchronized(lock) {
        val current = installed(context).versionName ?: "0.0.0"
        val o = JSONObject()
            .put("supported", true)
            .put("platform", "android")
            .put("current", current)
            .put("phase", phase.id)
            .put("checkedAt", checkedAt ?: JSONObject.NULL)
            .put("releasePage", BuildConfig.RELEASES_PAGE)
            .put("testBuild", BuildConfig.UPDATE_TEST)
        val m = offer
        o.put("available", if (m == null) JSONObject.NULL else JSONObject()
            .put("version", m.versionName).put("notes", m.notes).put("date", m.pubDate ?: JSONObject.NULL))
        o.put("error", errorCode?.let { JSONObject().put("code", it).put("message", errorMessage) } ?: JSONObject.NULL)
        o.put("progress", if (phase == Phase.DOWNLOADING || phase == Phase.VERIFYING)
            JSONObject().put("received", received).put("total", total ?: JSONObject.NULL) else JSONObject.NULL)
        o.toString()
    }

    private fun fail(code: String, message: String) {
        Log.w(TAG, "[Update] $code: $message")
        synchronized(lock) {
            phase = if (offer != null) Phase.AVAILABLE else Phase.FAILED
            errorCode = code
            errorMessage = message.take(500)
            received = 0
            total = null
        }
    }

    // ---- network ----

    /** GET with each redirect checked against the allowed hosts. */
    private fun open(start: String, accept: String): HttpURLConnection {
        var url = start
        for (hop in 0..MAX_REDIRECTS) {
            if (!UpdateManifest.urlAllowed(url, BuildConfig.UPDATE_TEST)) throw IOException("not a GitHub release address: ${URL(url).host}")
            val connection = URL(url).openConnection() as HttpURLConnection
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.setRequestProperty("Cache-Control", "no-cache")
            connection.setRequestProperty("Accept-Encoding", "identity")
            connection.connectTimeout = 20_000
            connection.readTimeout = 60_000
            // A generic name: nothing about the user or the device.
            connection.setRequestProperty("User-Agent", "RisuPost-Updater")
            connection.setRequestProperty("Accept", accept)
            val code = connection.responseCode
            if (code in 300..399) {
                val location = connection.getHeaderField("Location") ?: throw IOException("redirect without a location")
                connection.disconnect()
                url = URL(URL(url), location).toString()
                continue
            }
            if (code != 200) {
                connection.disconnect()
                throw IOException("HTTP $code")
            }
            return connection
        }
        throw IOException("too many redirects")
    }

    private fun fetchManifest(): UpdateManifest.Manifest {
        val connection = open(BuildConfig.UPDATE_MANIFEST_URL, "application/json")
        try {
            val bytes = connection.inputStream.use { input ->
                val out = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(16 * 1024)
                while (true) {
                    val n = input.read(buffer)
                    if (n < 0) break
                    out.write(buffer, 0, n)
                    if (out.size() > MAX_MANIFEST_BYTES) throw IOException("manifest too large")
                }
                out.toByteArray()
            }
            return UpdateManifest.parse(String(bytes, Charsets.UTF_8), BuildConfig.UPDATE_TEST)
        } finally {
            connection.disconnect()
        }
    }

    // ---- check ----

    /** `force` = the user pressed "check now". Runs in the background; the page polls statusJson. */
    fun check(context: Context, force: Boolean) {
        val app = context.applicationContext
        synchronized(lock) {
            val wait = if (force) FORCED_RECHECK_MS else AUTO_RECHECK_MS
            if (phase.busy || (lastAttempt != 0L && SystemClock.elapsedRealtime() - lastAttempt < wait)) return
            phase = Phase.CHECKING
            lastAttempt = SystemClock.elapsedRealtime()
            errorCode = null
        }
        thread(name = "pr-update-check", isDaemon = true) {
            val result = try {
                Result.success(fetchManifest())
            } catch (error: Exception) {
                Result.failure(error)
            }
            val info = installed(app)
            synchronized(lock) {
                checkedAt = System.currentTimeMillis()
                result.onSuccess { manifest ->
                    if (UpdateManifest.isUpdate(manifest, versionCode(info), info.versionName ?: "0.0.0")) {
                        offer = manifest
                        phase = Phase.AVAILABLE
                        Log.i(TAG, "[Update] ${manifest.versionName} (${manifest.versionCode}) is available")
                    } else {
                        offer = null
                        phase = Phase.UP_TO_DATE
                    }
                }.onFailure { error ->
                    Log.w(TAG, "[Update] Check failed: ${error.message}")
                    phase = if (offer != null) Phase.AVAILABLE else Phase.FAILED
                    errorCode = "CHECK_FAILED"
                    errorMessage = (error.message ?: error.toString()).take(500)
                }
            }
        }
    }

    // ---- install ----

    /**
     * The page's "update now": shows the native confirmation (never installs
     * by itself). Returns at once; `busy` = the page reported a reply in progress.
     */
    fun requestInstall(activity: Activity, pageBusy: Boolean): String {
        val manifest: UpdateManifest.Manifest
        synchronized(lock) {
            if (phase.busy) return JSONObject().put("status", "busy").put("phase", phase.id).toString()
            manifest = offer ?: return JSONObject().put("status", "none").toString()
            if (pageBusy) return JSONObject().put("status", "generating").toString()
            phase = Phase.CONFIRMING
            errorCode = null
        }
        val current = installed(activity).versionName ?: "?"
        main.post {
            if (activity.isFinishing || activity.isDestroyed) {
                synchronized(lock) { if (phase == Phase.CONFIRMING) phase = Phase.AVAILABLE }
                return@post
            }
            var answered = false
            AlertDialog.Builder(activity)
                .setTitle("RisuPost 업데이트")
                .setMessage(
                    "RisuPost ${manifest.versionName}(으)로 업데이트할까요? (지금 $current)\n\n" +
                        "대화·캐릭터 같은 데이터는 그대로 남습니다. 내려받은 뒤 Android 설치 화면에서 한 번 더 확인합니다."
                )
                .setPositiveButton("지금 업데이트") { _, _ ->
                    answered = true
                    onConfirmed(activity, manifest)
                }
                .setNegativeButton("나중에") { _, _ -> }
                .setOnDismissListener {
                    if (!answered) synchronized(lock) { if (phase == Phase.CONFIRMING) phase = Phase.AVAILABLE }
                }
                .show()
        }
        return JSONObject().put("status", "confirming").toString()
    }

    // Installer UI launches from a background receiver may be suppressed.
    // Keep the system confirmation until an activity can actually present it.
    private var foreground = java.lang.ref.WeakReference<Activity>(null)
    private var pendingConfirmation: Intent? = null
    private var waitingPermission: UpdateManifest.Manifest? = null

    fun paused(activity: Activity) {
        if (foreground.get() === activity) foreground.clear()
    }

    fun resumed(activity: Activity, busy: Boolean) {
        foreground = java.lang.ref.WeakReference(activity)
        showConfirmation()
        val requested = waitingPermission ?: return
        waitingPermission = null
        if (!busy && Build.VERSION.SDK_INT >= 26 && activity.packageManager.canRequestPackageInstalls() &&
            synchronized(lock) { phase == Phase.AVAILABLE && offer === requested }) {
            requestInstall(activity, false)
        }
    }

    private fun showConfirmation() {
        val activity = foreground.get() ?: return
        val intent = pendingConfirmation ?: return
        pendingConfirmation = null
        try {
            activity.startActivity(intent)
        } catch (error: Exception) {
            fail("INSTALL_FAILED", error.message ?: error.toString())
        }
    }

    private fun onConfirmed(activity: Activity, manifest: UpdateManifest.Manifest) {
        // Android 8+: this app must be allowed to install apps (once, in system settings).
        if (Build.VERSION.SDK_INT >= 26 && !activity.packageManager.canRequestPackageInstalls()) {
            synchronized(lock) {
                phase = Phase.AVAILABLE
                errorCode = "NEEDS_PERMISSION"
                errorMessage = ""
            }
            AlertDialog.Builder(activity)
                .setTitle("설치 허용이 필요합니다")
                .setMessage("RisuPost가 스스로 업데이트하려면 Android 설정에서 \"이 출처의 앱 설치 허용\"을 한 번 켜야 합니다. 허용 후 돌아오면 업데이트를 다시 확인합니다.")
                .setPositiveButton("설정 열기") { _, _ ->
                    try {
                        waitingPermission = manifest
                        activity.startActivity(
                            Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}"))
                        )
                    } catch (error: Exception) {
                        waitingPermission = null
                        Log.w(TAG, "[Update] Cannot open the install permission settings", error)
                    }
                }
                .setNegativeButton("나중에", null)
                .show()
            return
        }
        val abi = UpdateManifest.pickApk(manifest, Build.SUPPORTED_ABIS.toList())
        if (abi == null) {
            fail("NO_PACKAGE", "no APK for ${Build.SUPPORTED_ABIS.joinToString()}")
            return
        }
        synchronized(lock) {
            phase = Phase.DOWNLOADING
            received = 0
            total = abi.second.size
        }
        val app = activity.applicationContext
        thread(name = "pr-update-download") { downloadAndInstall(app, manifest, abi.first, abi.second) }
    }

    private fun updatesDir(context: Context) = File(context.cacheDir, "updates")

    private fun downloadAndInstall(context: Context, manifest: UpdateManifest.Manifest, abi: String, apk: UpdateManifest.Apk) {
        val dir = updatesDir(context)
        dir.listFiles()?.forEach { it.delete() }
        dir.mkdirs()
        val part = File(dir, "RisuPost-${manifest.versionCode}-$abi.apk.part")
        val file = File(dir, "RisuPost-${manifest.versionCode}-$abi.apk")
        try {
            Log.i(TAG, "[Update] Downloading ${manifest.versionName} ($abi, ${apk.size} bytes)")
            val digest = MessageDigest.getInstance("SHA-256")
            val connection = open(apk.url, "application/vnd.android.package-archive, application/octet-stream")
            try {
                connection.inputStream.use { input ->
                    part.outputStream().use { out ->
                        val buffer = ByteArray(256 * 1024)
                        var count = 0L
                        while (true) {
                            val n = input.read(buffer)
                            if (n < 0) break
                            count += n
                            if (count > apk.size) throw IOException("larger than announced")
                            digest.update(buffer, 0, n)
                            out.write(buffer, 0, n)
                            synchronized(lock) { received = count }
                        }
                        out.fd.sync()
                    }
                }
            } finally {
                connection.disconnect()
            }
            synchronized(lock) { phase = Phase.VERIFYING }
            val actualSize = part.length()
            if (actualSize != apk.size) {
                part.delete()
                return fail("BAD_HASH", "size $actualSize instead of ${apk.size}")
            }
            val sha = digest.digest().joinToString("") { "%02x".format(it) }
            if (sha != apk.sha256) {
                part.delete()
                return fail("BAD_HASH", "sha256 $sha instead of ${apk.sha256}")
            }
            if (!part.renameTo(file)) throw IOException("cannot rename the download")
            checkPackage(context, file, manifest)?.let { problem ->
                file.delete()
                return fail("BAD_PACKAGE", problem)
            }
        } catch (error: Exception) {
            part.delete()
            file.delete()
            return fail("DOWNLOAD_FAILED", error.message ?: error.toString())
        }
        // Everything the server holds in memory goes to disk before Android
        // replaces (and so ends) this process.
        val port = ServerService.port
        if (ServerService.state == ServerService.State.READY && !ServerFlush.flushNow(port)) {
            Log.w(TAG, "[Update] The server flush did not confirm; installing anyway (saved data is on disk, WAL included)")
        }
        synchronized(lock) { phase = Phase.INSTALLING }
        try {
            commitSession(context, file)
        } catch (error: Exception) {
            file.delete()
            fail("INSTALL_FAILED", error.message ?: error.toString())
        }
    }

    /** Null when `file` is this app, at the announced (newer) version, signed like the installed app. */
    @Suppress("DEPRECATION")
    private fun checkPackage(context: Context, file: File, manifest: UpdateManifest.Manifest): String? {
        val pm = context.packageManager
        val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
        val archive = pm.getPackageArchiveInfo(file.path, flags) ?: return "not an APK"
        if (archive.packageName != context.packageName) return "package ${archive.packageName}"
        val mine = pm.getPackageInfo(context.packageName, flags)
        if (versionCode(archive) != manifest.versionCode) return "versionCode ${versionCode(archive)} instead of ${manifest.versionCode}"
        if (archive.versionName?.removePrefix("v") != manifest.versionName) return "versionName ${archive.versionName}"
        if (versionCode(archive) <= versionCode(mine)) return "not newer than the installed app"
        val sign = { info: PackageInfo ->
            val signatures = if (Build.VERSION.SDK_INT >= 28) {
                info.signingInfo?.let { if (it.hasMultipleSigners()) it.apkContentsSigners else it.signingCertificateHistory }
            } else info.signatures
            signatures?.map { s -> MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) } }?.toSet()
        }
        val theirs = sign(archive)
        val ours = sign(mine)
        // Android refuses a different signature anyway; this says so before asking the user.
        if (theirs != null && ours != null && theirs.intersect(ours).isEmpty()) return "signed with a different key"
        return null
    }

    private fun commitSession(context: Context, file: File) {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(file.length())
            if (Build.VERSION.SDK_INT >= 26) setInstallReason(PackageManager.INSTALL_REASON_USER)
            // Android 12+: no install screen when this app installed the current
            // version itself (from the second in-app update on). Android asks
            // anyway when that does not hold (e.g. the first time, after an adb
            // or file-manager install).
            if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("base.apk", 0, file.length()).use { out ->
                file.inputStream().use { it.copyTo(out, 256 * 1024) }
                session.fsync(out)
            }
            val intent = Intent(context, UpdateReceiver::class.java).setAction(ACTION_INSTALL_STATUS)
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            val pending = PendingIntent.getBroadcast(context, id, intent, flags)
            Log.i(TAG, "[Update] Committing install session $id")
            session.commit(pending.intentSender)
        }
    }

    /** UpdateReceiver: the install session's result. */
    fun onInstallStatus(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE).orEmpty()
        pendingConfirmation = null
        when (status) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                Log.i(TAG, "[Update] Android asks the user to confirm the install")
                if (confirm == null) return fail("INSTALL_FAILED", "no confirmation screen")
                pendingConfirmation = confirm
                showConfirmation()
            }
            PackageInstaller.STATUS_SUCCESS -> Log.i(TAG, "[Update] Installed; Android restarts the app process")
            PackageInstaller.STATUS_FAILURE_ABORTED -> {
                updatesDir(context).listFiles()?.forEach { it.delete() }
                fail("INSTALL_CANCELLED", message)
            }
            else -> {
                updatesDir(context).listFiles()?.forEach { it.delete() }
                fail("INSTALL_FAILED", "status $status $message")
            }
        }
    }

    /** UpdateReceiver: this app was replaced by a newer version (the old process is gone). */
    fun onReplaced(context: Context) {
        updatesDir(context).listFiles()?.forEach { it.delete() }
        val version = try { installed(context).versionName } catch (_: Exception) { null } ?: ""
        Log.i(TAG, "[Update] Now running $version")
        if (Build.VERSION.SDK_INT >= 33 &&
            context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(NotificationChannel(CHANNEL, "Updates", NotificationManager.IMPORTANCE_DEFAULT))
        }
        val open = PendingIntent.getActivity(
            context, 3, Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 23) PendingIntent.FLAG_IMMUTABLE else 0),
        )
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, CHANNEL)
        else @Suppress("DEPRECATION") Notification.Builder(context)
        manager.notify(
            NOTIFICATION_ID,
            builder.setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("RisuPost가 업데이트되었습니다")
                .setContentText("$version — 눌러서 여세요.")
                .setContentIntent(open)
                .setAutoCancel(true)
                .build(),
        )
    }
}
