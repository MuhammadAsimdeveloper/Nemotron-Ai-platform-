import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { resolveWorkspacePath, isInsidePath } from "../src/path-guard.js";

async function workspace() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-path-test-"));
  await fs.mkdir(path.join(root, "src"));
  await fs.writeFile(path.join(root, "src", "index.js"), "export const ok = true;");
  return root;
}

test("resolves an allowed relative file inside the workspace", async () => {
  const root = await workspace();
  const resolved = await resolveWorkspacePath(root, "src/index.js");
  assert.equal(resolved, path.join(root, "src", "index.js"));
  await fs.rm(root, { recursive: true, force: true });
});

test("rejects traversal, absolute paths, and sensitive files", async () => {
  const root = await workspace();
  await assert.rejects(resolveWorkspacePath(root, "../outside.txt"), /traversal/);
  await assert.rejects(resolveWorkspacePath(root, "/etc/passwd"), /Absolute/);
  await assert.rejects(resolveWorkspacePath(root, ".env"), /Sensitive/);
  await assert.rejects(resolveWorkspacePath(root, ".git/config"), /excluded/);
  await fs.rm(root, { recursive: true, force: true });
});

test("rejects symlink traversal", async () => {
  const root = await workspace();
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-outside-"));
  await fs.symlink(outside, path.join(root, "linked"), "dir");
  await assert.rejects(resolveWorkspacePath(root, "linked/secret.txt"), /Symbolic links/);
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(outside, { recursive: true, force: true });
});

test("checks path containment correctly", () => {
  assert.equal(isInsidePath("/work", "/work/src/index.js"), true);
  assert.equal(isInsidePath("/work", "/work-other/index.js"), false);
});