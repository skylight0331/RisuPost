package dev.risupost.local

import org.junit.Assert.assertEquals
import org.junit.Test

class FilePickerTest {
    // A stand-in for MimeTypeMap: knows common types, not RisuAI's own extensions.
    private val known = mapOf(
        "json" to "application/json",
        "js" to "text/javascript",
        "ts" to "video/mp2t",
        "png" to "image/png",
        "jpg" to "image/jpeg",
        "jpeg" to "image/jpeg",
        "webp" to "image/webp",
        "ogg" to "audio/ogg",
    )
    private val any = emptyList<String>()
    private fun types(vararg accept: String) = FilePicker.mimeTypes(arrayOf(*accept)) { known[it] }

    @Test fun anUnknownExtensionShowsEveryFile() {
        // The preset import: WebView itself would offer application/json only.
        assertEquals(any, types(".json", ".preset", ".risupreset", ".risup"))
        assertEquals(any, types(".risum"))
        assertEquals(any, types(".json", ".lorebook"))
    }

    @Test fun nonMediaTypesShowEveryFile() {
        // A .json saved as application/octet-stream must stay choosable.
        assertEquals(any, types(".json"))
        assertEquals(any, types(".js", ".ts"))
        assertEquals(any, types("image/*", ".json"))
    }

    @Test fun mediaNarrowsToWildcards() {
        assertEquals(listOf("image/*"), types(".png", ".jpg", ".jpeg", ".webp"))
        assertEquals(listOf("image/*"), types(".PNG"))
        assertEquals(listOf("image/*", "audio/*"), types(".png", ".ogg"))
        assertEquals(listOf("image/*"), types("image/*", "image/png"))
    }

    @Test fun emptyOrWildcardMeansAny() {
        assertEquals(any, FilePicker.mimeTypes(null) { known[it] })
        assertEquals(any, types())
        assertEquals(any, types(""))
        assertEquals(any, types("*"))
        assertEquals(any, types("*/*", ".png"))
        assertEquals(any, types("."))
    }

    @Test fun aJoinedListIsSplit() {
        assertEquals(listOf("image/*", "audio/*"), types(".png, .ogg"))
    }
}
