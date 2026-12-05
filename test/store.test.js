import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { JsonStore } from "../src/store.js";

test("persists tasks and updates their status", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-store-test-"));
  const store = new JsonStore(directory);
  await store.init();

  const task = await store.createTask({ prompt: "Review authentication", agentId: "security-reviewer" });
  assert.equal(task.status, "queued");
  assert.equal((await store.getTask(task.id)).prompt, "Review authentication");

  await store.updateTask(task.id, { status: "completed", output: "No confirmed issues." });
  assert.equal((await store.getTask(task.id)).status, "completed");
  assert.equal((await store.listTasks()).length, 1);

  await fs.rm(directory, { recursive: true, force: true });
});

test("stores proposals and marks interrupted tasks after a restart", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-recovery-test-"));
  const store = new JsonStore(directory);
  await store.init();
  const task = await store.createTask({ prompt: "Inspect", agentId: "architect" });
  const approval = await store.addApproval({ taskId: task.id, path: "src/app.js", summary: "Add guard", content: "safe" });
  assert.equal(approval.status, "pending");

  await store.recoverInterruptedTasks();
  assert.equal((await store.getTask(task.id)).status, "interrupted");
  assert.equal((await store.listApprovals())[0].status, "pending");

  await fs.rm(directory, { recursive: true, force: true });
});
test("serializes concurrent local state mutations without losing tasks", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-store-concurrent-"));
  const store = new JsonStore(directory);
  await store.init();
  const tasks = await Promise.all(Array.from({ length: 30 }, (_, index) =>
    store.createTask({ prompt: "Concurrent task " + index, agentId: "architect" })
  ));
  const saved = await store.listTasks();
  assert.equal(tasks.length, 30);
  assert.equal(saved.length, 30);
  assert.equal(new Set(saved.map((task) => task.id)).size, 30);
  await fs.rm(directory, { recursive: true, force: true });
});
