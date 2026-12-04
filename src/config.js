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
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isInteger(parsed) || parsed < min) return fallback;
  return Math.min(parsed, max);
}

export function isLoopbackHost(host) {
  const normalized = String(host || "").toLowerCase().replace(/^\[|\]$/g, "");
  return normalized === "127.0.0.1" || normalized === "localhost" || normalized === "::1";
}

export function loadConfig() {
  loadDotEnv();

  const host = process.env.HOST || "127.0.0.1";
  if (!isLoopbackHost(host)) {
    throw new Error("This unauthenticated local build must bind only to localhost, 127.0.0.1, or ::1. Add authentication before enabling network access.");
  }

  const aiBaseUrl = (process.env.AI_BASE_URL || "https://integrate.api.nvidia.com/v1")
    .trim().replace(/\/+$/, "");
  let parsedUrl;
  try {
    parsedUrl = new URL(aiBaseUrl);
  } catch {
    throw new Error("AI_BASE_URL must be a valid HTTP or HTTPS URL");
  }
  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    throw new Error("AI_BASE_URL must use HTTP or HTTPS");
  }

  const aiApiKey = process.env.AI_API_KEY || process.env.NVIDIA_API_KEY || "";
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
    aiAllowNoKey: process.env.AI_ALLOW_NO_KEY === "true"
  });
}

export function publicConfig(config) {
  return {
    providerConfigured: Boolean(config.aiApiKey) || config.aiAllowNoKey,
    providerName: config.aiBaseUrl.includes("integrate.api.nvidia.com") ? "NVIDIA NIM" : "OpenAI-compatible",
    model: config.aiModel,
    workspaceRootName: path.basename(config.workspaceRoot)
  };
}
