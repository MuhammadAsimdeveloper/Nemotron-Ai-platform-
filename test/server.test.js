import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";

async function reservePort() {
  const probe = net.createServer();
  await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  const port = probe.address().port;
  await new Promise((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function waitForServer(child, baseUrl) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode !== null) throw new Error("Server exited before becoming ready");
    try {
      const response = await fetch(baseUrl + "/api/health", {
        signal: AbortSignal.timeout(500)
      });
      if (response.ok) return;
    } catch {
      // The process is still starting; retry for a short bounded window.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Server did not become ready within 8 seconds");
}

test("local HTTP server exposes health, applies origin checks, and blocks unconfigured tasks", async () => {
  const port = await reservePort();
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-server-test-"));
  const workspace = path.join(temporary, "workspace");
  const data = path.join(temporary, "data");
  await fs.mkdir(workspace, { recursive: true });
  const entry = path.resolve("src/server.js");
  const child = spawn(process.execPath, [entry], {
    cwd: temporary,
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(port),
      WORKSPACE_DIR: workspace,
      DATA_DIR: data,
      AI_API_KEY: "",
      NVIDIA_API_KEY: "",\n      OPENROUTER_API_KEY: "",
      AI_ALLOW_NO_KEY: "false"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let logs = "";
  child.stdout.on("data", (chunk) => { logs += chunk.toString(); });
  child.stderr.on("data", (chunk) => { logs += chunk.toString(); });
  const baseUrl = "http://127.0.0.1:" + port;

  try {
    await waitForServer(child, baseUrl);

    const page = await fetch(baseUrl + "/");
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("x-frame-options"), "DENY");
    assert.match(page.headers.get("content-security-policy") || "", /object-src 'none'/);

    const health = await fetch(baseUrl + "/api/health").then((response) => response.json());
    assert.equal(health.status, "ok");
    assert.equal(health.providerConfigured, false);
    assert.equal(health.pendingTasks, 0);

    const providerCheck = await fetch(baseUrl + "/api/provider/test", {
      method: "POST",
      headers: {
        origin: baseUrl,
        "content-type": "application/json"
      },
      body: JSON.stringify({})
    });
    assert.equal(providerCheck.status, 503);
    assert.match((await providerCheck.json()).error, /AI provider is not configured/);

    const crossOrigin = await fetch(baseUrl + "/api/health", {
      headers: { origin: "http://attacker.example" }
    });
    assert.equal(crossOrigin.status, 403);

    const badContentType = await fetch(baseUrl + "/api/tasks", {
      method: "POST",
      headers: {
        origin: baseUrl,
        "content-type": "application/jsonp"
      },
      body: JSON.stringify({ prompt: "inspect", agentId: "engineering-lead" })
    });
    assert.equal(badContentType.status, 415);

    const missingProvider = await fetch(baseUrl + "/api/tasks", {
      method: "POST",
      headers: {
        origin: baseUrl,
        "content-type": "application/json"
      },
      body: JSON.stringify({ prompt: "inspect this repo", agentId: "engineering-lead" })
    });
    assert.equal(missingProvider.status, 503);
    assert.match((await missingProvider.json()).error, /AI provider is not configured/);

    const tasks = await fetch(baseUrl + "/api/tasks").then((response) => response.json());
    assert.deepEqual(tasks.tasks, []);
  } catch (error) {
    throw new Error(error.message + (logs ? "\nServer logs:\n" + logs : ""));
  } finally {
    child.kill("SIGTERM");
    await Promise.race([
      new Promise((resolve) => child.once("exit", resolve)),
      new Promise((resolve) => setTimeout(resolve, 2000))
    ]);
    await fs.rm(temporary, { recursive: true, force: true });
  }
});


test("provider preflight verifies function calling against a configured compatible endpoint", async () => {
  const appPort = await reservePort();
  const providerPort = await reservePort();
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-provider-test-"));
  const workspace = path.join(temporary, "workspace");
  const data = path.join(temporary, "data");
  await fs.mkdir(workspace, { recursive: true });

  let observedRequest = null;
  const providerStub = http.createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    observedRequest = {
      method: request.method,
      url: request.url,
      authorization: request.headers.authorization,
      payload: JSON.parse(raw)
    };
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({
      model: "mock/nemotron",
      choices: [{
        message: {
          role: "assistant",
          content: null,
          tool_calls: [{
            id: "call-connection-check",
            type: "function",
            function: {
              name: "nemotron_connection_check",
              arguments: '{"ok":true}'
            }
          }]
        }
      }]
    }));
  });

  await new Promise((resolve, reject) => {
    providerStub.once("error", reject);
    providerStub.listen(providerPort, "127.0.0.1", resolve);
  });

  const child = spawn(process.execPath, [path.resolve("src/server.js")], {
    cwd: temporary,
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(appPort),
      WORKSPACE_DIR: workspace,
      DATA_DIR: data,
      AI_BASE_URL: `http://127.0.0.1:${providerPort}/v1`,
      AI_API_KEY: "test-provider-key",
      NVIDIA_API_KEY: "",\n      OPENROUTER_API_KEY: "",
      AI_MODEL: "mock/nemotron",
      AI_TIMEOUT_MS: "5000"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  let logs = "";
  child.stdout.on("data", (chunk) => { logs += chunk.toString(); });
  child.stderr.on("data", (chunk) => { logs += chunk.toString(); });
  const baseUrl = "http://127.0.0.1:" + appPort;

  try {
    await waitForServer(child, baseUrl);
    const response = await fetch(baseUrl + "/api/provider/test", {
      method: "POST",
      headers: {
        origin: baseUrl,
        "content-type": "application/json"
      },
      body: JSON.stringify({})
    });
    const result = await response.json();

    assert.equal(response.status, 200);
    assert.equal(result.status, "connected");
    assert.equal(result.model, "mock/nemotron");
    assert.equal(result.functionCalling, true);
    assert.ok(Number.isInteger(result.latencyMs));
    assert.equal(JSON.stringify(result).includes("test-provider-key"), false);

    assert.equal(observedRequest.method, "POST");
    assert.equal(observedRequest.url, "/v1/chat/completions");
    assert.equal(observedRequest.authorization, "Bearer test-provider-key");
    assert.equal(observedRequest.payload.stream, false);
    assert.equal(observedRequest.payload.tool_choice, "required");
    assert.equal(
      observedRequest.payload.tools[0].function.name,
      "nemotron_connection_check"
    );
  } catch (error) {
    throw new Error(error.message + (logs ? "\nServer logs:\n" + logs : ""));
  } finally {
    child.kill("SIGTERM");
    await Promise.race([
      new Promise((resolve) => child.once("exit", resolve)),
      new Promise((resolve) => setTimeout(resolve, 2000))
    ]);
    await new Promise((resolve) => providerStub.close(resolve));
    await fs.rm(temporary, { recursive: true, force: true });
  }
});
