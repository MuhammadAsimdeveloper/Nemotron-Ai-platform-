import test from "node:test";
import assert from "node:assert/strict";
import { OpenAICompatibleProvider } from "../src/provider.js";

const config = {
  aiBaseUrl: "https://example.test/v1/",
  aiApiKey: "test-key",
  aiModel: "test/model",
  aiTimeoutMs: 1000,
  aiAllowNoKey: false
};

test("uses an OpenAI-compatible chat-completions endpoint and server-side bearer key", async () => {
  let observed;
  const provider = new OpenAICompatibleProvider(config, async (url, options) => {
    observed = { url, options };
    return {
      ok: true,
      text: async () => JSON.stringify({ choices: [{ message: { role: "assistant", content: "ready" } }] })
    };
  });

  const result = await provider.chat({ messages: [{ role: "user", content: "ping" }] });
  assert.equal(observed.url, "https://example.test/v1/chat/completions");
  assert.equal(observed.options.headers.authorization, "Bearer test-key");
  assert.equal(JSON.parse(observed.options.body).model, "test/model");
  assert.equal(result.choices[0].message.content, "ready");
});

test("uses medium-effort thinking for the hosted Nemotron coding endpoint", async () => {
  let body;
  const provider = new OpenAICompatibleProvider({
    ...config,
    aiBaseUrl: "https://integrate.api.nvidia.com/v1",
    aiModel: "nvidia/nemotron-3-ultra-550b-a55b",
    aiReasoningEffort: "medium"
  }, async (_url, options) => {
    body = JSON.parse(options.body);
    return {
      ok: true,
      text: async () => JSON.stringify({ choices: [{ message: { role: "assistant", content: "ready" } }] })
    };
  });

  await provider.chat({ messages: [{ role: "user", content: "ping" }] });
  assert.deepEqual(body.chat_template_kwargs, {
    enable_thinking: true,
    force_nonempty_content: true,
    medium_effort: true
  });
});

test("can disable Nemotron thinking when a shorter response is preferred", async () => {
  let body;
  const provider = new OpenAICompatibleProvider({
    ...config,
    aiBaseUrl: "https://integrate.api.nvidia.com/v1",
    aiReasoningEffort: "none"
  }, async (_url, options) => {
    body = JSON.parse(options.body);
    return {
      ok: true,
      text: async () => JSON.stringify({ choices: [{ message: { role: "assistant", content: "ready" } }] })
    };
  });

  await provider.chat({ messages: [{ role: "user", content: "ping" }] });
  assert.equal(body.chat_template_kwargs.enable_thinking, false);
  assert.equal(body.chat_template_kwargs.medium_effort, undefined);
});

test("requires a key unless no-key mode is explicitly enabled", async () => {
  const provider = new OpenAICompatibleProvider({ ...config, aiApiKey: "", aiAllowNoKey: false });
  await assert.rejects(provider.chat({ messages: [] }), /not configured/);
});

test("does not treat a lookalike hostname as NVIDIA NIM", async () => {
  let body;
  const provider = new OpenAICompatibleProvider({
    ...config,
    aiBaseUrl: "https://integrate.api.nvidia.com.attacker.example/v1"
  }, async (_url, options) => {
    body = JSON.parse(options.body);
    return {
      ok: true,
      text: async () => JSON.stringify({ choices: [{ message: { role: "assistant", content: "ready" } }] })
    };
  });

  await provider.chat({ messages: [{ role: "user", content: "ping" }] });
  assert.equal(body.chat_template_kwargs, undefined);
});

test("surfaces NVIDIA's structured detail field for API errors", async () => {
  const provider = new OpenAICompatibleProvider(config, async () => ({
    ok: false,
    status: 429,
    text: async () => JSON.stringify({ title: "Rate limited", detail: "Free endpoint request limit reached" })
  }));
  await assert.rejects(provider.chat({ messages: [{ role: "user", content: "hello" }] }), /Free endpoint request limit reached/);
});

test("rejects provider responses larger than the safety limit", async () => {
  const provider = new OpenAICompatibleProvider(config, async () => ({
    ok: true,
    text: async () => "x".repeat(4 * 1024 * 1024 + 1)
  }));
  await assert.rejects(provider.chat({ messages: [{ role: "user", content: "hello" }] }), /4 MB safety limit/);
});
