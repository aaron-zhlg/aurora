import CoreGraphics
import Foundation

/// CPU per-pixel orthographic globe, ported from the web's Globe.tsx: land and sea,
/// a soft day/night terminator, sphere shading, GFS clouds and the OVATION aurora.
struct GlobeScene: Sendable {
    var aurora: [Float]?
    var clouds: [Float]?
    var sun: (Double, Double, Double)

    static let W = 360, H = 181

    static let mask: [UInt8] = {
        // 1024 × 512, 1 bit per pixel, row 0 at 90° N.
        guard let url = Bundle.main.url(forResource: "land", withExtension: "bin"),
              let data = try? Data(contentsOf: url) else { return [] }
        var out = [UInt8](repeating: 0, count: maskW * maskH)
        data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
            for i in 0..<(maskW * maskH) where raw[i >> 3] & (128 >> UInt8(i & 7)) != 0 { out[i] = 255 }
        }
        return out
    }()
    static let maskW = 1024, maskH = 512

    /// Approximate subsolar point as a unit vector (±1° is plenty here).
    static func sunVector(_ date: Date) -> (Double, Double, Double) {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "UTC")!
        let doy = Double(cal.ordinality(of: .day, in: .year, for: date) ?? 1)
        let c = cal.dateComponents([.hour, .minute], from: date)
        let decl = 23.44 * sin(2 * .pi / 365 * (doy - 81))
        let hours = Double(c.hour ?? 0) + Double(c.minute ?? 0) / 60
        let lon = -(hours - 12) * 15 * .pi / 180
        let lat = decl * .pi / 180
        return (cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat))
    }

    /// Box blur widened in longitude toward the poles, so 1° cells read as a field.
    static func soften(_ raw: [UInt8], passes: Int) -> [Float] {
        var a = raw.map(Float.init)
        let reach = (0..<H).map { y in min(45, Int((1 / max(0.02, cos(Double(y - 90) * .pi / 180))).rounded())) }
        for _ in 0..<passes {
            var b = [Float](repeating: 0, count: a.count)
            for y in 0..<H {
                let k = reach[y], row = y * W
                var sum: Float = 0
                for dx in -k...k { sum += a[row + ((dx + W) % W)] }
                for x in 0..<W {
                    b[row + x] = sum / Float(2 * k + 1)
                    sum += a[row + ((x + k + 1) % W)] - a[row + ((x - k + W) % W)]
                }
            }
            var c = [Float](repeating: 0, count: a.count)
            for y in 0..<H {
                for x in 0..<W {
                    var sum: Float = 0, n: Float = 0
                    for dy in -1...1 {
                        let yy = y + dy
                        if yy < 0 || yy >= H { continue }
                        sum += b[yy * W + x]; n += 1
                    }
                    c[y * W + x] = sum / n
                }
            }
            a = c
        }
        return a
    }

    private static let stops: [(Double, (Double, Double, Double))] = [
        (0, (47, 213, 154)), (12, (70, 230, 170)), (30, (124, 247, 196)), (50, (185, 162, 255)), (70, (255, 122, 184)),
    ]
    static let ramp: [(Double, Double, Double)] = (0...100).map { p in
        let pp = Double(p)
        var i = 0
        while i < stops.count - 2 && pp > stops[i + 1].0 { i += 1 }
        let (p0, c0) = stops[i], (p1, c1) = stops[i + 1]
        let t = min(1, max(0, (pp - p0) / (p1 - p0)))
        return (c0.0 + (c1.0 - c0.0) * t, c0.1 + (c1.1 - c0.1) * t, c0.2 + (c1.2 - c0.2) * t)
    }

    static func smooth(_ a: Double, _ b: Double, _ x: Double) -> Double {
        let t = min(1, max(0, (x - a) / (b - a)))
        return t * t * (3 - 2 * t)
    }

    static func alpha(_ p: Double) -> Double {
        p <= 1 ? 0 : min(1, smooth(1, 4, p) * pow((p - 1) / 32, 0.6))
    }

    private static func sample(_ g: [Float], _ lat: Double, _ lon: Double) -> Double {
        let gx = lon < 0 ? lon + 360 : lon
        let gy = lat + 90
        let x0 = Int(gx), y0 = Int(gy)
        let fx = gx - Double(x0), fy = gy - Double(y0)
        let xa = x0 % W, xb = (x0 + 1) % W
        let ya = min(H - 1, y0), yb = min(H - 1, y0 + 1)
        let top = Double(g[ya * W + xa]) * (1 - fx) + Double(g[ya * W + xb]) * fx
        let bot = Double(g[yb * W + xa]) * (1 - fx) + Double(g[yb * W + xb]) * fx
        return top * (1 - fy) + bot * fy
    }

    /// Renders `res` × `res` pixels looking at (centerLat, centerLon).
    func render(res: Int, centerLat: Double, centerLon: Double) -> CGImage? {
        let mask = Self.mask
        let hasMask = !mask.isEmpty
        let mW = Self.maskW, mH = Self.maskH
        let rad = Double.pi / 180
        let l0 = centerLon * rad, p0 = centerLat * rad
        let cl = cos(l0), sl = sin(l0), cp = cos(p0), sp = sin(p0)
        let Cx = cp * cl, Cy = cp * sl, Cz = sp
        let Ex = -sl, Ey = cl
        let Nx = -sp * cl, Ny = -sp * sl, Nz = cp
        let (Sx, Sy, Sz) = sun
        let half = Double(res) / 2
        var px = [UInt8](repeating: 0, count: res * res * 4)

        for py in 0..<res {
            let y = (half - Double(py) - 0.5) / half
            for pxi in 0..<res {
                let o = (py * res + pxi) * 4
                let x = (Double(pxi) + 0.5 - half) / half
                let rr = x * x + y * y
                if rr >= 1 { continue }
                let z = (1 - rr).squareRoot()
                let wx = z * Cx + x * Ex + y * Nx
                let wy = z * Cy + x * Ey + y * Ny
                let wz = z * Cz + y * Nz
                let lat = asin(max(-1, min(1, wz))) / rad
                let lon = atan2(wy, wx) / rad

                var m = 0.0
                if hasMask {
                    let u = (lon + 180) / 360 * Double(mW) - 0.5
                    let v = (90 - lat) / 180 * Double(mH) - 0.5
                    let u0 = Int(floor(u)), v0 = max(0, Int(floor(v)))
                    let fu = u - Double(u0), fv = v - Double(v0)
                    let ua = (u0 + mW) % mW, ub = (u0 + 1) % mW
                    let va = min(mH - 1, v0), vb = min(mH - 1, v0 + 1)
                    let top = Double(mask[va * mW + ua]) * (1 - fu) + Double(mask[va * mW + ub]) * fu
                    let bot = Double(mask[vb * mW + ua]) * (1 - fu) + Double(mask[vb * mW + ub]) * fu
                    m = (top * (1 - fv) + bot * fv) / 255
                }

                let day = Self.smooth(-0.21, 0.1, wx * Sx + wy * Sy + wz * Sz)
                var r = (8 + 22 * day) * (1 - m) + (26 + 44 * day) * m
                var g = (13 + 34 * day) * (1 - m) + (36 + 50 * day) * m
                var b = (26 + 62 * day) * (1 - m) + (56 + 58 * day) * m
                let shade = 0.45 + 0.55 * z
                r *= shade; g *= shade; b *= shade

                if let clouds {
                    let c = Self.sample(clouds, lat, lon)
                    let op = Self.smooth(25, 100, c) * (0.38 + 0.3 * day) * (0.6 + 0.4 * z)
                    if op > 0.005 {
                        r = r * (1 - op) + (70 + 150 * day) * op
                        g = g * (1 - op) + (80 + 146 * day) * op
                        b = b * (1 - op) + (102 + 134 * day) * op
                    }
                }
                if let aurora {
                    let p = Self.sample(aurora, lat, lon)
                    if p > 1 {
                        let a = Self.alpha(p) * (1 - 0.45 * day) * (0.65 + 0.35 * z)
                        let c = Self.ramp[min(100, Int(p.rounded()))]
                        r += c.0 * a; g += c.1 * a; b += c.2 * a
                    }
                }
                let edge = min(1, (1 - rr.squareRoot()) * half * 1.5)
                // Premultiplied alpha.
                px[o] = UInt8(min(255, r) * edge)
                px[o + 1] = UInt8(min(255, g) * edge)
                px[o + 2] = UInt8(min(255, b) * edge)
                px[o + 3] = UInt8(255 * edge)
            }
        }
        let data = Data(px) as CFData
        guard let provider = CGDataProvider(data: data) else { return nil }
        return CGImage(width: res, height: res, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: res * 4,
                       space: CGColorSpaceCreateDeviceRGB(),
                       bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
                       provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
    }

    /// Screen position of a point on the globe in unit coordinates (−1…1, y up), or nil if behind.
    static func project(lat: Double, lon: Double, centerLat: Double, centerLon: Double) -> CGPoint? {
        let rad = Double.pi / 180
        let la = lat * rad, lo = lon * rad
        let wx = cos(la) * cos(lo), wy = cos(la) * sin(lo), wz = sin(la)
        let l0 = centerLon * rad, p0 = centerLat * rad
        let cl = cos(l0), sl = sin(l0), cp = cos(p0), sp = sin(p0)
        let z = wx * cp * cl + wy * cp * sl + wz * sp
        if z < 0 { return nil }
        let x = wx * -sl + wy * cl
        let y = wx * -sp * cl + wy * -sp * sl + wz * cp
        return CGPoint(x: x, y: y)
    }
}
