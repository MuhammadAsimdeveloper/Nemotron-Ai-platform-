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
        usage: { prompt_tokens: 10, completion_tokens: 7, total_tokens: 17 },
        choices: [{ message: { role: "assistant", content: "The workspace contains README.md." } }]
      };
    }
  };

  const result = await runAgentTask({ task, provider, store, config });
  assert.match(result.output, /README\.md/);
  assert.equal(result.metadata.toolCalls, 1);
  assert.equal(result.metadata.usage.total_tokens, 17);
  assert.equal(result.metadata.requests, 2);
  assert.equal(calls, 2);

  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(data, { recursive: true, force: true });
});

test("agent enforces a per-task tool-call budget and aggregates usage", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-budget-work-"));
  const data = await fs.mkdtemp(path.join(os.tmpdir(), "nemotron-budget-data-"));
  await fs.writeFile(path.join(root, "README.md"), "Budget test");
  const store = new JsonStore(data);
  await store.init();
  const task = await store.createTask({ prompt: "Inspect the repository", agentId: "engineering-lead" });
  const config = {
    workspaceRoot: root,
    aiMaxToolRounds: 3,
    aiMaxToolCalls: 1,
    aiMaxTokens: 2048,
    aiModel: "test/model"
  };
  let calls = 0;
  let followUpMessages = [];
  const provider = {
    async chat(payload) {
      calls += 1;
      if (calls === 1) {
        assert.equal(payload.max_tokens, 2048);
        return {
          model: "test/model",
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
          choices: [{
            message: {
              role: "assistant",
              content: null,
              reasoning_content: "Inspecting the workspace.",
              tool_calls: [
                { id: "call-list", type: "function", function: { name: "workspace_list_files", arguments: "{}" } },
                { id: "call-read", type: "function", function: { name: "workspace_read_file", arguments: "{\"path\":\"README.md\"}" } }
              ]
            }
          }]
        };
      }
      followUpMessages = payload.messages;
      return {
        model: "test/model",
        usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28 },
        choices: [{ message: { role: "assistant", content: "I inspected the file listing; the extra read was blocked by the tool budget." } }]
      };
    }
  };

  const result = await runAgentTask({ task, provider, store, config });
  const toolReplies = followUpMessages.filter((message) => message.role === "tool");
  assert.equal(result.metadata.toolCalls, 1);
  assert.equal(result.metadata.requests, 2);
  assert.equal(result.metadata.usage.total_tokens, 43);
  assert.equal(toolReplies.length, 2);
  assert.match(toolReplies[1].content, /tool-call budget reached/i);

  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(data, { recursive: true, force: true });
});
