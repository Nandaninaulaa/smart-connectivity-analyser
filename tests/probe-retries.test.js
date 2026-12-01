const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
    PROBE_RETRY_CONFIG,
    isRetryableProbeError,
    probeRetryDelayMs,
    runProbeWithRetries,
    fetchNetworkQualityJson,
    runBackendDnsCheck,
    runNetworkProtocolTest
} = require("../js/script.js");

const fastConfig = {
    maxAttempts: 3,
    baseDelayMs: 1,
    maxDelayMs: 5,
    maxTotalMs: 1000
};
const neverCancelled = () => false;
const neverCancels = new Promise(() => {});

function transientError(message = "fetch failed") {
    return new TypeError(message);
}

function statusError(status, message = `HTTP ${status}`) {
    const error = new Error(message);
    error.status = status;
    return error;
}

test("only explicitly retryable failures are retried", () => {
    const abort = new Error("aborted");
    abort.name = "AbortError";
    assert.equal(isRetryableProbeError(abort), true);
    assert.equal(isRetryableProbeError(transientError()), true);
    assert.equal(isRetryableProbeError(statusError(500)), true);
    assert.equal(isRetryableProbeError(statusError(502)), true);
    assert.equal(isRetryableProbeError(statusError(429)), true);
    assert.equal(isRetryableProbeError(statusError(400)), false);
    assert.equal(isRetryableProbeError(statusError(404)), false);
    assert.equal(isRetryableProbeError(new Error("plain failure")), false);
    assert.equal(isRetryableProbeError(null), false);
    assert.equal(isRetryableProbeError(undefined), false);
});

test("retry backoff doubles and is capped", () => {
    assert.equal(probeRetryDelayMs(1), PROBE_RETRY_CONFIG.baseDelayMs);
    assert.equal(probeRetryDelayMs(2), PROBE_RETRY_CONFIG.baseDelayMs * 2);
    assert.equal(probeRetryDelayMs(99), PROBE_RETRY_CONFIG.maxDelayMs);
    assert.equal(PROBE_RETRY_CONFIG.maxAttempts, 3);
});

test("transient failures recover and return a single result", async () => {
    let calls = 0;
    const result = await runProbeWithRetries(async () => {
        calls++;
        if (calls < 3) throw transientError();
        return { ping_ms: 12 };
    }, { config: fastConfig, isCancelled: neverCancelled, cancellationPromise: neverCancels });

    assert.deepEqual(result, { ping_ms: 12 });
    assert.equal(calls, 3);
});

test("retry exhaustion stops after the bounded attempt count", async () => {
    let calls = 0;
    await assert.rejects(
        runProbeWithRetries(async () => {
            calls++;
            throw transientError();
        }, { config: fastConfig, isCancelled: neverCancelled, cancellationPromise: neverCancels }),
        /fetch failed/
    );
    assert.equal(calls, PROBE_RETRY_CONFIG.maxAttempts);
});

test("a 5xx failure is retried but a permanent 404 is not", async () => {
    let calls = 0;
    const recovered = await runProbeWithRetries(async () => {
        calls++;
        if (calls === 1) throw statusError(503, "Service Unavailable");
        return "ok";
    }, { config: fastConfig, isCancelled: neverCancelled, cancellationPromise: neverCancels });
    assert.equal(recovered, "ok");
    assert.equal(calls, 2);

    let permanentCalls = 0;
    await assert.rejects(
        runProbeWithRetries(async () => {
            permanentCalls++;
            throw statusError(404, "Not Found");
        }, { config: fastConfig, isCancelled: neverCancelled, cancellationPromise: neverCancels }),
        /Not Found/
    );
    assert.equal(permanentCalls, 1);
});

test("cancellation stops pending retries after the first failure", async () => {
    let calls = 0;
    let cancelled = false;
    await assert.rejects(
        runProbeWithRetries(async () => {
            calls++;
            cancelled = true;
            throw transientError();
        }, {
            config: fastConfig,
            isCancelled: () => cancelled,
            cancellationPromise: neverCancels
        }),
        /fetch failed/
    );
    assert.equal(calls, 1);
});

test("cancellation during backoff ends the wait without another attempt", async () => {
    let calls = 0;
    let rejectCancel;
    const cancellationPromise = new Promise((_, reject) => {
        rejectCancel = reject;
    });
    setTimeout(() => rejectCancel(new Error("Diagnostic cancelled.")), 5);

    await assert.rejects(
        runProbeWithRetries(async () => {
            calls++;
            throw transientError();
        }, {
            config: { maxAttempts: 3, baseDelayMs: 5000, maxDelayMs: 5000, maxTotalMs: 60000 },
            isCancelled: neverCancelled,
            cancellationPromise
        }),
        /Diagnostic cancelled/
    );
    assert.equal(calls, 1);
});

test("the total-time budget stops retries before the attempt cap", async () => {
    let calls = 0;
    await assert.rejects(
        runProbeWithRetries(async () => {
            calls++;
            throw transientError();
        }, {
            config: { maxAttempts: 5, baseDelayMs: 100, maxDelayMs: 100, maxTotalMs: 150 },
            isCancelled: neverCancelled,
            cancellationPromise: neverCancels
        }),
        /fetch failed/
    );
    assert.equal(calls, 2);
});

test("an in-progress attempt cannot exceed the overall time budget", async () => {
    let calls = 0;
    let deadlineSignalAborted = false;
    const started = Date.now();
    await assert.rejects(
        runProbeWithRetries(async (attempt, deadlineSignal) => {
            calls++;
            deadlineSignal.addEventListener("abort", () => {
                deadlineSignalAborted = true;
            });
            // Never settles on its own — only the deadline can end it.
            await new Promise(() => {});
        }, {
            config: { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 5, maxTotalMs: 100 },
            isCancelled: neverCancelled,
            cancellationPromise: neverCancels
        }),
        /total time budget/
    );
    const elapsed = Date.now() - started;
    assert.equal(calls, 1);
    assert.equal(deadlineSignalAborted, true);
    assert.ok(elapsed < 1000, `attempt ran ${elapsed}ms, past the 100ms budget`);
});

test("network-quality probe retries transient failures and returns one result", async () => {
    let calls = 0;
    const result = await fetchNetworkQualityJson(null, async () => {
        calls++;
        if (calls < 3) throw transientError();
        return { ok: true, json: async () => ({ metrics: { ping_ms: 12 } }) };
    });

    assert.deepEqual(result, { ping_ms: 12 });
    assert.equal(calls, 3);
});

test("network-quality probe retries a 500 and stops at a 404", async () => {
    let calls = 0;
    const recovered = await fetchNetworkQualityJson(null, async () => {
        calls++;
        if (calls === 1) {
            return { ok: false, status: 500, json: async () => ({ detail: "boom" }) };
        }
        return { ok: true, json: async () => ({ ping_ms: 9 }) };
    });
    assert.deepEqual(recovered, { ping_ms: 9 });
    assert.equal(calls, 2);

    let permanentCalls = 0;
    await assert.rejects(
        fetchNetworkQualityJson(null, async () => {
            permanentCalls++;
            return { ok: false, status: 404, json: async () => ({}) };
        }),
        /404/
    );
    assert.equal(permanentCalls, 1);
});

test("DNS probe recovers from transient failures and gives up after exhaustion", async () => {
    const originalFetch = global.fetch;
    try {
        let calls = 0;
        global.fetch = async () => {
            calls++;
            if (calls < 3) throw transientError();
            return { ok: true, json: async () => ({ status: "ok", duration_ms: 42 }) };
        };
        const recovered = await runBackendDnsCheck();
        assert.deepEqual(recovered, { status: "ok", duration_ms: 42 });
        assert.equal(calls, 3);

        calls = 0;
        global.fetch = async () => {
            calls++;
            throw transientError();
        };
        assert.equal(await runBackendDnsCheck(), null);
        assert.equal(calls, PROBE_RETRY_CONFIG.maxAttempts);
    } finally {
        global.fetch = originalFetch;
    }
});

test("protocol probe does not retry a permanent failure", async () => {
    const originalFetch = global.fetch;
    try {
        let calls = 0;
        global.fetch = async () => {
            calls++;
            return { ok: false, status: 403, json: async () => ({}) };
        };
        assert.equal(await runNetworkProtocolTest(), null);
        assert.equal(calls, 1);

        calls = 0;
        global.fetch = async () => {
            calls++;
            if (calls === 1) throw transientError();
            return { ok: true, json: async () => ({ ipv4: { status: "available" } }) };
        };
        assert.deepEqual(await runNetworkProtocolTest(), { ipv4: { status: "available" } });
        assert.equal(calls, 2);
    } finally {
        global.fetch = originalFetch;
    }
});
