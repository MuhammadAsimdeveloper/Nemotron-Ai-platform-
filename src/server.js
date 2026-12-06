import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, publicConfig } from "./config.js";
import { JsonStore } from "./store.js";
import { OpenAICompatibleProvider } from "./provider.js";
import { runAgentTask } from "./agent.js";
import { AGENTS, getAgent } from "./agents.js";
import { decideApproval } from "./approvals.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.resolve(ROOT, "../public");
const MAX_BODY_BYTES = 64 * 1024;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 30;
const MAX_PENDING_TASKS = 4;
const rateBuckets = new Map();
let taskQueue = Promise.resolve();
let pendingTaskCount = 0;

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    "cross-origin-resource-policy": "same-origin"
  });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(String(request.headers["content-type"] || ""))) {
    throw Object.assign(new Error("Content-Type must be application/json"), { statusCode: 415 });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw Object.assign(new Error("Request body exceeds 64 KB"), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("JSON object required");
    return value;
  } catch {
    throw Object.assign(new Error("Request body must be a valid JSON object"), { statusCode: 400 });
  }
}

function parseLocalHostHeader(value, expectedPort) {
  if (typeof value !== "string" || value.length > 255) return null;
  try {
    const parsed = new URL("http://" + value);
    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    const port = parsed.port ? Number(parsed.port) : 80;
    if (parsed.username || parsed.password) return null;
    if (!["localhost", "127.0.0.1", "::1"].includes(hostname)) return null;
    if (port !== expectedPort) return null;
    return { hostname, port };
  } catch {
    return null;
  }
}

function isSameOrigin(request, config) {
  const requestHost = parseLocalHostHeader(request.headers.host, config.port);
  if (!requestHost) return false;
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    const port = parsed.port ? Number(parsed.port) : (parsed.protocol === "https:" ? 443 : 80);
    return parsed.protocol === "http:" &&
      ["localhost", "127.0.0.1", "::1"].includes(hostname) &&
      hostname === requestHost.hostname && port === requestHost.port;
  } catch {
    return false;
  }
}

function allowRate(request) {
  const now = Date.now();
  const key = request.socket.remoteAddress || "unknown";
  let bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.start > RATE_WINDOW_MS) {
    bucket = { start: now, count: 0 };
    rateBuckets.set(key, bucket);
  }
  bucket.count += 1;
  if (rateBuckets.size > 500) {
    for (const [address, item] of rateBuckets) {
      if (now - item.start > RATE_WINDOW_MS) rateBuckets.delete(address);
    }
  }
  return bucket.count <= RATE_LIMIT;
}

function scheduleTask(task, provider, store, config) {
  taskQueue = taskQueue.then(async () => {
    try {
      await store.updateTask(task.id, { status: "running" });
      const result = await runAgentTask({ task, provider, store, config });
      await store.updateTask(task.id, {
        status: "completed",
        output: String(result.output || "").slice(0, 60_000),
        metadata: result.metadata,
        error: null
      });
    } catch (error) {
      try {
        await store.updateTask(task.id, {
          status: "failed",
          error: String(error.message || "Task failed").slice(0, 1000)
        });
      } catch (storeError) {
        console.error("[task-store]", storeError);
      }
    } finally {
      pendingTaskCount = Math.max(0, pendingTaskCount - 1);
    }
  }).catch((error) => {
    console.error("[task-queue]", error);
  });
}

async function serveStatic(response, fileName, contentType) {
  const allowed = new Set(["index.html", "app.js", "styles.css"]);
  if (!allowed.has(fileName)) {
    sendJson(response, 404, { error: "Not found" });
    return;
  }
  const body = await fs.readFile(path.join(PUBLIC, fileName));
  response.writeHead(200, {
    "content-type": contentType,
    "cache-control": "no-cache",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; object-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    "x-frame-options": "DENY",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    "cross-origin-resource-policy": "same-origin"
  });
  response.end(body);
}

async function createApplication() {
  const config = loadConfig();
  await fs.mkdir(config.workspaceRoot, { recursive: true });
  await fs.mkdir(config.dataDir, { recursive: true });
  const store = new JsonStore(config.dataDir);
  await store.init();
  await store.recoverInterruptedTasks();
  const provider = new OpenAICompatibleProvider(config);

  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");
      const method = request.method || "GET";

      if (!isSameOrigin(request, config)) {
        sendJson(response, 403, { error: "Only same-origin requests from this local session are accepted" });
        return;
      }

      if (method === "GET" && url.pathname === "/") {
        await serveStatic(response, "index.html", "text/html; charset=utf-8");
        return;
      }
      if (method === "GET" && url.pathname === "/app.js") {
        await serveStatic(response, "app.js", "text/javascript; charset=utf-8");
        return;
      }
      if (method === "GET" && url.pathname === "/styles.css") {
        await serveStatic(response, "styles.css", "text/css; charset=utf-8");
        return;
      }

      if (method === "GET" && url.pathname === "/api/health") {
        sendJson(response, 200, {
          status: "ok",
          providerConfigured: provider.isConfigured(),
          pendingTasks: pendingTaskCount,
          time: new Date().toISOString()
        });
        return;
      }
      if (method === "GET" && url.pathname === "/api/config") {
        sendJson(response, 200, {
          ...publicConfig(config),
          agents: AGENTS.map(({ id, name, description }) => ({ id, name, description }))
        });
        return;
      }
      if (method === "POST" && url.pathname === "/api/provider/test") {
        if (!allowRate(request)) {
          sendJson(response, 429, { error: "Too many requests. Wait a minute and try again." });
          return;
        }
        await readJson(request);
        if (!provider.isConfigured()) {
          sendJson(response, 503, {
            status: "not_configured",
            error: "AI provider is not configured. Add OPENROUTER_API_KEY to .env, then restart the server."
          });
          return;
        }

        const startedAt = Date.now();
        let result;
        try {
          result = await provider.chat({
            messages: [{
              role: "user",
              content: "Call the nemotron_connection_check function exactly once with ok set to true. Do not reply with normal text."
            }],
            tools: [{
              type: "function",
              function: {
                name: "nemotron_connection_check",
                description: "Confirms that this model can call tools.",
                parameters: {
                  type: "object",
                  properties: { ok: { type: "boolean" } },
                  required: ["ok"],
                  additionalProperties: false
                }
              }
            }],
            tool_choice: "required",
            temperature: 0,
            max_tokens: 256
          });
        } catch (error) {
          sendJson(response, 502, {
            status: "error",
            error: String(error.message || "Provider connection failed").slice(0, 700)
          });
          return;
        }

        const message = result.choices[0].message;
        const toolCall = Array.isArray(message.tool_calls)
          ? message.tool_calls.find((call) => call.function?.name === "nemotron_connection_check")
          : null;
        let toolArguments = null;
        try {
          toolArguments = toolCall ? JSON.parse(toolCall.function.arguments || "{}") : null;
        } catch {
          toolArguments = null;
        }
        if (!toolCall || toolArguments?.ok !== true) {
          sendJson(response, 502, {
            status: "error",
            error: "The provider responded, but the required function-calling check did not pass. Confirm that the selected model supports tool calling."
          });
          return;
        }

        sendJson(response, 200, {
          status: "connected",
          model: result.model || config.aiModel,
          functionCalling: true,
          latencyMs: Date.now() - startedAt
        });
        return;
      }

      if (method === "GET" && url.pathname === "/api/tasks") {
        sendJson(response, 200, { tasks: await store.listTasks() });
        return;
      }
      if (method === "POST" && url.pathname === "/api/tasks") {
        if (!allowRate(request)) {
          sendJson(response, 429, { error: "Too many requests. Wait a minute and try again." });
          return;
        }
        const body = await readJson(request);
        const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
        const agentId = typeof body.agentId === "string" ? body.agentId : "engineering-lead";
        if (prompt.length < 3 || prompt.length > 6000) {
          sendJson(response, 400, { error: "Task prompt must be between 3 and 6,000 characters." });
          return;
        }
        if (!getAgent(agentId)) {
          sendJson(response, 400, { error: "Select a valid agent." });
          return;
        }
        if (!provider.isConfigured()) {
          sendJson(response, 503, {
            error: "AI provider is not configured. Add OPENROUTER_API_KEY to .env or configure a local OpenAI-compatible endpoint, then restart the server."
          });
          return;
        }
        if (pendingTaskCount >= MAX_PENDING_TASKS) {
          sendJson(response, 429, {
            error: "The local agent queue is full. Wait for an existing task to finish before submitting another."
          });
          return;
        }

        // Reserve a queue slot before the first await so concurrent requests cannot overfill it.
        pendingTaskCount += 1;
        let task;
        try {
          task = await store.createTask({ prompt, agentId });
        } catch (error) {
          pendingTaskCount = Math.max(0, pendingTaskCount - 1);
          throw error;
        }
        scheduleTask(task, provider, store, config);
        sendJson(response, 202, { task, queueLimit: MAX_PENDING_TASKS });
        return;
      }

      const taskMatch = url.pathname.match(/^\/api\/tasks\/([0-9a-f-]{36})$/i);
      if (method === "GET" && taskMatch) {
        const task = await store.getTask(taskMatch[1]);
        sendJson(response, task ? 200 : 404, task ? { task } : { error: "Task not found" });
        return;
      }

      if (method === "GET" && url.pathname === "/api/approvals") {
        sendJson(response, 200, { approvals: await store.listApprovals() });
        return;
      }
      const approvalMatch = url.pathname.match(/^\/api\/approvals\/([0-9a-f-]{36})\/decision$/i);
      if (method === "POST" && approvalMatch) {
        if (!allowRate(request)) {
          sendJson(response, 429, { error: "Too many requests. Wait a minute and try again." });
          return;
        }
        const body = await readJson(request);
        const approval = await decideApproval(store, config.workspaceRoot, approvalMatch[1], body.decision);
        sendJson(response, 200, { approval });
        return;
      }

      sendJson(response, 404, { error: "Not found" });
    } catch (error) {
      const status = Number.isInteger(error.statusCode) ? error.statusCode : 500;
      sendJson(response, status, {
        error: status >= 500 ? "The server could not complete this request." : error.message
      });
      if (status >= 500) console.error("[server]", error);
    }
  });

  server.headersTimeout = 15_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 5_000;
  return { server, config };
}

const { server, config } = await createApplication();
server.listen(config.port, config.host, () => {
  console.log("Nemotron AI Platform running at http://" + config.host + ":" + config.port);
  console.log("Workspace: " + config.workspaceRoot);
  console.log("Provider configured: " + (config.aiApiKey || config.aiAllowNoKey ? "yes" : "no — add a key to .env"));
});

function shutdown() {
  server.close(() => process.exit(0));
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
