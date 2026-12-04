import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { JsonStore } from "../src/store.js";
import { runAgentTask } from "../src/agent.js";

test("agent orchestration executes declared read tools and returns the final response", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-agent-work-"));
  const data = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-agent-data-"));
  await fs.writeFile(path.join(root, "README.md"), "Project overview");
  const store = new JsonStore(data);
  await store.init();
  const task = await store.createTask({ prompt: "Inspect the repository", agentId: "engineering-lead" });
  const config = { workspaceRoot: root, aiMaxToolRounds: 3, aiModel: "test/model" };
  let calls = 0;
  const provider = {
    async chat() {
      calls += 1;
      if (calls === 1) {
        return {
          model: "test/model",
          choices: [{
            message: {
              role: "assistant",
              content: null,
              tool_calls: [{
                id: "call-files",
                type: "function",
                function: { name: "workspace_list_files", arguments: "{}" }
              }]
            }
          }]
        };
      }
      return {
        model: "test/model",
        usage: { total_tokens: 17 },
        choices: [{ message: { role: "assistant", content: "The workspace contains README.md." } }]
      };
    }
  };

  const result = await runAgentTask({ task, provider, store, config });
  assert.match(result.output, /README\.md/);
  assert.equal(result.metadata.toolCalls, 1);
  assert.equal(result.metadata.usage.total_tokens, 17);
  assert.equal(calls, 2);

  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(data, { recursive: true, force: true });
});