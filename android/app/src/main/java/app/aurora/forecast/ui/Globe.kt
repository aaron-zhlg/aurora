package app.aurora.forecast.ui

import android.content.Context
import android.graphics.Bitmap
import app.aurora.forecast.R
import java.time.Instant
import java.time.ZoneOffset
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * CPU per-pixel orthographic globe, ported from the web's Globe.tsx: land and sea,
 * a soft day/night terminator, sphere shading, GFS clouds and the OVATION aurora.
 */
class GlobeScene(val aurora: FloatArray?, val clouds: FloatArray?, val sun: DoubleArray) {
    companion object {
        const val W = 360
        const val H = 181
        const val MASK_W = 1024
        const val MASK_H = 512
        private const val RAD = Math.PI / 180

        @Volatile private var maskCache: ByteArray? = null

        /** 1024 × 512 land mask (0 or 255), row 0 at 90° N. */
        fun mask(context: Context): ByteArray {
            maskCache?.let { return it }
            val bits = context.resources.openRawResource(R.raw.land).use { it.readBytes() }
            val out = ByteArray(MASK_W * MASK_H)
            for (i in out.indices) if (bits[i shr 3].toInt() and (128 shr (i and 7)) != 0) out[i] = 255.toByte()
            maskCache = out
            return out
        }

        /** Approximate subsolar point as a unit vector (±1° is plenty here). */
        fun sunVector(now: Instant = Instant.now()): DoubleArray {
            val t = now.atZone(ZoneOffset.UTC)
            val decl = 23.44 * sin(2 * Math.PI / 365 * (t.dayOfYear - 81))
            val hours = t.hour + t.minute / 60.0
            val lon = -(hours - 12) * 15 * RAD
            val lat = decl * RAD
            return doubleArrayOf(cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat))
        }

        /** Box blur widened in longitude toward the poles, so 1° cells read as a field. */
        fun soften(raw: ByteArray, passes: Int): FloatArray {
            var a = FloatArray(raw.size) { (raw[it].toInt() and 0xFF).toFloat() }
            val reach = IntArray(H) { y -> min(45, (1 / max(0.02, cos((y - 90) * RAD))).roundToInt()) }
            repeat(passes) {
                val b = FloatArray(a.size)
                for (y in 0 until H) {
                    val k = reach[y]
                    val row = y * W
                    var sum = 0f
                    for (dx in -k..k) sum += a[row + (dx + W) % W]
                    for (x in 0 until W) {
                        b[row + x] = sum / (2 * k + 1)
                        sum += a[row + (x + k + 1) % W] - a[row + (x - k + W) % W]
                    }
                }
                val c = FloatArray(a.size)
                for (y in 0 until H) for (x in 0 until W) {
                    var sum = 0f
                    var n = 0
                    for (dy in -1..1) {
                        val yy = y + dy
                        if (yy < 0 || yy >= H) continue
                        sum += b[yy * W + x]; n++
                    }
                    c[y * W + x] = sum / n
                }
                a = c
            }
            return a
        }

        private val STOPS = arrayOf(
            0.0 to intArrayOf(47, 213, 154), 12.0 to intArrayOf(70, 230, 170), 30.0 to intArrayOf(124, 247, 196),
            50.0 to intArrayOf(185, 162, 255), 70.0 to intArrayOf(255, 122, 184),
        )
        private val RAMP = Array(101) { p ->
            var i = 0
            while (i < STOPS.size - 2 && p > STOPS[i + 1].first) i++
            val (p0, c0) = STOPS[i]
            val (p1, c1) = STOPS[i + 1]
            val t = ((p - p0) / (p1 - p0)).coerceIn(0.0, 1.0)
            DoubleArray(3) { k -> c0[k] + (c1[k] - c0[k]) * t }
        }

        fun smooth(a: Double, b: Double, x: Double): Double {
            val t = ((x - a) / (b - a)).coerceIn(0.0, 1.0)
            return t * t * (3 - 2 * t)
        }

        fun alpha(p: Double) = if (p <= 1) 0.0 else min(1.0, smooth(1.0, 4.0, p) * ((p - 1) / 32).pow(0.6))

        private fun sample(g: FloatArray, lat: Double, lon: Double): Double {
            val gx = if (lon < 0) lon + 360 else lon
            val gy = lat + 90
            val x0 = gx.toInt()
            val y0 = gy.toInt()
            val fx = gx - x0
            val fy = gy - y0
            val xa = x0 % W
            val xb = (x0 + 1) % W
            val ya = min(H - 1, y0)
            val yb = min(H - 1, y0 + 1)
            val top = g[ya * W + xa] * (1 - fx) + g[ya * W + xb] * fx
            val bot = g[yb * W + xa] * (1 - fx) + g[yb * W + xb] * fx
            return top * (1 - fy) + bot * fy
        }

        /** Unit-disc position (x right, y up) of a point, or null when on the far side. */
        fun project(lat: Double, lon: Double, centerLat: Double, centerLon: Double): Pair<Double, Double>? {
            val la = lat * RAD
            val lo = lon * RAD
            val wx = cos(la) * cos(lo)
            val wy = cos(la) * sin(lo)
            val wz = sin(la)
            val l0 = centerLon * RAD
            val p0 = centerLat * RAD
            val cl = cos(l0); val sl = sin(l0); val cp = cos(p0); val sp = sin(p0)
            val z = wx * cp * cl + wy * cp * sl + wz * sp
            if (z < 0) return null
            return (wx * -sl + wy * cl) to (wx * -sp * cl + wy * -sp * sl + wz * cp)
        }
    }

    fun render(mask: ByteArray, res: Int, centerLat: Double, centerLon: Double): Bitmap {
        val l0 = centerLon * RAD
        val p0 = centerLat * RAD
        val cl = cos(l0); val sl = sin(l0); val cp = cos(p0); val sp = sin(p0)
        val cx = cp * cl; val cy = cp * sl; val cz = sp
        val ex = -sl; val ey = cl
        val nx = -sp * cl; val ny = -sp * sl; val nz = cp
        val sx = sun[0]; val sy = sun[1]; val sz = sun[2]
        val half = res / 2.0
        val px = IntArray(res * res)
        val hasMask = mask.size == MASK_W * MASK_H

        for (py in 0 until res) {
            val y = (half - py - 0.5) / half
            for (pxi in 0 until res) {
                val x = (pxi + 0.5 - half) / half
                val rr = x * x + y * y
                if (rr >= 1) continue
                val z = sqrt(1 - rr)
                val wx = z * cx + x * ex + y * nx
                val wy = z * cy + x * ey + y * ny
                val wz = z * cz + y * nz
                val lat = asin(wz.coerceIn(-1.0, 1.0)) / RAD
                val lon = atan2(wy, wx) / RAD

                var m = 0.0
                if (hasMask) {
                    val u = (lon + 180) / 360 * MASK_W - 0.5
                    val v = (90 - lat) / 180 * MASK_H - 0.5
                    val u0 = floor(u).toInt()
                    val v0 = max(0, floor(v).toInt())
                    val fu = u - u0
                    val fv = v - v0
                    val ua = (u0 + MASK_W) % MASK_W
                    val ub = (u0 + 1) % MASK_W
                    val va = min(MASK_H - 1, v0)
                    val vb = min(MASK_H - 1, v0 + 1)
                    fun at(i: Int) = (mask[i].toInt() and 0xFF).toDouble()
                    val top = at(va * MASK_W + ua) * (1 - fu) + at(va * MASK_W + ub) * fu
                    val bot = at(vb * MASK_W + ua) * (1 - fu) + at(vb * MASK_W + ub) * fu
                    m = (top * (1 - fv) + bot * fv) / 255
                }

                val day = smooth(-0.21, 0.1, wx * sx + wy * sy + wz * sz)
                var r = (8 + 22 * day) * (1 - m) + (26 + 44 * day) * m
                var g = (13 + 34 * day) * (1 - m) + (36 + 50 * day) * m
                var b = (26 + 62 * day) * (1 - m) + (56 + 58 * day) * m
                val shade = 0.45 + 0.55 * z
                r *= shade; g *= shade; b *= shade

                clouds?.let {
                    val c = sample(it, lat, lon)
                    val o = smooth(25.0, 100.0, c) * (0.38 + 0.3 * day) * (0.6 + 0.4 * z)
                    if (o > 0.005) {
                        r = r * (1 - o) + (70 + 150 * day) * o
                        g = g * (1 - o) + (80 + 146 * day) * o
                        b = b * (1 - o) + (102 + 134 * day) * o
                    }
                }
                aurora?.let {
                    val p = sample(it, lat, lon)
                    if (p > 1) {
                        val a = alpha(p) * (1 - 0.45 * day) * (0.65 + 0.35 * z)
                        val c = RAMP[min(100, p.roundToInt())]
                        r += c[0] * a; g += c[1] * a; b += c[2] * a
                    }
                }
                val edge = min(1.0, (1 - sqrt(rr)) * half * 1.5)
                val ai = (255 * edge).toInt()
                px[py * res + pxi] = (ai shl 24) or (min(255, r.toInt()) shl 16) or (min(255, g.toInt()) shl 8) or min(255, b.toInt())
            }
        }
        return Bitmap.createBitmap(px, res, res, Bitmap.Config.ARGB_8888)
    }
}
