package dev.risupost.local

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.webkit.MimeTypeMap
import android.webkit.WebChromeClient.FileChooserParams

/**
 * The system picker for the page's `<input type=file>`.
 *
 * WebView's own [FileChooserParams.createIntent] turns the accept list into
 * MIME types through a fixed table and drops every extension it does not know
 * (.risup, .risupreset, .risum, .charx, .lorebook, .risutheme, .ogg, ...). With
 * `accept=".json,.risup"` the picker is then limited to application/json and a
 * .risup cannot be chosen. [FileChooserParams.parseResult] also reads only
 * `data`, so picking several files returns nothing.
 *
 * Here the picker narrows only for media, and only to top-level wildcards
 * ("image/" + "*" and the same for audio and video; written apart because
 * Kotlin comments nest), where a type-specific picker (the gallery)
 * helps. Anything else shows every file: a file's MIME type on the phone is
 * often what a browser recorded at download time (application/octet-stream,
 * text/plain), so even a correctly named .json can fail an exact filter. The
 * page filters by extension anyway and says when a file is the wrong kind.
 */
object FilePicker {

    private val MEDIA = setOf("image", "audio", "video")

    /**
     * The MIME types to offer for an accept list: distinct media wildcards in
     * first-seen order when every entry is image, audio or video, otherwise an
     * empty list for "any file". [mimeOf] maps an extension without its dot
     * ("png") to a MIME type.
     */
    fun mimeTypes(accept: Array<String>?, mimeOf: (String) -> String?): List<String> {
        val entries = accept.orEmpty()
            .flatMap { it.split(',') }
            .map { it.trim().lowercase() }
            .filter { it.isNotEmpty() }
        if (entries.isEmpty()) return emptyList()
        val types = ArrayList<String>(entries.size)
        for (entry in entries) {
            val type = when {
                entry == "*/*" -> return emptyList()
                entry.contains('/') -> entry
                entry.startsWith('.') && entry.length > 1 -> mimeOf(entry.substring(1)) ?: return emptyList()
                else -> return emptyList()
            }
            val top = type.substringBefore('/')
            if (top !in MEDIA) return emptyList()
            types.add("$top/*")
        }
        return types.distinct()
    }

    fun intent(params: FileChooserParams): Intent {
        val multiple = params.mode == FileChooserParams.MODE_OPEN_MULTIPLE
        // Folder and save modes are not used by the page; leave them to WebView.
        if (!multiple && params.mode != FileChooserParams.MODE_OPEN) return params.createIntent()
        val types = mimeTypes(params.acceptTypes) { MimeTypeMap.getSingleton().getMimeTypeFromExtension(it) }
        return Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = types.singleOrNull() ?: "*/*"
            if (types.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray())
            if (multiple) putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        }
    }

    /** The picked files, or null when nothing was picked (the page's cancel). */
    fun result(resultCode: Int, data: Intent?, multiple: Boolean): Array<Uri>? {
        if (resultCode != Activity.RESULT_OK || data == null) return null
        val clip = data.clipData
        val fromClip = if (clip == null) emptyList() else (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }
        val uris = fromClip.ifEmpty { listOfNotNull(data.data) }.distinct()
        if (uris.isEmpty()) return null
        return (if (multiple) uris else uris.take(1)).toTypedArray()
    }
}
