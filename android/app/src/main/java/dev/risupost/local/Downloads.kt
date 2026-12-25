package dev.risupost.local

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.DocumentsContract
import android.util.Base64
import android.util.Log
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.WebView
import android.widget.Toast
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread

/**
 * Saves what the web UI downloads. A WebView has no download manager of its
 * own, so every download ends in a system "save as" dialog (Storage Access
 * Framework, no storage permission needed on any API level):
 *
 *  - Server URLs (backup export) are streamed from the local server straight
 *    into the chosen file, with the WebView's session cookie.
 *  - blob: and data: URLs (character and chat exports) only exist inside the
 *    page, so page script reads them and hands the bytes over in chunks
 *    through a JavaScript interface; they are spooled to a cache file first.
 */
class Downloads(private val activity: Activity, private val currentWebView: () -> WebView) {

    /** The activity's WebView now; MainActivity replaces it when its renderer dies. */
    private val webView: WebView get() = currentWebView()


    companion object {
        private const val TAG = "PocketRisu"
        const val REQUEST_SAVE = 3
        const val BRIDGE = "RisuPostDownloads"

        /**
         * Remembers the file name of the last download link clicked, since the
         * download listener is not told the anchor's `download` attribute and
         * the page removes the anchor right after clicking it.
         */
        const val HOOK_JS = """(function(){
  if (window.__risupostDl) return; window.__risupostDl = {};
  document.addEventListener('click', function(e){
    var a = e.target && e.target.closest ? e.target.closest('a[download]') : null;
    if (a && a.href) window.__risupostDl[a.href] = a.getAttribute('download') || '';
  }, true);
})();"""
    }

    private class Pending(val name: String, val mime: String, val spoolId: String?, val write: (Uri) -> Unit)

    private val main = Handler(Looper.getMainLooper())
    private val spools = ConcurrentHashMap<String, File>()
    private var pending: Pending? = null

    init {
        // Spool files left behind by a download the app was killed during.
        activity.cacheDir.listFiles { f -> f.name.startsWith("download-") && f.name.endsWith(".part") }
            ?.forEach { it.delete() }
    }

    fun onDownload(url: String, contentDisposition: String?, mimeType: String?) {
        val uri = Uri.parse(url)
        when {
            url.startsWith("blob:") || url.startsWith("data:") -> readInPage(url)
            MainActivity.isLocal(uri) -> {
                val name = URLUtil.guessFileName(url, contentDisposition, mimeType)
                askWhereToSave(name, mimeType ?: "application/octet-stream") { target ->
                    copyFromServer(url, target, name)
                }
            }
            else -> MainActivity.openExternally(activity, uri)
        }
    }

    /** Called with the result of the save dialog. */
    fun onSaveResult(resultCode: Int, data: Intent?) {
        val request = pending ?: return
        pending = null
        val target = data?.data
        if (resultCode != Activity.RESULT_OK || target == null) {
            // Cancelled: drop a spooled file that will not be saved.
            request.spoolId?.let { spools.remove(it)?.delete() }
            return
        }
        request.write(target)
    }

    private fun askWhereToSave(name: String, mime: String, spoolId: String? = null, write: (Uri) -> Unit) {
        // Drop any superseded pending spool so cache files never leak on rapid double-clicks.
        pending?.spoolId?.let { spools.remove(it)?.delete() }
        pending = Pending(name, mime, spoolId, write)
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mime)
            .putExtra(Intent.EXTRA_TITLE, name)
        try {
            @Suppress("DEPRECATION")
            activity.startActivityForResult(intent, REQUEST_SAVE)
        } catch (error: Exception) {
            pending = null
            spoolId?.let { spools.remove(it)?.delete() }
            toast("No app can save files: ${error.message}")
        }
    }

    private fun copyFromServer(url: String, target: Uri, name: String) {
        val cookie = CookieManager.getInstance().getCookie(url)
        thread(name = "pr-download") {
            try {
                val connection = URL(url).openConnection() as HttpURLConnection
                if (cookie != null) connection.setRequestProperty("Cookie", cookie)
                connection.connectTimeout = 15_000
                connection.readTimeout = 60_000
                val code = connection.responseCode
                if (code !in 200..299) throw IllegalStateException("server answered $code")
                connection.inputStream.use { copyTo(it, target) }
                toast("Saved $name")
            } catch (error: Exception) {
                Log.e(TAG, "Download of $url failed", error)
                try {
                    DocumentsContract.deleteDocument(activity.contentResolver, target)
                } catch (_: Exception) {
                    // Best effort cleanup so failed downloads do not leave a 0-byte SAF file.
                }
                toast("Download failed: ${error.message}")
            }
        }
    }

    private fun copyTo(input: InputStream, target: Uri) {
        val output = activity.contentResolver.openOutputStream(target, "w")
            ?: throw IllegalStateException("cannot open $target")
        output.use { input.copyTo(it, 1 shl 16) }
    }

    private fun readInPage(url: String) {
        val quoted = org.json.JSONObject.quote(url)
        webView.evaluateJavascript(
            """(async function(){
  var url = $quoted, id = String(Date.now()) + Math.random();
  var names = window.__risupostDl || {};
  try {
    var blob = await (await fetch(url)).blob();
    var name = names[url] || '';
    delete names[url];
    $BRIDGE.begin(id);
    var size = 3 * 262144;
    for (var off = 0; off < blob.size; off += size) {
      var bytes = new Uint8Array(await blob.slice(off, off + size).arrayBuffer());
      var bin = '';
      for (var i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
      $BRIDGE.chunk(id, btoa(bin));
    }
    $BRIDGE.end(id, name, blob.type || '');
  } catch (e) { $BRIDGE.fail(id, String(e)); }
})();""",
            null,
        )
    }

    // Called from page script on a WebView binder thread.
    @JavascriptInterface
    fun begin(id: String) {
        val file = File.createTempFile("download-", ".part", activity.cacheDir)
        spools[id] = file
    }

    @JavascriptInterface
    fun chunk(id: String, base64: String) {
        val file = spools[id] ?: return
        FileOutputStream(file, true).use { it.write(Base64.decode(base64, Base64.DEFAULT)) }
    }

    @JavascriptInterface
    fun end(id: String, name: String, mime: String) {
        val file = spools[id] ?: return
        val fileName = name.ifBlank { "download" }
        val type = mime.ifBlank { "application/octet-stream" }
        main.post {
            askWhereToSave(fileName, type, spoolId = id) { target ->
                val spooled = spools.remove(id) ?: file
                thread(name = "pr-download") {
                    try {
                        spooled.inputStream().use { copyTo(it, target) }
                        toast("Saved $fileName")
                    } catch (error: Exception) {
                        Log.e(TAG, "Saving $fileName failed", error)
                        toast("Saving failed: ${error.message}")
                    } finally {
                        spooled.delete()
                    }
                }
            }
        }
    }

    @JavascriptInterface
    fun fail(id: String, message: String) {
        spools.remove(id)?.delete()
        Log.e(TAG, "Page download failed: $message")
        toast("Download failed: $message")
    }

    private fun toast(text: String) {
        main.post { Toast.makeText(activity, text, Toast.LENGTH_LONG).show() }
    }
}
