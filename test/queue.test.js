import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return server.address().port;
}

async function reservePort() {
  const server = net.createServer();
  const port = await listen(server);
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function waitForServer(child, baseUrl) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode !== null) throw new Error("Platform server exited before becoming ready");
    try {
      const response = await fetch(baseUrl + "/api/health", { signal: AbortSignal.timeout(500) });
      if (response.ok) return;
    } catch {
      // Retry while the local HTTP server starts.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Platform server did not become ready within 8 seconds");
}

test("limits pending tasks and processes accepted tasks sequentially", async () => {
  let releaseProvider;
  const providerGate = new Promise((resolve) => { releaseProvider = resolve; });
  const providerServer = http.createServer(async (request, response) => {
    for await (const _chunk of request) {
      // Consume the request body before waiting for the test gate.
    }
    await providerGate;
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({
      model: "mock-model",
      choices: [{ message: { role: "assistant", content: "Mock task completed." } }],
      usage: { prompt_tokens: 5, completion_tokens: 4, total_tokens: 9 }
    }));
  });

  const providerPort = await listen(providerServer);
  const appPort = await reservePort();
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-queue-test-"));
  const baseUrl = "http://127.0.0.1:" + appPort;
  const child = spawn(process.execPath, [path.resolve("src/server.js")], {
    cwd: temporary,
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(appPort),
      WORKSPACE_DIR: path.join(temporary, "workspace"),
      DATA_DIR: path.join(temporary, "data"),
      AI_BASE_URL: "http://127.0.0.1:" + providerPort + "/v1",
      AI_API_KEY: "local-test-key",
      NVIDIA_API_KEY: "",
      AI_MODEL: "mock-model",
      AI_TIMEOUT_MS: "10000",
      AI_MAX_TOOL_ROUNDS: "2",
      AI_MAX_TOOL_CALLS: "2"
    },
    stdio: "ignore"
  });

  try {
    await waitForServer(child, baseUrl);
    for (let index = 0; index < 4; index += 1) {
      const response = await fetch(baseUrl + "/api/tasks", {
        method: "POST",
        headers: { origin: baseUrl, "content-type": "application/json" },
        body: JSON.stringify({ prompt: "Run queued test " + index, agentId: "engineering-lead" })
      });
      assert.equal(response.status, 202);
    }

    const overflow = await fetch(baseUrl + "/api/tasks", {
      method: "POST",
      headers: { origin: baseUrl, "content-type": "application/json" },
      body: JSON.stringify({ prompt: "One too many", agentId: "engineering-lead" })
    });
    assert.equal(overflow.status, 429);
    assert.match((await overflow.json()).error, /queue is full/);

    releaseProvider();
    let completed = false;
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const health = await fetch(baseUrl + "/api/health").then((response) => response.json());
      if (health.pendingTasks === 0) {
        completed = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(completed, true, "accepted tasks should drain from the queue");
    const tasks = await fetch(baseUrl + "/api/tasks").then((response) => response.json());
    assert.equal(tasks.tasks.length, 4);
    assert.ok(tasks.tasks.every((task) => task.status === "completed"));
    assert.ok(tasks.tasks.every((task) => task.output === "Mock task completed."));
  } finally {
    releaseProvider();
    child.kill("SIGTERM");
    await Promise.race([
      new Promise((resolve) => child.once("exit", resolve)),
      new Promise((resolve) => setTimeout(resolve, 2000))
    ]);
    await new Promise((resolve) => providerServer.close(() => resolve()));
    await fs.rm(temporary, { recursive: true, force: true });
  }
});
