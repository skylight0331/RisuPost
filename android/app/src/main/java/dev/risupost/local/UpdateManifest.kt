package dev.risupost.local

import org.json.JSONObject
import java.net.URL

/**
 * The in-app update's rules as pure functions (UpdateManifestTest): which
 * addresses may be fetched, version order, and the release manifest
 * (android.json, written by scripts/release/prepare-release.mjs):
 *
 *   { "versionName": "0.7.0", "versionCode": 11, "notes": "...", "pubDate": 1764000000000,
 *     "apks": { "arm64-v8a": { "url": "https://github.com/.../RisuPost_0.7.0_android_arm64.apk",
 *                              "sha256": "<64 hex>", "size": 63886329 },
 *               "x86_64": { ... } } }
 */
object UpdateManifest {
    /** A GitHub release download: the release URL, then its redirect to the asset storage. */
    val ALLOWED_HOSTS = setOf(
        "github.com",
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com",
        "github-releases.githubusercontent.com",
    )
    const val MAX_NOTES = 20_000
    /** Larger than any APK this app ships; a manifest claiming more is refused. */
    const val MAX_APK_BYTES = 400L * 1024 * 1024

    class Apk(val url: String, val sha256: String, val size: Long)

    class Manifest(
        val versionName: String,
        val versionCode: Long,
        val notes: String,
        val pubDate: Long?,
        val apks: Map<String, Apk>,
    )

    /** https on 443 to a GitHub release host, no credentials; a test build also takes http://127.0.0.1. */
    fun urlAllowed(text: String, testBuild: Boolean): Boolean {
        val url = try { URL(text) } catch (_: Exception) { return false }
        if (!url.userInfo.isNullOrEmpty()) return false
        val host = url.host?.lowercase() ?: return false
        if (testBuild && url.protocol == "http" && host == "127.0.0.1") return true
        return url.protocol == "https" && (url.port == -1 || url.port == 443) && host in ALLOWED_HOSTS
    }

    private val SEMVER = Regex("^v?(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-([0-9A-Za-z.-]+))?(?:\\+[0-9A-Za-z.-]+)?$")

    /** <0 older, 0 equal, >0 newer; null when either is not semver. Same order as src/ts/native/appUpdateModel.ts. */
    fun compareSemver(a: String, b: String): Int? {
        val x = SEMVER.matchEntire(a.trim()) ?: return null
        val y = SEMVER.matchEntire(b.trim()) ?: return null
        for (i in 1..3) {
            val p = x.groupValues[i].toBigInteger()
            val q = y.groupValues[i].toBigInteger()
            if (p != q) return p.compareTo(q)
        }
        val xp = x.groupValues[4].let { if (it.isEmpty()) emptyList() else it.split('.') }
        val yp = y.groupValues[4].let { if (it.isEmpty()) emptyList() else it.split('.') }
        if (xp.any { it.isEmpty() } || yp.any { it.isEmpty() }) return null
        if (xp.isEmpty() || yp.isEmpty()) return yp.size.compareTo(xp.size)
        for (i in 0 until maxOf(xp.size, yp.size)) {
            val p = xp.getOrNull(i) ?: return -1
            val q = yp.getOrNull(i) ?: return 1
            val pn = p.all { it.isDigit() }
            val qn = q.all { it.isDigit() }
            val order = when {
                pn && qn -> p.toBigInteger().compareTo(q.toBigInteger())
                pn != qn -> if (pn) -1 else 1
                else -> p.compareTo(q)
            }
            if (order != 0) return order
        }
        return 0
    }

    /** Strictly newer by both numbers; never the same or an older version. */
    fun isUpdate(manifest: Manifest, currentCode: Long, currentName: String): Boolean =
        manifest.versionCode > currentCode && (compareSemver(manifest.versionName, currentName) ?: -1) > 0

    /** Throws IllegalArgumentException for anything malformed. */
    fun parse(text: String, testBuild: Boolean): Manifest {
        val root = try { JSONObject(text) } catch (e: Exception) { throw IllegalArgumentException("not JSON") }
        val name = root.optString("versionName", "").removePrefix("v")
        require(compareSemver(name, name) == 0) { "versionName is not semver" }
        val code = root.optLong("versionCode", -1)
        require(code in 1..2_100_000_000) { "bad versionCode" }
        val notes = root.optString("notes", "").take(MAX_NOTES)
        val pubDate = if (root.has("pubDate") && !root.isNull("pubDate")) root.optLong("pubDate", -1).takeIf { it > 0 } else null
        val apks = linkedMapOf<String, Apk>()
        val list = root.optJSONObject("apks") ?: throw IllegalArgumentException("no apks")
        for (abi in list.keys()) {
            val item = list.optJSONObject(abi) ?: continue
            val url = item.optString("url", "")
            val sha = item.optString("sha256", "").lowercase()
            val size = item.optLong("size", -1)
            require(urlAllowed(url, testBuild)) { "apk url for $abi is not a GitHub release" }
            require(Regex("^[0-9a-f]{64}$").matches(sha)) { "bad sha256 for $abi" }
            require(size in 1..MAX_APK_BYTES) { "bad size for $abi" }
            apks[abi] = Apk(url, sha, size)
        }
        require(apks.isNotEmpty()) { "no apks" }
        return Manifest(name, code, notes, pubDate, apks)
    }

    /** The first of this device's ABIs (most preferred first) the release has. */
    fun pickApk(manifest: Manifest, deviceAbis: List<String>): Pair<String, Apk>? {
        for (abi in deviceAbis) manifest.apks[abi]?.let { return abi to it }
        return null
    }
}
