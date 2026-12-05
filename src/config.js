import fs from "node:fs";
import path from "node:path";

function loadDotEnv() {
  const file = path.resolve(process.cwd(), ".env");
  let content;
  try {
    content = fs.readFileSync(file, "utf8");
  } catch {
    return;
  }

  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator < 1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (/^[A-Z_][A-Z0-9_]*$/.test(key) && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function positiveInteger(value, fallback, min, max) {
  const normalized = String(value ?? "").trim();
  if (!/^\d+$/.test(normalized)) return fallback;
  const parsed = Number(normalized);
  if (!Number.isSafeInteger(parsed) || parsed < min) return fallback;
  return Math.min(parsed, max);
}

export function isLoopbackHost(host) {
  const normalized = String(host || "").toLowerCase().replace(/^\[|\]$/g, "");
  return normalized === "127.0.0.1" || normalized === "localhost" || normalized === "::1";
}

export function validateNoKeyConfiguration(baseUrl, allowNoKey) {
  if (!allowNoKey) return;
  const hostname = new URL(baseUrl).hostname;
  if (!isLoopbackHost(hostname)) {
    throw new Error("AI_ALLOW_NO_KEY=true is permitted only for loopback inference endpoints. Remote providers must use an API key.");
  }
}

export function validateProviderBaseUrl(value) {
  let parsed;
  try {
    parsed = new URL(String(value || "").trim());
  } catch {
    throw new Error("AI_BASE_URL must be a valid HTTP or HTTPS URL");
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("AI_BASE_URL must use HTTP or HTTPS");
  }
  if (parsed.username || parsed.password) {
    throw new Error("AI_BASE_URL must not contain embedded credentials");
  }
  if (parsed.search) throw new Error("AI_BASE_URL must not contain a query string");
  if (parsed.hash) throw new Error("AI_BASE_URL must not contain a fragment");
  if (parsed.protocol === "http:" && !isLoopbackHost(parsed.hostname)) {
    throw new Error("Remote AI providers must use HTTPS; plain HTTP is allowed only for loopback inference servers");
  }

  return parsed.toString().replace(/\/+$/, "");
}

export function loadConfig() {
  loadDotEnv();

  const host = process.env.HOST || "127.0.0.1";
  if (!isLoopbackHost(host)) {
    throw new Error("This unauthenticated local build must bind only to localhost, 127.0.0.1, or ::1. Add authentication before enabling network access.");
  }

  const aiBaseUrl = validateProviderBaseUrl(
    process.env.AI_BASE_URL || "https://integrate.api.nvidia.com/v1"
  );
  const aiApiKey = process.env.AI_API_KEY || process.env.NVIDIA_API_KEY || "";
  const aiAllowNoKey = process.env.AI_ALLOW_NO_KEY === "true";
  validateNoKeyConfiguration(aiBaseUrl, aiAllowNoKey);
  const requestedEffort = String(process.env.AI_REASONING_EFFORT || "medium").toLowerCase();

  return Object.freeze({
    host,
    port: positiveInteger(process.env.PORT, 8787, 1, 65535),
    workspaceRoot: path.resolve(process.cwd(), process.env.WORKSPACE_DIR || "./workspace"),
    dataDir: path.resolve(process.cwd(), process.env.DATA_DIR || "./data"),
    aiBaseUrl,
    aiApiKey,
    aiModel: process.env.AI_MODEL || "nvidia/nemotron-3-ultra-550b-a55b",
    aiTimeoutMs: positiveInteger(process.env.AI_TIMEOUT_MS, 120000, 1000, 600000),
    aiMaxToolRounds: positiveInteger(process.env.AI_MAX_TOOL_ROUNDS, 4, 1, 8),
    aiMaxToolCalls: positiveInteger(process.env.AI_MAX_TOOL_CALLS, 12, 1, 32),
    aiMaxTokens: positiveInteger(process.env.AI_MAX_TOKENS, 8192, 1024, 32768),
    aiReasoningEffort: ["none", "medium", "high"].includes(requestedEffort)
      ? requestedEffort
      : "medium",
    aiAllowNoKey
  });
}

export function isNvidiaEndpoint(baseUrl) {
  try {
    return new URL(baseUrl).hostname.toLowerCase() === "integrate.api.nvidia.com";
  } catch {
    return false;
  }
}

export function publicConfig(config) {
  return {
    providerConfigured: Boolean(config.aiApiKey) || config.aiAllowNoKey,
    providerName: isNvidiaEndpoint(config.aiBaseUrl) ? "NVIDIA NIM" : "OpenAI-compatible",
    model: config.aiModel,
    reasoningEffort: config.aiReasoningEffort,
    workspaceRootName: path.basename(config.workspaceRoot)
  };
}
