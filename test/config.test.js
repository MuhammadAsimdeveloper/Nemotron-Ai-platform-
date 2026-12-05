import test from "node:test";
import assert from "node:assert/strict";
import { validateProviderBaseUrl } from "../src/config.js";

test("accepts the hosted NVIDIA HTTPS endpoint", () => {
  assert.equal(
    validateProviderBaseUrl("https://integrate.api.nvidia.com/v1/"),
    "https://integrate.api.nvidia.com/v1"
  );
});

test("accepts HTTP only for loopback inference servers", () => {
  assert.equal(validateProviderBaseUrl("http://127.0.0.1:11434/v1"), "http://127.0.0.1:11434/v1");
  assert.equal(validateProviderBaseUrl("http://localhost:11434/v1"), "http://localhost:11434/v1");
  assert.throws(() => validateProviderBaseUrl("http://10.0.0.8:11434/v1"), /HTTPS/);
});

test("rejects credentials, query strings, fragments, and non-HTTP protocols", () => {
  assert.throws(() => validateProviderBaseUrl("https://user:secret@example.com/v1"), /credentials/);
  assert.throws(() => validateProviderBaseUrl("https://example.com/v1?key=secret"), /query/);
  assert.throws(() => validateProviderBaseUrl("https://example.com/v1#section"), /fragment/);
  assert.throws(() => validateProviderBaseUrl("ftp://example.com"), /HTTP/);
});
