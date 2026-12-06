import test from "node:test";
import assert from "node:assert/strict";
import { validateProviderBaseUrl, validateNoKeyConfiguration, resolveProviderSettings, isOpenRouterEndpoint } from "../src/config.js";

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


test("allows unauthenticated inference only on loopback endpoints", () => {
  assert.doesNotThrow(() => validateNoKeyConfiguration("http://127.0.0.1:11434/v1", true));
  assert.doesNotThrow(() => validateNoKeyConfiguration("https://localhost:11434/v1", true));
  assert.doesNotThrow(() => validateNoKeyConfiguration("https://integrate.api.nvidia.com/v1", false));
  assert.throws(
    () => validateNoKeyConfiguration("https://integrate.api.nvidia.com/v1", true),
    /only for loopback inference endpoints/
  );
  assert.throws(
    () => validateNoKeyConfiguration("https://example.com/v1", true),
    /Remote providers must use an API key/
  );
});


test("defaults to OpenRouter and the free Nemotron model when no provider key is selected", () => {
  assert.deepEqual(resolveProviderSettings(), {
    baseUrl: "https://openrouter.ai/api/v1",
    model: "nvidia/nemotron-3-ultra-550b-a55b:free"
  });
  assert.equal(isOpenRouterEndpoint("https://openrouter.ai/api/v1"), true);
  assert.equal(isOpenRouterEndpoint("https://openrouter.ai.attacker.example/v1"), false);
});

test("an OpenRouter key automatically replaces legacy NVIDIA default settings", () => {
  assert.deepEqual(resolveProviderSettings({
    baseUrl: "https://integrate.api.nvidia.com/v1/",
    model: "nvidia/nemotron-3-ultra-550b-a55b",
    openRouterApiKey: "sk-or-test"
  }), {
    baseUrl: "https://openrouter.ai/api/v1",
    model: "nvidia/nemotron-3-ultra-550b-a55b:free"
  });
});

test("preserves explicit OpenRouter model selections", () => {
  assert.deepEqual(resolveProviderSettings({
    baseUrl: "https://openrouter.ai/api/v1",
    model: "nvidia/nemotron-3-ultra-550b-a55b",
    openRouterApiKey: "sk-or-test"
  }), {
    baseUrl: "https://openrouter.ai/api/v1",
    model: "nvidia/nemotron-3-ultra-550b-a55b"
  });
});

test("keeps direct NVIDIA defaults when only a NVIDIA key is selected", () => {
  assert.deepEqual(resolveProviderSettings({
    nvidiaApiKey: "nvapi-test"
  }), {
    baseUrl: "https://integrate.api.nvidia.com/v1",
    model: "nvidia/nemotron-3-ultra-550b-a55b"
  });
});
