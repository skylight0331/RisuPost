package dev.risupost.local

/** Bound a crash loop even if each attempted load takes most of a minute.
 * A completed page resets consecutive failures. Rapid losses of a page
 * that briefly loaded still count against the rolling limit. */
internal class RendererRecovery {
    private val recent = ArrayDeque<Long>()
    private var beforeLoad = 0

    fun pageLoaded() {
        beforeLoad = 0
    }

    fun canRetry(now: Long): Boolean {
        while (recent.isNotEmpty() && now - recent.first() > 60_000L) recent.removeFirst()
        recent.addLast(now)
        beforeLoad++
        return recent.size <= 3 && beforeLoad <= 3
    }

    fun reset() {
        beforeLoad = 0
        recent.clear()
    }
}
