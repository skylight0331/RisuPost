package dev.risupost.local

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdateManifestTest {
    private val sha = "a".repeat(64)

    private fun manifest(
        name: String = "0.7.0",
        code: Long = 11,
        url: String = "https://github.com/o/r/releases/download/v0.7.0/RisuPost_0.7.0_android_arm64.apk",
        hash: String = sha,
        size: Long = 1000,
    ) = """{"versionName":"$name","versionCode":$code,"notes":"Fixes","pubDate":1764000000000,
        "apks":{"arm64-v8a":{"url":"$url","sha256":"$hash","size":$size},
                "x86_64":{"url":"https://github.com/o/r/releases/download/v0.7.0/x.apk","sha256":"$sha","size":5}}}"""

    @Test fun onlyGitHubReleaseHostsOverHttps() {
        assertTrue(UpdateManifest.urlAllowed("https://github.com/o/r/releases/latest/download/android.json", false))
        assertTrue(UpdateManifest.urlAllowed("https://objects.githubusercontent.com/x", false))
        assertTrue(UpdateManifest.urlAllowed("https://release-assets.githubusercontent.com/x?a=1", false))
        assertTrue(UpdateManifest.urlAllowed("https://github.com:443/x", false))
        for (bad in listOf(
            "http://github.com/x", "https://github.com:8443/x", "https://evil.com/x", "https://github.com.evil.com/x",
            "https://raw.githubusercontent.com/x", "https://u:p@github.com/x", "http://127.0.0.1:9/x", "file:///sdcard/x.apk", "nonsense",
        )) assertFalse(bad, UpdateManifest.urlAllowed(bad, false))
    }

    @Test fun testBuildsAddLoopbackHttpOnly() {
        assertTrue(UpdateManifest.urlAllowed("http://127.0.0.1:6300/android.json", true))
        assertFalse(UpdateManifest.urlAllowed("http://localhost:6300/android.json", true))
        assertFalse(UpdateManifest.urlAllowed("http://10.0.2.2:6300/android.json", true))
    }

    @Test fun semverOrder() {
        assertTrue(UpdateManifest.compareSemver("0.6.10", "0.6.9")!! > 0)
        assertTrue(UpdateManifest.compareSemver("0.7.0", "0.7.0-beta.2")!! > 0)
        assertTrue(UpdateManifest.compareSemver("0.7.0-beta.10", "0.7.0-beta.2")!! > 0)
        assertEquals(0, UpdateManifest.compareSemver("v0.6.3", "0.6.3"))
        assertNull(UpdateManifest.compareSemver("0.6", "0.6.3"))
        assertNull(UpdateManifest.compareSemver("latest", "0.6.3"))
    }

    @Test fun parsesAndPicksTheDeviceAbi() {
        val m = UpdateManifest.parse(manifest(), false)
        assertEquals("0.7.0", m.versionName)
        assertEquals(11L, m.versionCode)
        assertEquals(1764000000000L, m.pubDate)
        assertEquals("arm64-v8a", UpdateManifest.pickApk(m, listOf("arm64-v8a", "armeabi-v7a"))!!.first)
        assertEquals("x86_64", UpdateManifest.pickApk(m, listOf("x86_64", "x86"))!!.first)
        assertNull(UpdateManifest.pickApk(m, listOf("armeabi-v7a")))
    }

    @Test fun refusesBadManifests() {
        fun bad(text: String) = try { UpdateManifest.parse(text, false); false } catch (_: IllegalArgumentException) { true }
        assertTrue(bad("not json"))
        assertTrue(bad(manifest(name = "seven")))
        assertTrue(bad(manifest(code = 0)))
        assertTrue(bad(manifest(url = "https://evil.com/x.apk")))
        assertTrue(bad(manifest(url = "http://github.com/x.apk")))
        assertTrue(bad(manifest(hash = "abc")))
        assertTrue(bad(manifest(size = 0)))
        assertTrue(bad(manifest(size = UpdateManifest.MAX_APK_BYTES + 1)))
        assertTrue(bad("""{"versionName":"0.7.0","versionCode":11,"apks":{}}"""))
    }

    @Test fun onlyStrictlyNewerOnBothNumbers() {
        val m = UpdateManifest.parse(manifest(name = "0.7.0", code = 11), false)
        assertTrue(UpdateManifest.isUpdate(m, 10, "0.6.3"))
        assertFalse(UpdateManifest.isUpdate(m, 11, "0.6.3"))
        assertFalse(UpdateManifest.isUpdate(m, 12, "0.6.3"))
        assertFalse(UpdateManifest.isUpdate(m, 10, "0.7.0"))
        assertFalse(UpdateManifest.isUpdate(m, 10, "0.8.0"))
    }
}
