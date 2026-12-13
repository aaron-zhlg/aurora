import XCTest
@testable import Aurora

final class ContractTests: XCTestCase {
    private func fixture() throws -> Data {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "forecast", withExtension: "json"))
        return try Data(contentsOf: url)
    }

    func testDecodesLiveForecast() throws {
        let f = try API.decoder.decode(ForecastV1.self, from: fixture())
        XCTAssertEqual(f.hourly.count, 72)
        XCTAssertFalse(f.live.kpTimeline.isEmpty)
        XCTAssertNotNil(f.location.timezone)
        XCTAssertTrue((0...100).contains(f.verdict.score))
    }

    func testNightLabelUsesEvening() throws {
        let f = try API.decoder.decode(ForecastV1.self, from: fixture())
        let n = try XCTUnwrap(f.nights.first)
        XCTAssertEqual(Fmt.nightLabel(n, f.location.timezone, 0).title, "Tonight")
    }

    func testCoordinatesRoundToTwoDecimals() {
        XCTAssertEqual(API.round2(69.6489), "69.65")
        XCTAssertEqual(API.round2(-147.7164), "-147.72")
    }

    func testGlobeProjectsCentreToMiddle() throws {
        let p = try XCTUnwrap(GlobeScene.project(lat: 60, lon: 10, centerLat: 60, centerLon: 10))
        XCTAssertEqual(p.x, 0, accuracy: 1e-9)
        XCTAssertEqual(p.y, 0, accuracy: 1e-9)
        XCTAssertNil(GlobeScene.project(lat: -60, lon: -170, centerLat: 60, centerLon: 10))
    }

    func testLandMaskLoads() {
        XCTAssertEqual(GlobeScene.mask.count, GlobeScene.maskW * GlobeScene.maskH)
    }
}
