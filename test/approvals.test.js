import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { JsonStore } from "../src/store.js";
import { decideApproval } from "../src/approvals.js";

test("approval applies a new file only after explicit approval", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-approval-work-"));
  const data = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-approval-data-"));
  const store = new JsonStore(data);
  await store.init();
  const approval = await store.addApproval({
    path: "src/generated.js",
    summary: "Add generated module",
    content: "export const answer = 42;",
    originalHash: null
  });

  const reviewed = await decideApproval(store, root, approval.id, "approve");
  assert.equal(reviewed.status, "approved");
  assert.equal(await fs.readFile(path.join(root, "src", "generated.js"), "utf8"), "export const answer = 42;");

  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(data, { recursive: true, force: true });
});

test("approval refuses to overwrite a file changed after proposal creation", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-stale-work-"));
  const data = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-stale-data-"));
  await fs.writeFile(path.join(root, "app.js"), "old content");
  const store = new JsonStore(data);
  await store.init();
  const hash = createHash("sha256").update("old content").digest("hex");
  const approval = await store.addApproval({
    path: "app.js",
    summary: "Replace app",
    content: "new content",
    originalHash: hash
  });
  await fs.writeFile(path.join(root, "app.js"), "changed by another process");

  await assert.rejects(decideApproval(store, root, approval.id, "approve"), /changed after this proposal/);
  assert.equal((await store.getApproval(approval.id)).status, "failed");
  assert.equal(await fs.readFile(path.join(root, "app.js"), "utf8"), "changed by another process");

  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(data, { recursive: true, force: true });
});

test("approval rejects a symbolic-link destination instead of writing outside workspace", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-link-work-"));
  const data = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-link-data-"));
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-link-outside-"));
  const victim = path.join(outside, "victim.txt");
  await fs.writeFile(victim, "unchanged");
  await fs.symlink(victim, path.join(root, "target.txt"));
  const store = new JsonStore(data);
  await store.init();
  const approval = await store.addApproval({
    path: "target.txt",
    summary: "Attempt to replace link",
    content: "must not be written",
    originalHash: null
  });

  await assert.rejects(decideApproval(store, root, approval.id, "approve"), /Symbolic links/);
  assert.equal(await fs.readFile(victim, "utf8"), "unchanged");
  assert.equal((await store.getApproval(approval.id)).status, "failed");

  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(data, { recursive: true, force: true });
  await fs.rm(outside, { recursive: true, force: true });
});

test("serializes simultaneous approve and reject decisions for one proposal", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-race-work-"));
  const data = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-race-data-"));
  const store = new JsonStore(data);
  await store.init();
  const approval = await store.addApproval({
    path: "created.txt",
    summary: "Create a file",
    content: "proposal",
    originalHash: null
  });

  const results = await Promise.allSettled([
    decideApproval(store, root, approval.id, "approve"),
    decideApproval(store, root, approval.id, "reject")
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);

  const finalApproval = await store.getApproval(approval.id);
  const exists = await fs.access(path.join(root, "created.txt")).then(() => true, () => false);
  assert.equal(exists, finalApproval.status === "approved");
  assert.ok(["approved", "rejected"].includes(finalApproval.status));

  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(data, { recursive: true, force: true });
});

test("replaces an existing file atomically after its original hash is verified", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-replace-work-"));
  const data = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-replace-data-"));
  await fs.writeFile(path.join(root, "app.js"), "old content");
  const store = new JsonStore(data);
  await store.init();
  const approval = await store.addApproval({
    path: "app.js",
    summary: "Replace module",
    content: "new complete content",
    originalHash: createHash("sha256").update("old content").digest("hex")
  });

  const result = await decideApproval(store, root, approval.id, "approve");
  assert.equal(result.status, "approved");
  assert.equal(await fs.readFile(path.join(root, "app.js"), "utf8"), "new complete content");
  const leftovers = (await fs.readdir(root)).filter((name) => name.endsWith(".tmp"));
  assert.deepEqual(leftovers, []);

  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(data, { recursive: true, force: true });
});
