import test from "node:test";
import assert from "node:assert/strict";
import { AGENTS, getAgent } from "../src/agents.js";

test("publishes five distinct specialist agents", () => {
  assert.equal(AGENTS.length, 5);
  assert.equal(new Set(AGENTS.map((agent) => agent.id)).size, 5);
  assert.equal(getAgent("security-reviewer").name, "Security Reviewer");
  assert.equal(getAgent("unknown"), null);
});