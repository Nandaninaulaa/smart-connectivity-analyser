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
