# Architecture

## Request flow

1. The browser calls the Node.js HTTP API on localhost.
2. The server validates request shape, body size, origin, rate limits, provider readiness, and queue capacity.
3. A task is persisted in the local JSON store.
4. The selected specialist receives a system policy and the user's task prompt.
5. The provider adapter sends an OpenAI-compatible chat-completions request.
6. Declared workspace tools may list files, read bounded text, search source text, or create a pending file-change proposal.
7. The model returns a final response and the task is marked complete.
8. A user reviews each proposal in the dashboard; only approval applies the full replacement.

## Main modules

- src/server.js: HTTP routes, static delivery, request validation, and task scheduling.
- src/config.js: .env loading and validated runtime configuration.
- src/provider.js: OpenAI-compatible provider adapter.
- src/agents.js: specialist roles and system instructions.
- src/agent.js: bounded tool-call orchestration loop.
- src/tools.js: allowlisted workspace inspection and proposal tools.
- src/path-guard.js: workspace path and symlink constraints.
- src/approvals.js: serialized approval decisions, stale-file check, and atomic replacement of existing files.
- src/store.js: serialized local JSON mutations and collision-resistant, synced temporary-file persistence.
- public/: dependency-free dashboard.
- test/: Node.js built-in test suite.

## Deliberate limitations

The first release is designed for one trusted local user. It does not provide accounts, team tenancy, remote access, cloud storage, database migrations, streaming responses, automatic Git operations, terminal access, or deployment automation. Those require a separate threat model and additional infrastructure.

The JSON store is suitable for a small local workspace, not concurrent multi-instance hosting. The in-process task queue is sequential and capped at four pending/running tasks. The provider's own quotas, model access, terms, and service availability are outside this application's control.