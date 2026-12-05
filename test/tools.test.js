import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createToolExecutor, toolDefinitions } from "../src/tools.js";

test("workspace listing excludes sensitive directories and credential files", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-tools-"));
  await fs.writeFile(path.join(root, "README.md"), "safe");
  await fs.writeFile(path.join(root, "credentials.json"), "{}");
  await fs.mkdir(path.join(root, ".ssh"));
  await fs.writeFile(path.join(root, ".ssh", "id_ed25519"), "private-key");
  await fs.mkdir(path.join(root, "secrets"));
  await fs.writeFile(path.join(root, "secrets", "token.txt"), "token");
  const execute = createToolExecutor({ workspaceRoot: root, store: {}, taskId: "task" });

  const result = await execute("workspace_list_files", {});
  assert.deepEqual(result.files, ["README.md"]);

  await fs.rm(root, { recursive: true, force: true });
});

test("workspace read refuses Windows alternate data streams and sensitive paths", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-tools-read-"));
  await fs.writeFile(path.join(root, "notes.txt"), "visible");
  const execute = createToolExecutor({ workspaceRoot: root, store: {}, taskId: "task" });

  await assert.rejects(execute("workspace_read_file", { path: "notes.txt:secret" }), /reserved on Windows/);
  await assert.rejects(execute("workspace_read_file", { path: "credentials.json" }), /Sensitive or excluded/);

  await fs.rm(root, { recursive: true, force: true });
});

test("file proposals reject binary content before creating an approval", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-tools-proposal-"));
  let created = false;
  const store = {
    async addApproval() {
      created = true;
      return { id: "approval", status: "pending", path: "x.txt" };
    }
  };
  const execute = createToolExecutor({ workspaceRoot: root, store, taskId: "task" });

  await assert.rejects(
    execute("propose_file_change", { path: "x.txt", summary: "binary", content: "a\0b" }),
    /Binary file proposals/
  );
  assert.equal(created, false);

  await fs.rm(root, { recursive: true, force: true });
});


test("all provider tool definitions use valid closed object schemas", () => {
  const definitions = toolDefinitions();
  assert.equal(definitions.length, 4);
  for (const definition of definitions) {
    assert.equal(definition.type, "function");
    assert.ok(definition.function.name);
    const schema = definition.function.parameters;
    assert.equal(schema.type, "object", definition.function.name + " parameters must be an object");
    assert.equal(schema.additionalProperties, false, definition.function.name + " must reject unknown arguments");
    for (const required of schema.required || []) {
      assert.ok(Object.hasOwn(schema.properties, required), definition.function.name + " has an unknown required property");
    }
  }
});
