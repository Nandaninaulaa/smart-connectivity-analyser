const { describe, test } = require("node:test");
const assert = require("node:assert/strict");

const {
    resolveLocationZoom,
    formatLocationAccuracy,
    detectLocation,
    getCurrentLocation
} = require("../js/script.js");

describe("Current location accuracy presentation", () => {
    test("uses closer zoom levels for more accurate GPS fixes", () => {
        assert.equal(resolveLocationZoom(25), 18);
        assert.equal(resolveLocationZoom(75), 17);
        assert.equal(resolveLocationZoom(200), 16);
        assert.equal(resolveLocationZoom(400), 15);
        assert.equal(resolveLocationZoom(1200), 14);
        assert.equal(resolveLocationZoom(3000), 12);
        assert.equal(resolveLocationZoom(8000), 10);
    });

    test("uses a safe city-level zoom when accuracy is unavailable", () => {
        assert.equal(resolveLocationZoom(null), 13);
        assert.equal(resolveLocationZoom("unknown"), 13);
        assert.equal(resolveLocationZoom(-1), 13);
    });

    test("formats accuracy in meters and kilometers", () => {
        assert.equal(formatLocationAccuracy(35), "±35 m");
        assert.equal(formatLocationAccuracy(999), "±999 m");
        assert.equal(formatLocationAccuracy(1250), "±1.3 km");
        assert.equal(formatLocationAccuracy(null), "unknown");
    });
});


describe("Geolocation request lifecycle", () => {
    test("requests a fresh high-accuracy GPS position", () => {
        let receivedOptions;
        detectLocation({
            getCurrentPosition(_success, _error, options) {
                receivedOptions = options;
            }
        });

        assert.deepEqual(receivedOptions, {
            enableHighAccuracy: true,
            timeout: 20000,
            maximumAge: 0
        });
    });

    test("clears an earlier fix after a failed refresh", () => {
        detectLocation({
            getCurrentPosition(success) {
                success({
                    coords: { latitude: 28.6139, longitude: 77.209, accuracy: 35 },
                    timestamp: 1000
                });
            }
        });
        assert.equal(getCurrentLocation().latitude, 28.6139);

        detectLocation({
            getCurrentPosition(_success, error) {
                error({ code: 2 });
            }
        });
        assert.equal(getCurrentLocation(), null);
    });

    test("rejects invalid coordinates and clears the previous fix", () => {
        detectLocation({
            getCurrentPosition(success) {
                success({
                    coords: { latitude: 28.6139, longitude: 77.209, accuracy: 35 },
                    timestamp: 1000
                });
            }
        });
        assert.ok(getCurrentLocation());

        detectLocation({
            getCurrentPosition(success) {
                success({
                    coords: { latitude: 91, longitude: 77.209, accuracy: 10 },
                    timestamp: 2000
                });
            }
        });
        assert.equal(getCurrentLocation(), null);
    });

    test("handles missing geolocation without throwing or retaining a fix", () => {
        assert.doesNotThrow(() => detectLocation(null));
        assert.equal(getCurrentLocation(), null);
    });

    test("ignores callbacks from an older location request", () => {
        let oldSuccess;
        let currentSuccess;
        detectLocation({
            getCurrentPosition(success) {
                oldSuccess = success;
            }
        });
        detectLocation({
            getCurrentPosition(success) {
                currentSuccess = success;
            }
        });

        oldSuccess({
            coords: { latitude: 10, longitude: 20, accuracy: 10 },
            timestamp: 1000
        });
        assert.equal(getCurrentLocation(), null);

        currentSuccess({
            coords: { latitude: 28.6139, longitude: 77.209, accuracy: 35 },
            timestamp: 2000
        });
        assert.equal(getCurrentLocation().latitude, 28.6139);
    });
});
