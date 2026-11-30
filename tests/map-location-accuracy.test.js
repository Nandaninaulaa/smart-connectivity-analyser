const { describe, test } = require("node:test");
const assert = require("node:assert/strict");

const {
    resolveLocationZoom,
    formatLocationAccuracy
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
