import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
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
      NVIDIA_API_KEY: "",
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
