import test from "node:test";
import assert from "node:assert/strict";
import { isExplicitlyFreeEndpoint, isHealthyEndpoint } from "../dist/index.js";

test("accepts a healthy endpoint with explicit zero pricing", () => {
  const endpoint = {
    status: 0,
    uptime_last_30m: 95,
    pricing: { prompt: "0", completion: "0" },
  };

  assert.equal(isHealthyEndpoint(endpoint), true);
  assert.equal(isExplicitlyFreeEndpoint(endpoint), true);
});

test("rejects endpoints below the uptime threshold", () => {
  assert.equal(isHealthyEndpoint({ status: 0, uptime_last_30m: 79 }), false);
});

test("does not treat missing prices as free", () => {
  assert.equal(isExplicitlyFreeEndpoint({ status: 0 }), false);
});

test("allows unknown uptime when provider reports an operational status", () => {
  assert.equal(isHealthyEndpoint({ status: 0, uptime_last_30m: null }), true);
});
