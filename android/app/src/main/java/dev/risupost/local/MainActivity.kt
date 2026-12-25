package dev.risupost.local

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ComponentCallbacks2
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.net.wifi.WifiManager
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.util.Log
import android.view.ViewGroup
import android.view.WindowManager
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewRenderProcess
import androidx.webkit.WebViewRenderProcessClient
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/** Shows the PocketRisu UI served by the in-app server. */
class MainActivity : Activity() {

    companion object {
        private const val REQUEST_FILE = 1
        private const val TAG = "PocketRisu"
        /** The web UI's page background (dark theme), also behind the status bar. */
        private val APP_BACKGROUND = Color.rgb(0x1b, 0x17, 0x18)
        /** A page that does not answer a trivial script this long after the app returns is treated as hung. */
        private const val PAGE_PROBE_MS = 15_000L
        /** A page (re)loaded this recently is still starting up; the probe skips it. */
        private const val PAGE_LOAD_GRACE_MS = 30_000L
        /** A renderer unresponsive this long while the app is in front is ended (and then recovered). */
        private const val UNRESPONSIVE_LIMIT_MS = 30_000L
        /** Hidden and idle this long, the page's timers are paused until the app is back. */
        private const val IDLE_PAUSE_MS = 60_000L
        /**
         * Pausing the page's timers while hidden (0.6.0) is switched off in
         * 0.6.1: pauseTimers() is process-wide and outlives the activity, and a
         * destroyed activity's delayed pause froze the next activity's page for
         * good. The code stays; its state is now per process (below).
         */
        private const val PAUSE_TIMERS_WHEN_HIDDEN = false
        /** Longest a generation keeps the CPU and Wi-Fi awake, should the page never say it is done. */
        private const val GENERATION_LOCK_MAX_MS = 20 * 60_000L
        private const val GENERATION_LOCK_TAG = "RisuPost:generation"
        /** How long "Starting the local server..." may show before it offers a retry. */
        private const val START_TIMEOUT_MS = 30_000L
        /** A page that has not said what back means this long gets the default: the app goes to the background. */
        private const val BACK_ANSWER_MS = 800L
        /** src/ts/native/backButton.ts; anything but true (older page, error) means "nothing to close". */
        private const val BACK_JS =
            "(function(){try{return typeof window.__risupostBack==='function'&&window.__risupostBack()===true}catch(e){return false}})()"

        // Process-wide, like pauseTimers() itself: an activity can be destroyed
        // and another created while this process (kept by ServerService) lives on.
        /** Activities between onStart and onStop. */
        private var visibleActivities = 0
        private var timersPaused = false
        private var pageReportsBusy = false
        private var pageBusy = false

        fun isLocal(uri: Uri): Boolean =
            uri.scheme == "http" && (uri.host == "127.0.0.1" || uri.host == "localhost")

        fun openExternally(activity: Activity, uri: Uri) {
            try {
                activity.startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE))
            } catch (_: ActivityNotFoundException) {
            }
        }
    }

    private lateinit var webView: WebView
    private lateinit var downloads: Downloads
    private lateinit var bridge: AppBridge
    private lateinit var root: FrameLayout
    private var shellScript: ScriptHandler? = null
    private var loadedToken: String? = null
    private lateinit var statusPane: ScrollView
    private val korean get() = resources.configuration.locales[0].language == "ko"
    private lateinit var status: TextView
    private lateinit var retry: Button
    private var loadedPort = 0
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var fileMultiple = false
    private val onServerState: () -> Unit = {
        // The service stopped while the screen is showing (the system ended
        // it, or its Stop action): start it again rather than wait forever.
        // (After a moment, so a stopping service has finished going away.)
        if (ServerService.state == ServerService.State.STOPPED && started) {
            ui.postDelayed({
                if (ServerService.state == ServerService.State.STOPPED && started) startServerService()
            }, 1_500)
        }
        render()
    }
    private val ui = Handler(Looper.getMainLooper())
    private val recovery = RendererRecovery()
    /** Gave up after repeated losses; only the retry button makes a new WebView. */
    private var gaveUp = false
    private var started = false
    private var resumed = false
    private var webViewPaused = false
    private var unresponsiveSince = 0L
    private var probeSerial = 0
    /** Uptime of the last loadUrl; a page still loading is not probed. */
    private var lastLoadAt = 0L
    private val pauseWhenIdle = Runnable { pauseIfIdle() }
    private val startTimedOut = Runnable { onStartTimeout() }
    private var generationWakeLock: PowerManager.WakeLock? = null
    private var generationWifiLock: WifiManager.WifiLock? = null
    private val releaseGenerationLocksAtLimit = Runnable {
        Log.w(TAG, "Generation locks held for ${GENERATION_LOCK_MAX_MS / 60_000} min: released")
        holdGenerationLocks(false)
    }
    private var destroyed = false
    /** A back press waiting for the page's answer (see [onBackPressed]). */
    private var backPending = false
    private var backSerial = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val debuggable = applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
        WebView.setWebContentsDebuggingEnabled(debuggable)

        // Both talk to whichever WebView is current (see onRenderGone).
        downloads = Downloads(this) { webView }
        bridge = AppBridge(this) { webView }
        bridge.onBusy = { busy -> onPageBusy(busy) }
        status = TextView(this).apply {
            setTextColor(Color.WHITE)
            textSize = 16f
            gravity = Gravity.CENTER
            val space = (20 * resources.displayMetrics.density).toInt()
            setPadding(space, space, space, space)
            setLineSpacing(0f, 1.2f)
        }
        retry = Button(this).apply {
            text = if (korean) "다시 시도" else "Try again"
            isAllCaps = false
            visibility = View.GONE
            setOnClickListener { retryAfterFailure() }
        }
        // The retry action must fit in landscape and at large system font sizes.
        statusPane = ScrollView(this).apply {
            isFillViewport = true
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                addView(status, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
                addView(retry, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            })
        }
        root = FrameLayout(this).apply {
            // Shows behind the (transparent) status bar and in the padding below.
            setBackgroundColor(APP_BACKGROUND)
            val fill = ViewGroup.LayoutParams.MATCH_PARENT
            addView(statusPane, FrameLayout.LayoutParams(fill, fill))
        }
        webView = createWebView()
        setContentView(root)
        setUpSystemBars(root)

        if (savedInstanceState == null) bridge.receive(intent)
    }

    /**
     * Makes the WebView, with everything it needs, and puts it under the
     * status pane. The first one and every replacement (after its renderer
     * died, see [onRenderGone]) come from here, so they are set up alike;
     * [render] then installs the shell token and loads the page.
     */
    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(): WebView {
        val view = WebView(this).apply {
            setBackgroundColor(Color.BLACK)
            visibility = View.INVISIBLE
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    // Only the local server belongs in this WebView; anything
                    // else opens in the user's browser.
                    if (isLocal(request.url)) return false
                    openExternally(this@MainActivity, request.url)
                    return true
                }

                override fun onPageFinished(view: WebView, url: String?) {
                    if (view !== webView || destroyed) return
                    if (url != null && isLocal(Uri.parse(url))) recovery.pageLoaded()
                    view.evaluateJavascript(Downloads.HOOK_JS, null)
                }

                /**
                 * The renderer crashed or the system ended it (low memory,
                 * usually while the app is in the background). Unhandled, that
                 * kills this whole process, and the server in it. The server is
                 * fine; only the page has to come back.
                 */
                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    val why = if (Build.VERSION.SDK_INT >= 26) {
                        if (detail.didCrash()) "crashed"
                        else "was ended by the system (priority ${detail.rendererPriorityAtExit()})"
                    } else "is gone"
                    onRenderGone(view, why)
                    return true
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    view: WebView,
                    callback: ValueCallback<Array<Uri>>,
                    params: FileChooserParams,
                ): Boolean {
                    fileCallback?.onReceiveValue(null)
                    fileCallback = callback
                    fileMultiple = params.mode == FileChooserParams.MODE_OPEN_MULTIPLE
                    return try {
                        // Not params.createIntent(): it hides files whose extension
                        // WebView has no MIME type for (.risup and others).
                        @Suppress("DEPRECATION")
                        startActivityForResult(FilePicker.intent(params), REQUEST_FILE)
                        true
                    } catch (_: ActivityNotFoundException) {
                        fileCallback = null
                        false
                    }
                }
            }
            addJavascriptInterface(downloads, Downloads.BRIDGE)
            addJavascriptInterface(bridge, AppBridge.NAME)
            setDownloadListener { url, _, contentDisposition, mimeType, _ ->
                downloads.onDownload(url, contentDisposition, mimeType)
            }
        }
        if (Build.VERSION.SDK_INT >= 26) {
            // Keep important priority while foregrounded; release when backgrounded and idle,
            // and raise to non-waived while a generation is active (onPageBusy).
            view.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true)
        }
        watchResponsiveness(view)
        // Whatever an earlier activity left paused (pauseTimers is process-wide).
        view.resumeTimers()
        view.onResume()
        root.addView(view, 0, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        return view
    }

    /**
     * A renderer that stops answering input for [UNRESPONSIVE_LIMIT_MS] while
     * the user is looking is ended, which [onRenderGone] then recovers from.
     * (Android 10+ with a recent WebView; elsewhere the resume probe covers it.)
     */
    private fun watchResponsiveness(view: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_VIEW_RENDERER_CLIENT_BASIC_USAGE)) return
        WebViewCompat.setWebViewRenderProcessClient(view, object : WebViewRenderProcessClient() {
            override fun onRenderProcessUnresponsive(view: WebView, renderer: WebViewRenderProcess?) {
                val now = SystemClock.uptimeMillis()
                if (!resumed) {
                    unresponsiveSince = 0L
                    return
                }
                if (unresponsiveSince == 0L) {
                    unresponsiveSince = now
                    Log.w(TAG, "The page stopped responding")
                } else if (now - unresponsiveSince >= UNRESPONSIVE_LIMIT_MS) {
                    unresponsiveSince = 0L
                    Log.w(TAG, "The page has not responded for ${UNRESPONSIVE_LIMIT_MS / 1000} s; ending its renderer")
                    endRenderer(view, "stayed unresponsive")
                }
            }

            override fun onRenderProcessResponsive(view: WebView, renderer: WebViewRenderProcess?) {
                if (unresponsiveSince != 0L) Log.i(TAG, "The page is responding again")
                unresponsiveSince = 0L
            }
        })
    }

    /** Ends a hung renderer (onRenderProcessGone follows), or replaces the WebView where that is not possible. */
    private fun endRenderer(view: WebView, why: String) {
        val renderer = if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_VIEW_RENDERER_TERMINATE))
            WebViewCompat.getWebViewRenderProcess(view) else null
        if (renderer == null || !renderer.terminate()) onRenderGone(view, why)
    }

    /**
     * Drops the dead WebView and makes a new one. While the activity is
     * stopped the new one only loads the page on the next [onStart] (a new
     * renderer in the background would compete for the memory the system is
     * short of). Too many losses in a row and it stops with a retry button.
     */
    private fun onRenderGone(view: WebView, why: String) {
        // An earlier WebView reporting late is already detached.
        if (view !== webView || destroyed || gaveUp) return
        Log.w(TAG, "WebView renderer $why")
        val retryNow = recovery.canRetry(SystemClock.uptimeMillis())
        discardWebView()
        webView = createWebView()
        if (!retryNow) {
            Log.e(TAG, "Repeated WebView renderer losses. Waiting for manual retry.")
            showFailure(if (korean)
                "화면이 여러 번 종료됐어요.\n\n다른 앱을 닫고 다시 시도하세요. 계속되면 Android System WebView 또는 Chrome을 업데이트하세요."
            else
                "The screen closed repeatedly.\n\nClose other apps and try again. If this continues, update Android System WebView or Chrome.")
            return
        }
        if (started) render() else showStatus("Reloading…")
    }

    /** Detaches and destroys the current WebView; [render] then loads the page into the next one. */
    private fun discardWebView() {
        val old = webView
        try { shellScript?.remove() } catch (_: Exception) {}
        shellScript = null
        loadedPort = 0
        loadedToken = null
        unresponsiveSince = 0L
        probeSerial++
        // pauseTimers is process-wide: the next WebView must start with them running.
        resumeTimers()
        pageReportsBusy = false
        pageBusy = false
        ServerService.clearReplyProgress()
        // The old page's generation is gone with it; its locks must not
        // outlive it (the new page reports its own state when it loads).
        holdGenerationLocks(false)
        root.removeView(old)
        try {
            old.stopLoading()
            old.destroy()
        } catch (error: Exception) {
            Log.w(TAG, "Destroying the old WebView failed", error)
        }
    }

    private var serverUnresponsive = false

    /** Stops on a message with a retry button; [render] leaves it alone until the user taps it. */
    private fun showFailure(text: String) {
        gaveUp = true
        showStatus(text)
        retry.visibility = View.VISIBLE
    }

    private fun retryAfterFailure() {
        val restartServer = serverUnresponsive
        serverUnresponsive = false
        gaveUp = false
        recovery.reset()
        discardWebView()
        webView = createWebView()
        if (restartServer) {
            val intent = Intent(this, ServerService::class.java).apply {
                action = ServerService.ACTION_RESTART
            }
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent) else startService(intent)
        } else if (ServerService.state != ServerService.State.READY) {
            startServerService()
        }
        render()
        checkHealth()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        bridge.receive(intent)
    }

    override fun onPause() {
        AppUpdater.paused(this)
        bridge.inFront = false
        resumed = false
        probeSerial++
        super.onPause()
    }

    /**
     * Signs the page in without the server password, like the desktop shell:
     * ServerService's per-start token reaches only documents on the server's
     * own origin, at document start.
     */
    private fun installShellToken(port: Int, token: String?) {
        shellScript?.remove()
        shellScript = null
        if (token.isNullOrEmpty() || !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return
        val origin = "http://127.0.0.1:$port"
        val script = "if (location.origin === ${JSONObject.quote(origin)}) " +
            "window.__RISUPOST_SHELL__ = Object.freeze({ token: ${JSONObject.quote(token)} });"
        shellScript = WebViewCompat.addDocumentStartJavaScript(webView, script, setOf(origin))
    }

    /**
     * Draws edge to edge on every API level (Android 15+ forces it for
     * targetSdk 35; doing it everywhere keeps one code path) and pads the
     * content itself: below the status bar and any display cutout, and above
     * the keyboard. The navigation bar (3-button or gesture handle) always
     * stays visible and the content is padded above / beside it.
     */
    private fun setUpSystemBars(root: View) {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = APP_BACKGROUND
        // Android 15+ ignores navigationBarColor and draws the root background
        // behind the bar; without this, 3-button navigation gets a translucent
        // light scrim instead of the app's dark colour.
        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
        if (Build.VERSION.SDK_INT >= 28) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        WindowCompat.getInsetsController(window, root).apply {
            isAppearanceLightStatusBars = false     // light icons on the dark background
            isAppearanceLightNavigationBars = false
            // Undo any hidden state left from earlier versions; nothing hides it now.
            show(WindowInsetsCompat.Type.navigationBars())
        }

        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val top = insets.getInsets(WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.displayCutout())
            val cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
            val nav = insets.getInsets(WindowInsetsCompat.Type.navigationBars())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            // Max, not sum: the keyboard inset already covers the navigation
            // bar beneath it, so the input sits right on top of the keyboard.
            val left = maxOf(cutout.left, nav.left)
            val right = maxOf(cutout.right, nav.right)
            val bottom = maxOf(ime.bottom, nav.bottom, cutout.bottom)
            if (view.paddingLeft != left || view.paddingTop != top.top ||
                view.paddingRight != right || view.paddingBottom != bottom
            ) {
                view.setPadding(left, top.top, right, bottom)
                Log.i(TAG, "Insets applied: top=${top.top} left=$left right=$right bottom=$bottom (ime=${ime.bottom}, nav=${nav.bottom})")
            }
            WindowInsetsCompat.CONSUMED
        }
    }

    override fun onResume() {
        super.onResume()
        bridge.inFront = true
        resumed = true
        AppUpdater.resumed(this, pageBusy)
        resumeTimers()
        checkHealth()
    }

    override fun onStart() {
        super.onStart()
        started = true
        visibleActivities++
        ServerService.setScreenVisible(visibleActivities > 0)
        NativeServer.tryCall("setScreenVisible") { NativeServer.setScreenVisible(visibleActivities > 0) }
        resumeTimers()
        ServerService.addListener(onServerState)
        startServerService()
        render()
    }

    private fun startServerService() {
        val intent = Intent(this, ServerService::class.java)
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent) else startService(intent)
    }

    /**
     * Back in front: the page must still answer a trivial script and the
     * server GET /. A hung page gets a new WebView; a server that does not
     * answer gets a message with a retry button instead of a frozen screen.
     */
    private fun checkHealth() {
        if (gaveUp || ServerService.state != ServerService.State.READY || loadedPort == 0) return
        val serial = ++probeSerial
        val view = webView
        var answered = SystemClock.uptimeMillis() - lastLoadAt < PAGE_LOAD_GRACE_MS
        if (!answered) view.evaluateJavascript("1") { answered = true }
        val probeWaitMs = if (pageBusy) 35_000L else PAGE_PROBE_MS
        ui.postDelayed({
            if (serial == probeSerial && view === webView && resumed && !answered) {
                Log.w(TAG, "The page did not answer within ${probeWaitMs / 1000} s of returning")
                endRenderer(view, "did not answer")
            }
        }, probeWaitMs)
        val port = loadedPort
        thread(name = "pr-health", isDaemon = true) {
            // Retry once after a short delay so a transient wake/flush stall
            // does not falsely declare the local server unresponsive.
            var ok = serverAnswers(port)
            if (!ok) {
                try { Thread.sleep(1_500L) } catch (_: InterruptedException) {}
                if (serial == probeSerial && port == loadedPort && resumed) {
                    ok = serverAnswers(port)
                } else {
                    return@thread
                }
            }
            ui.post {
                if (!ok && serial == probeSerial && port == loadedPort) {
                    Log.w(TAG, "The local server on port $port does not answer")
                    serverUnresponsive = true
                    showFailure("로컬 서버가 응답하지 않습니다.")
                }
            }
        }
    }

    /**
     * In the background the page keeps polling (sync status, plugins, its
     * own timers) and so keeps its renderer busy and big. Once it is hidden
     * and has said it is idle for [IDLE_PAUSE_MS], its timers and DOM work
     * are paused; never while it generates (a response stream must not
     * stall), and never for a page that does not report (an older screen).
     * The server, its saves and device sync keep running.
     */
    private fun onPageBusy(busy: Boolean) {
        if (destroyed) return
        pageReportsBusy = true
        // Before the early return: pageBusy is per process, and a new
        // activity must still take (or drop) its own locks.
        holdGenerationLocks(busy)
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, !busy)
            } catch (_: Exception) {}
        }
        if (pageBusy == busy) return
        pageBusy = busy
        if (busy) {
            ui.removeCallbacks(pauseWhenIdle)
            resumeTimers()
        } else {
            if (visibleActivities == 0) {
                ui.removeCallbacks(settleHiddenPage)
                settleHiddenPage.run()
            }
            schedulePause()
        }
    }

    /**
     * While a response is being generated the app is often sent to the
     * background, and with the screen off the CPU sleeps and Wi-Fi powers
     * down: the reply's connection dies without a word and the page waits on
     * it forever. A partial wake lock and a Wi-Fi lock keep both up for the
     * generation, at most [GENERATION_LOCK_MAX_MS]. Both locks are not
     * reference counted, so a repeated acquire or release is harmless; they
     * are always released when the page is no longer busy, at the limit, and
     * in [onDestroy].
     */
    private fun holdGenerationLocks(hold: Boolean) {
        ui.removeCallbacks(releaseGenerationLocksAtLimit)
        if (hold && !destroyed) {
            try {
                val lock = generationWakeLock
                    ?: (getSystemService(POWER_SERVICE) as PowerManager)
                        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, GENERATION_LOCK_TAG)
                        .apply { setReferenceCounted(false) }
                        .also { generationWakeLock = it }
                lock.acquire(GENERATION_LOCK_MAX_MS)
            } catch (error: Exception) {
                Log.w(TAG, "Wake lock not taken: ${error.message}")
            }
            try {
                val lock = generationWifiLock
                    ?: (applicationContext.getSystemService(WIFI_SERVICE) as WifiManager)
                        .createWifiLock(wifiLockMode(), GENERATION_LOCK_TAG)
                        .apply { setReferenceCounted(false) }
                        .also { generationWifiLock = it }
                if (!lock.isHeld) lock.acquire()
            } catch (error: Exception) {
                Log.w(TAG, "Wi-Fi lock not taken: ${error.message}")
            }
            // The wake lock times out by itself; the Wi-Fi lock has no timeout.
            ui.postDelayed(releaseGenerationLocksAtLimit, GENERATION_LOCK_MAX_MS)
            return
        }
        try {
            generationWakeLock?.let { if (it.isHeld) it.release() }
        } catch (error: Exception) {
            Log.w(TAG, "Wake lock release failed: ${error.message}")
        }
        try {
            generationWifiLock?.let { if (it.isHeld) it.release() }
        } catch (error: Exception) {
            Log.w(TAG, "Wi-Fi lock release failed: ${error.message}")
        }
    }

    /** HIGH_PERF keeps Wi-Fi up with the screen off; it is a no-op from Android 14, where nothing replaces it for the background. */
    @Suppress("DEPRECATION")
    private fun wifiLockMode(): Int = WifiManager.WIFI_MODE_FULL_HIGH_PERF

    private fun schedulePause() {
        ui.removeCallbacks(pauseWhenIdle)
        if (!PAUSE_TIMERS_WHEN_HIDDEN || destroyed) return
        if (visibleActivities == 0 && pageReportsBusy && !pageBusy) ui.postDelayed(pauseWhenIdle, IDLE_PAUSE_MS)
    }

    private fun pauseIfIdle() {
        // Checked again now: no activity of this process may be showing.
        if (!PAUSE_TIMERS_WHEN_HIDDEN || destroyed || isFinishing || visibleActivities > 0) return
        if (!pageReportsBusy || pageBusy || timersPaused) return
        Log.i(TAG, "Hidden and idle: pausing the page's timers")
        webView.onPause()
        webView.pauseTimers()
        timersPaused = true
    }

    /**
     * Pauses per-WebView rendering, animations, and GPU compositing when hidden
     * and idle without touching process-wide `pauseTimers()` (which caused the
     * 0.6.1 cross-activity freeze bug).
     */
    private fun pauseWebViewRendering() {
        if (destroyed || webViewPaused || visibleActivities > 0 || pageBusy) return
        webViewPaused = true
        webView.onPause()
    }

    /**
     * Unconditional: resuming running timers is harmless, and the flag
     * cannot know about a pause made by another activity's WebView.
     */
    private fun resumeTimers() {
        ui.removeCallbacks(settleHiddenPage)
        ui.removeCallbacks(pauseWhenIdle)
        if (destroyed) return
        val wasPaused = timersPaused
        timersPaused = false
        webViewPaused = false
        webView.resumeTimers()
        webView.onResume()
        if (wasPaused) Log.i(TAG, "Page timers resumed")
    }

    /** The server has not become ready in [START_TIMEOUT_MS]: say so, with a retry, instead of waiting forever. */
    private fun onStartTimeout() {
        if (destroyed || ServerService.state == ServerService.State.READY) return
        Log.w(TAG, "The server is still not ready after ${START_TIMEOUT_MS / 1000} s (state ${ServerService.state})")
        showFailure("로컬 서버가 시작되지 않습니다.\n\n${ServerService.failure.orEmpty()}")
    }

    private fun serverAnswers(port: Int): Boolean = try {
        val connection = URL("http://127.0.0.1:$port/").openConnection() as HttpURLConnection
        connection.connectTimeout = 3_000
        connection.readTimeout = 10_000
        connection.setRequestProperty("Accept-Encoding", "identity")
        val code = connection.responseCode
        connection.disconnect()
        code in 200..499
    } catch (error: Exception) {
        Log.w(TAG, "Health check GET / failed: ${error.message}")
        false
    }

    private val settleHiddenPage = Runnable {
        if (!destroyed && visibleActivities == 0 && !pageBusy) {
            // Also flush replies completed after the onStop snapshot.
            if (ServerService.state == ServerService.State.READY) ServerFlush.request(ServerService.port)
            pauseWebViewRendering()
        }
    }

    override fun onStop() {
        started = false
        visibleActivities = (visibleActivities - 1).coerceAtLeast(0)
        ui.removeCallbacks(startTimedOut)
        ServerService.setScreenVisible(visibleActivities > 0)
        NativeServer.tryCall("setScreenVisible") { NativeServer.setScreenVisible(visibleActivities > 0) }
        if (visibleActivities == 0) {
            ui.removeCallbacks(settleHiddenPage)
            if (pageBusy) {
                // Give screen-off work a full bounded lease even after a long foreground run.
                holdGenerationLocks(true)
            } else {
                // Allow a queued setBusy message to reach the UI thread first.
                ui.postDelayed(settleHiddenPage, 5_000L)
            }
        }
        schedulePause()
        ServerService.removeListener(onServerState)
        // Leaving the screen (home, app switch, screen off) is when the app is
        // most likely to be killed; save what the server still holds in memory,
        // then release rebuildable server caches when backgrounded and idle.
        if (ServerService.state == ServerService.State.READY) {
            if (visibleActivities == 0 && !pageBusy) {
                // Ask the frontend to shed rebuildable UI caches before backgrounding,
                // then flush and trim sequentially on one worker thread to avoid an RSS spike.
                try {
                    webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('risupost-memory-trim',{detail:{level:20}}))", null)
                } catch (_: Exception) {}
                val currentPort = ServerService.port
                thread(name = "pr-bg-trim", isDaemon = true) {
                    ServerFlush.flushNow(currentPort)
                    NativeServer.tryCall("trimMemory") { NativeServer.trimMemory(ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) }
                }
            } else {
                ServerFlush.request(ServerService.port)
            }
        }
        super.onStop()
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (destroyed) return
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_MODERATE || level == ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) {
            try {
                webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('risupost-memory-trim',{detail:{level:$level}}))", null)
            } catch (_: Exception) {}
        }
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) {
            try { webView.clearCache(false) } catch (_: Exception) {}
        }
    }

    override fun onDestroy() {
        holdGenerationLocks(false)
        destroyed = true
        // Nothing of this activity may run later (a delayed pause once froze
        // the next activity's page), and its page must not live on detached.
        ui.removeCallbacksAndMessages(null)
        ServerService.removeListener(onServerState)
        bridge.onBusy = null
        ServerService.clearReplyProgress()
        try {
            webView.resumeTimers()
            timersPaused = false
            root.removeView(webView)
            webView.destroy()
        } catch (error: Exception) {
            Log.w(TAG, "Destroying the WebView failed", error)
        }
        super.onDestroy()
    }

    private fun render() {
        if (gaveUp || destroyed) return
        ui.removeCallbacks(startTimedOut)
        when (ServerService.state) {
            ServerService.State.READY -> {
                val port = ServerService.port
                webView.resumeTimers()
                webView.onResume()
                if (loadedPort != port || loadedToken != ServerService.shellToken) {
                    loadedPort = port
                    loadedToken = ServerService.shellToken
                    installShellToken(port, loadedToken)
                    lastLoadAt = SystemClock.uptimeMillis()
                    // A (re)load replaces the page and any generation it ran;
                    // the new page reports its own busy state once loaded.
                    holdGenerationLocks(false)
                    webView.loadUrl("http://127.0.0.1:$port/")
                }
                webView.visibility = View.VISIBLE
                statusPane.visibility = View.GONE
                retry.visibility = View.GONE
            }
            ServerService.State.STARTING, ServerService.State.STOPPED -> {
                val percent = ServerService.unpackProgress
                showStatus(
                    if (percent >= 0) "Preparing RisuPost for first use…\n\n$percent%"
                    else "Starting the local server…"
                )
                // Progress re-renders (and so re-arms this); a start that never finishes gets a retry.
                if (started) ui.postDelayed(startTimedOut, START_TIMEOUT_MS)
            }
            ServerService.State.FAILED -> showFailure("The local server could not start.\n\n${ServerService.failure.orEmpty()}")
        }
    }

    private fun showStatus(text: String) {
        loadedPort = 0
        webView.visibility = View.INVISIBLE
        statusPane.visibility = View.VISIBLE
        retry.visibility = View.GONE
        status.text = text
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == Downloads.REQUEST_SAVE) {
            downloads.onSaveResult(resultCode, data)
            return
        }
        if (requestCode == REQUEST_FILE) {
            fileCallback?.onReceiveValue(FilePicker.result(resultCode, data, fileMultiple))
            fileCallback = null
            return
        }
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
    }

    /**
     * Back asks the page what it means (window.__risupostBack, see
     * src/ts/native/backButton.ts): close a panel, leave the chat, ...
     * Nothing to close there, an older page that does not answer, or a page
     * that does not answer in time: the app goes to the background, never
     * finished, so the page and a reply it is generating keep running.
     *
     * Never WebView.goBack(): that walks the WebView's session history, which
     * skips entries a script added without a tap and so could reach an older
     * document of the page. Leaving it runs the page's leave check (a dialog
     * that blocks the page until answered) or reloads the page, dropping a
     * reply in progress (0.7.3: "back during a reply froze the card").
     */
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (backPending || loadedPort == 0 || webView.visibility != View.VISIBLE) {
            // A second press while the page has not answered, or no page yet.
            backPending = false
            backSerial++
            moveTaskToBack(true)
            return
        }
        backPending = true
        val serial = ++backSerial
        val leave = {
            if (serial == backSerial && backPending) {
                backPending = false
                moveTaskToBack(true)
            }
        }
        ui.postDelayed(leave, BACK_ANSWER_MS)
        try {
            webView.evaluateJavascript(BACK_JS) { result ->
                if (serial != backSerial || !backPending) return@evaluateJavascript
                ui.removeCallbacks(leave)
                backPending = false
                if (result != "true") moveTaskToBack(true)
            }
        } catch (error: Exception) {
            Log.w(TAG, "Asking the page about back failed", error)
            ui.removeCallbacks(leave)
            backPending = false
            moveTaskToBack(true)
        }
    }
}
