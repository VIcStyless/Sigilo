package io.github.vicstyless.sigilo.tracker

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

class FixesTest {
    private fun fix(t: Long) = Fix(41.0, 2.0, 5f, t)

    @Test fun staysWithOneReceiver() {
        val c = Chooser()
        assertTrue(c.take("gps", 6f, 0)); assertFalse(c.take("network", 30f, 100)); assertFalse(c.take("fused", 6f, 200)); assertTrue(c.take("gps", 7f, 1000))
        assertTrue("one clearly better takes over", c.take("fused", 3f, 1100)); assertFalse(c.take("gps", 6f, 1200))
        assertTrue("and any will do when the chosen one goes quiet", c.take("network", 40f, 6000))
    }

    @Test fun thinsTheOldestWithoutCoverage() {
        val b = Outbox(100); for (i in 0L..5000L) b.add(fix(i))
        assertTrue(b.size <= 100); val l = b.peek(200); assertEquals(5000L, l.last().t); assertTrue("something of the beginning is left", l.first().t < 2500); assertEquals(l.map { it.t }.sorted(), l.map { it.t })
        b.drop(10); assertEquals(l.size - 10, b.size); b.drop(500); assertEquals(0, b.size)
    }

    @Test fun learnsTheServersTime() {
        val c = ServerClock(); c.answer(1000, 1100, 51_050); assertEquals(50_000L, c.shift)
        c.answer(2000, 5000, 52_100); assertEquals("a slow answer says little", 50_000L, c.shift); c.answer(6000, 6080, 56_045); assertTrue(abs(c.shift - 50_005) <= 1)
    }

    @Test fun compassKnowsTrueNorth() {
        // Flat, top edge to magnetic north, where magnetic north is 10° east of true north.
        val flat = floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 1f); val a = Compass.aim(Compass.trueNorth(flat, Math.toRadians(10.0).toFloat())); assertEquals(10f, a[0], 0.01f); assertEquals(0f, a[1], 0.01f)
        // Held up, back camera to the east: the phone's right is south, its top is up and its face looks west.
        val up = floatArrayOf(0f, 0f, -1f, -1f, 0f, 0f, 0f, 1f, 0f); val b = Compass.aim(up); assertEquals(90f, b[0], 0.01f); assertEquals(90f, b[1], 0.01f)
    }
}
