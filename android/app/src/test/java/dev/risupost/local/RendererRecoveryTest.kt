package dev.risupost.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RendererRecoveryTest {
    @Test fun slowFailedLaunchesAlsoStop() {
        val policy = RendererRecovery()
        repeat(3) { assertTrue(policy.canRetry(it * 45_000L)) }
        assertFalse(policy.canRetry(135_000L))
        policy.reset()
        assertTrue(policy.canRetry(136_000L))
    }

    @Test fun completingARealPageBreaksTheStreak() {
        val policy = RendererRecovery()
        repeat(8) {
            assertTrue(policy.canRetry(it * 45_000L))
            policy.pageLoaded()
        }
    }

    @Test fun shortLivedPagesDoNotDefeatTheRollingLimit() {
        val policy = RendererRecovery()
        repeat(3) {
            assertTrue(policy.canRetry(it * 20_000L))
            policy.pageLoaded()
        }
        assertFalse(policy.canRetry(60_000L))
        policy.reset()
        assertTrue(policy.canRetry(60_001L))
    }
}
