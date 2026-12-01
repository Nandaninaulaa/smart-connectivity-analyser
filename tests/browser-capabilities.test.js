const test = require("node:test");
const assert = require("node:assert/strict");
const { checkStorageCapability, detectLocation } = require("../js/script.js");

test("storage diagnostics verify a usable write and remove the temporary probe", () => {
  const values = new Map();
  const storage = {
    setItem(key, value) { values.set(key, value); },
    removeItem(key) { values.delete(key); }
  };

  assert.deepEqual(checkStorageCapability(storage), {
    supported: true,
    message: "Saved-location storage is available in this browser."
  });
  assert.equal(values.size, 0);
});

test("storage diagnostics distinguish blocked writes from available storage methods", () => {
  const storage = {
    setItem() { throw new Error("Storage is blocked"); },
    removeItem() {}
  };

  assert.equal(checkStorageCapability(storage).supported, false);
  assert.match(checkStorageCapability(storage).message, /blocked or full/);
});

test("real geolocation error callback explains denied permission", () => {
  const previousDocument = global.document;
  const elements = new Map();
  global.document = {
    getElementById(id) {
      if (id === "toast") return { classList: { add() {}, remove() {} } };
      if (id === "toast-message") return { textContent: "" };
      if (!elements.has(id)) elements.set(id, { textContent: "" });
      return elements.get(id);
    }
  };

  try {
    const geolocation = {
      getCurrentPosition(_success, onError) {
        onError({ code: 1 });
      }
    };

    detectLocation(geolocation);
    assert.match(elements.get("locationResult").textContent, /permission.*denied/i);
    assert.match(elements.get("geolocationCapability").textContent, /browser site settings/i);
  } finally {
    if (previousDocument === undefined) delete global.document;
    else global.document = previousDocument;
  }
});

test("unsupported geolocation updates only its own diagnostic", () => {
  const previousDocument = global.document;
  const elements = new Map();
  global.document = {
    getElementById(id) {
      if (id === "toast") return { classList: { add() {}, remove() {} } };
      if (id === "toast-message") return { textContent: "" };
      if (!elements.has(id)) elements.set(id, { textContent: "" });
      return elements.get(id);
    }
  };

  try {
    detectLocation(null);
    assert.match(elements.get("locationResult").textContent, /not supported/i);
    assert.match(elements.get("geolocationCapability").textContent, /unavailable/i);
    assert.equal(elements.has("storageCapability"), false);
  } finally {
    if (previousDocument === undefined) delete global.document;
    else global.document = previousDocument;
  }
});


test("location errors are mapped to clear, browser-neutral messages", () => {
  const { getLocationErrorMessage } = require("../js/script.js");

  assert.match(getLocationErrorMessage({ code: 1 }), /permission was denied/i);
  assert.match(getLocationErrorMessage({ code: 2 }), /currently unavailable/i);
  assert.match(getLocationErrorMessage({ code: 3 }), /timed out/i);
  assert.match(getLocationErrorMessage(null), /couldn't determine your location/i);
});

test("map library failure is isolated and exposes an in-map retry", () => {
  const { initializeMap } = require("../js/script.js");
  const previousDocument = global.document;
  const previousLeaflet = global.L;
  const elements = new Map();
  global.document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, { textContent: "", hidden: false });
      return elements.get(id);
    }
  };
  try {
    delete global.L;
    initializeMap();
    assert.match(elements.get("mapStatus").textContent, /map library did not load/i);
    assert.equal(elements.get("retryMap").hidden, false);
    assert.equal(elements.has("locationResult"), false);
  } finally {
    if (previousDocument === undefined) delete global.document;
    else global.document = previousDocument;
    if (previousLeaflet === undefined) delete global.L;
    else global.L = previousLeaflet;
  }
});


test("map retry restores a previously detected location and marker", () => {
  const {
    detectLocation,
    retryMapLoading,
    smartConnectivity
  } = require("../js/script.js");
  const previousDocument = global.document;
  const previousLeaflet = global.L;
  const elements = new Map();
  global.document = {
    getElementById(id) {
      if (!elements.has(id)) {
        elements.set(id, {
          textContent: "",
          hidden: false,
          setAttribute() {},
          classList: { add() {}, remove() {} }
        });
      }
      return elements.get(id);
    }
  };

  let mapInstance;
  let tileLayer;
  let markerCount = 0;
  const fakeLeaflet = {
    map() {
      mapInstance = {
        center: null,
        removedLayers: [],
        setView(point, zoom) { this.center = { point, zoom }; return this; },
        invalidateSize() {},
        whenReady(callback) { callback(); },
        removeLayer(marker) { this.removedLayers.push(marker); },
        remove() { this.wasRemoved = true; }
      };
      return mapInstance;
    },
    tileLayer() {
      tileLayer = {
        handlers: {},
        on(event, callback) { this.handlers[event] = callback; return this; },
        addTo() { return this; },
        redraw() { this.redrawCount = (this.redrawCount || 0) + 1; }
      };
      return tileLayer;
    },
    marker(point) {
      markerCount += 1;
      return {
        point,
        addTo() { return this; },
        setLatLng(nextPoint) { this.point = nextPoint; },
        bindPopup() { return this; },
        openPopup() { return this; }
      };
    },
    circle(point, options) {
      return {
        point,
        options,
        addTo() { return this; },
        setLatLng(nextPoint) { this.point = nextPoint; return this; },
        setRadius(radius) { this.options.radius = radius; return this; }
      };
    }
  };

  try {
    delete global.L;

    detectLocation({
      getCurrentPosition(onSuccess) {
        onSuccess({
          coords: { latitude: 28.6139, longitude: 77.2090, accuracy: 25 },
          timestamp: 123
        });
      }
    });

    assert.deepEqual(
      smartConnectivity.getCurrentNetworkData().location && [
        smartConnectivity.getCurrentNetworkData().location.latitude,
        smartConnectivity.getCurrentNetworkData().location.longitude
      ],
      [28.6139, 77.2090]
    );
    assert.match(elements.get("locationResult").textContent, /map is unavailable/i);
    assert.equal(elements.get("retryMap").hidden, false);

    // A failed Leaflet initialization must remain retryable.
    global.L = { map() { throw new Error("Leaflet initialization failed"); } };
    retryMapLoading();
    assert.match(elements.get("mapStatus").textContent, /could not be started/i);

    // Once Leaflet is available, retry restores the stored location and marker.
    global.L = fakeLeaflet;
    retryMapLoading();
    assert.deepEqual(mapInstance.center, {
      point: [28.6139, 77.2090],
      zoom: 18
    });
    assert.equal(markerCount, 1);
    assert.match(elements.get("locationResult").textContent, /location detected:/i);

    // Tile failures expose retry; retry redraws the existing tile layer.
    tileLayer.handlers.tileerror();
    assert.match(elements.get("mapStatus").textContent, /tiles could not be loaded/i);
    assert.equal(elements.get("retryMap").hidden, false);
    retryMapLoading();
    assert.equal(tileLayer.redrawCount, 1);
    assert.deepEqual(mapInstance.center.point, [28.6139, 77.2090]);

    // Invalid coordinates clear the saved location and remove its old marker.
    detectLocation({
      getCurrentPosition(onSuccess) {
        onSuccess({
          coords: { latitude: 999, longitude: 77.2090, accuracy: 10 },
          timestamp: 456
        });
      }
    });
    assert.equal(smartConnectivity.getCurrentNetworkData().location, null);
    assert.equal(mapInstance.removedLayers.length, 2, "The stale marker and accuracy circle should both be removed.");
    assert.match(elements.get("locationResult").textContent, /previous location was cleared/i);
  } finally {
    if (previousDocument === undefined) delete global.document;
    else global.document = previousDocument;
    if (previousLeaflet === undefined) delete global.L;
    else global.L = previousLeaflet;
  }
});
