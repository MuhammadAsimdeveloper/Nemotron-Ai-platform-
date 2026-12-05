import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { resolveWorkspacePath, isInsidePath } from "../src/path-guard.js";
import { isLoopbackHost } from "../src/config.js";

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

test("rejects traversal, absolute paths, and sensitive files anywhere in the path", async () => {
  const root = await workspace();
  await assert.rejects(resolveWorkspacePath(root, "../outside.txt"), /traversal/);
  await assert.rejects(resolveWorkspacePath(root, "/etc/passwd"), /Absolute/);
  await assert.rejects(resolveWorkspacePath(root, ".env"), /Sensitive|excluded/);
  await assert.rejects(resolveWorkspacePath(root, "src/.env.local"), /Sensitive|excluded/);
  await assert.rejects(resolveWorkspacePath(root, "secrets/private.txt"), /Sensitive|excluded/);
  await assert.rejects(resolveWorkspacePath(root, ".git/config"), /Sensitive|excluded/);
  await fs.rm(root, { recursive: true, force: true });
});

test("rejects symlink traversal", async () => {
  const root = await workspace();
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-outside-"));
  await fs.symlink(outside, path.join(root, "linked"), "dir");
  await assert.rejects(resolveWorkspacePath(root, "linked/notes.txt"), /Symbolic links/);
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(outside, { recursive: true, force: true });
});

test("checks path containment correctly", () => {
  assert.equal(isInsidePath("/work", "/work/src/index.js"), true);
  assert.equal(isInsidePath("/work", "/work-other/index.js"), false);
});

test("allows only loopback bind addresses in the unauthenticated configuration", () => {
  assert.equal(isLoopbackHost("127.0.0.1"), true);
  assert.equal(isLoopbackHost("localhost"), true);
  assert.equal(isLoopbackHost("::1"), true);
  assert.equal(isLoopbackHost("[::1]"), true);
  assert.equal(isLoopbackHost("0.0.0.0"), false);
  assert.equal(isLoopbackHost("192.168.1.10"), false);
  assert.equal(isLoopbackHost("example.com"), false);
});

test("rejects Windows alternate data streams, reserved devices, and trailing dot names", async () => {
  const root = await workspace();
  await assert.rejects(resolveWorkspacePath(root, "notes.txt:secret"), /reserved on Windows/);
  await assert.rejects(resolveWorkspacePath(root, "CON"), /reserved device names/);
  await assert.rejects(resolveWorkspacePath(root, "file.txt."), /end with a dot or space/);
  await assert.rejects(resolveWorkspacePath(root, "file.txt "), /end with a dot or space/);
  await fs.rm(root, { recursive: true, force: true });
});

test("blocks additional common credential files and agent config folders", async () => {
  const root = await workspace();
  await assert.rejects(resolveWorkspacePath(root, ".git-credentials"), /Sensitive or excluded/);
  await assert.rejects(resolveWorkspacePath(root, ".envrc"), /Sensitive or excluded/);
  await assert.rejects(resolveWorkspacePath(root, ".netrc"), /Sensitive or excluded/);
  await assert.rejects(resolveWorkspacePath(root, ".pgpass"), /Sensitive or excluded/);
  await assert.rejects(resolveWorkspacePath(root, "authorized_keys"), /Sensitive or excluded/);
  await assert.rejects(resolveWorkspacePath(root, "id_ecdsa"), /Sensitive or excluded/);
  await assert.rejects(resolveWorkspacePath(root, "client_secret.json"), /Sensitive or excluded/);
  await assert.rejects(resolveWorkspacePath(root, ".docker/config.json"), /Sensitive or excluded/);
  await assert.rejects(resolveWorkspacePath(root, ".kube/config"), /Sensitive or excluded/);
  await assert.rejects(resolveWorkspacePath(root, "client.p8"), /Sensitive or excluded/);
  await fs.rm(root, { recursive: true, force: true });
});
