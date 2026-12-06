import { isNvidiaEndpoint, isOpenRouterEndpoint } from "./config.js";

const MAX_PROVIDER_RESPONSE_BYTES = 4 * 1024 * 1024;

async function readLimitedResponse(response) {
  if (!response.body?.getReader) {
    const raw = await response.text();
    if (Buffer.byteLength(raw, "utf8") > MAX_PROVIDER_RESPONSE_BYTES) {
      throw new Error("AI provider response exceeded the 4 MB safety limit");
    }
    return raw;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_PROVIDER_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error("AI provider response exceeded the 4 MB safety limit");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total).toString("utf8");
}

export class OpenAICompatibleProvider {
  constructor(config, fetchImpl = fetch) {
    this.config = config;
    this.fetchImpl = fetchImpl;
  }

  isConfigured() {
    return Boolean(this.config.aiApiKey) || this.config.aiAllowNoKey;
  }

  endpoint() {
    if (this.config.aiBaseUrl.endsWith("/chat/completions")) {
      return this.config.aiBaseUrl;
    }
    return this.config.aiBaseUrl.replace(/\/+$/, "") + "/chat/completions";
  }

  async chat(payload) {
    if (!this.isConfigured()) {
      throw new Error("AI provider is not configured. Add OPENROUTER_API_KEY to .env, or configure AI_API_KEY for another OpenAI-compatible provider.");
    }

    // This client consumes one complete JSON document; explicitly disable the
    // NVIDIA endpoint's streaming-by-default behavior.
    const requestBody = { model: this.config.aiModel, ...payload, stream: false };
    if (isNvidiaEndpoint(this.config.aiBaseUrl)) {
      const effort = this.config.aiReasoningEffort || "medium";
      const templateOptions = { ...(requestBody.chat_template_kwargs || {}) };
      delete templateOptions.medium_effort;
      requestBody.reasoning_effort = effort;
      requestBody.chat_template_kwargs = {
        ...templateOptions,
        enable_thinking: effort !== "none",
        force_nonempty_content: templateOptions.force_nonempty_content ?? true,
        ...(effort === "medium" ? { medium_effort: true } : {})
      };
    } else if (isOpenRouterEndpoint(this.config.aiBaseUrl)) {
      requestBody.reasoning_effort = this.config.aiReasoningEffort || "medium";
    }

    let response;
    try {
      const headers = { "content-type": "application/json" };
      if (this.config.aiApiKey) headers.authorization = "Bearer " + this.config.aiApiKey;
      if (isOpenRouterEndpoint(this.config.aiBaseUrl)) {
        headers["http-referer"] = "http://localhost:8787";
        headers["x-title"] = "Nemotron AI Platform";
      }
      response = await this.fetchImpl(this.endpoint(), {
        method: "POST",
        headers,
        body: JSON.stringify(requestBody),
        redirect: "error",
        signal: AbortSignal.timeout(this.config.aiTimeoutMs)
      });
    } catch (error) {
      if (error.name === "TimeoutError" || error.name === "AbortError") {
        throw new Error("AI provider request timed out. Increase AI_TIMEOUT_MS or retry with a smaller task.");
      }
      throw new Error("Could not reach the AI provider: " + error.message);
    }

    if (response.status === 202) {
      const requestId = response.headers?.get?.("nvcf-reqid") || response.headers?.get?.("request-id");
      throw new Error(
        "The AI provider accepted this request asynchronously (HTTP 202)" +
        (requestId ? " with request ID " + requestId : "") +
        ". This client currently supports completed JSON responses only; retry with a smaller task or a provider endpoint that completes synchronously."
      );
    }

    let raw;
    try {
      raw = await readLimitedResponse(response);
    } catch (error) {
      if (error.name === "TimeoutError" || error.name === "AbortError") {
        throw new Error("AI provider request timed out while receiving the response. Increase AI_TIMEOUT_MS or retry with a smaller task.");
      }
      throw error;
    }
    let data;
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {
      data = { error: { message: raw.slice(0, 500) } };
    }
    if (!response.ok) {
      const detail = data?.error?.message || data?.detail || data?.message || data?.title || ("HTTP " + response.status);
      throw new Error("AI provider error: " + String(detail).slice(0, 700));
    }
    if (!Array.isArray(data.choices) || !data.choices[0]?.message) {
      throw new Error("AI provider returned an unexpected chat-completions response");
    }
    return data;
  }
}
