# Nemotron AI Platform

A local-first AI engineering workbench powered by NVIDIA Nemotron or any OpenAI-compatible inference endpoint.

> **Free-first:** the application itself has no paid dependencies. You can use NVIDIA's hosted API endpoint where free access is available, or point it at a locally hosted compatible model. API access, rate limits, and free quotas are controlled by the provider and can change.

## What is included

- Multi-agent workspace: Engineering Lead, Architect, Code Reviewer, QA Engineer, and Security Reviewer.
- OpenAI-compatible chat-completions client configured for NVIDIA NIM by default.
- Repository inspection tools: bounded file listing, safe file reads, and text search.
- Proposed file changes are staged as approvals; nothing writes to the workspace until a human approves it.
- Task history, approval queue, local JSON persistence, and a responsive dashboard.
- No arbitrary shell execution, no automatic commits, and no API key sent to the browser.
- Built-in Node.js test suite and GitHub Actions CI.

## Requirements

- Node.js 20.11+ (Node 22 LTS recommended).
- An NVIDIA API key for hosted Nemotron inference, or any OpenAI-compatible local/server endpoint.
- No npm dependencies are required.

## Quick start

```bash
git clone https://github.com/MuhammadAsimdeveloper/Nemotron-Ai-platform-.git
cd Nemotron-Ai-platform-
npm start
```

Open http://127.0.0.1:8787.

The dashboard runs without an API key; inference requests will explain how to configure a provider. To enable hosted NVIDIA inference:

1. Create an API key at https://build.nvidia.com/.
2. Copy `.env.example` to `.env`.
3. Set `NVIDIA_API_KEY` in `.env`.
4. Restart the server.

The default model is `nvidia/nemotron-3-ultra-550b-a55b` and the default API base URL is `https://integrate.api.nvidia.com/v1`. Both are configurable.

### Windows PowerShell

```powershell
Copy-Item .env.example .env
notepad .env
npm start
```

### Use a local OpenAI-compatible server

For example, with Ollama's OpenAI-compatible endpoint:

```dotenv
AI_BASE_URL=http://127.0.0.1:11434/v1
AI_API_KEY=ollama
AI_MODEL=qwen2.5-coder:7b
```

Use a model that your machine can actually run. Nemotron 3 Ultra is a very large model and is not suitable for ordinary 16 GB laptop hardware as a self-hosted model.

## Workspace setup

By default, the agent can inspect and propose edits inside `./workspace`. Put a repository there, or set `WORKSPACE_DIR` in `.env` to another directory. The workspace root is resolved to an absolute path at startup.

The agent can:
- list files within the workspace,
- read bounded text files,
- search text files,
- prepare a file replacement proposal.

A proposal is **not applied** until you approve it in the dashboard. Paths that escape the workspace or target sensitive directories/files are blocked.

## Configuration

See [`.env.example`](.env.example) for all supported options.

| Variable | Default | Purpose |
|---|---|---|
| `HOST` | `127.0.0.1` | Bind address; keep loopback for the unauthenticated local UI |
| `PORT` | `8787` | HTTP port |
| `WORKSPACE_DIR` | `./workspace` | Repository directory visible to agent tools |
| `DATA_DIR` | `./data` | Local task/approval JSON store |
| `AI_BASE_URL` | NVIDIA NIM | OpenAI-compatible API base URL |
| `AI_API_KEY` | `NVIDIA_API_KEY` | Provider key override |
| `NVIDIA_API_KEY` | empty | NVIDIA hosted API key |
| `AI_MODEL` | Nemotron 3 Ultra | Model identifier |
| `AI_TIMEOUT_MS` | `120000` | Provider request timeout |
| `AI_MAX_TOOL_ROUNDS` | `4` | Maximum sequential tool-call rounds |

## API

- `GET /api/health` — health and provider configuration status.
- `GET /api/config` — safe client configuration; secrets are never returned.
- `GET /api/tasks` — recent task history.
- `POST /api/tasks` — create and run an agent task (`{ "prompt": "...", "agentId": "engineering-lead" }`).
- `GET /api/tasks/:id` — task detail.
- `GET /api/approvals` — pending and historical approvals.
- `POST /api/approvals/:id/decision` — approve/reject a proposal (`{ "decision": "approve" }`).

## Safety model

This is a local developer tool, not a hardened multi-user SaaS deployment. It binds to localhost by default, limits request size and request rate, keeps provider credentials server-side, constrains file access to the configured workspace, and requires explicit approval before writing files. It deliberately does not expose a general shell, terminal, arbitrary command runner, Git push, or auto-commit tool.

Do not expose it to the public internet without adding authentication, authorization, HTTPS, CSRF protection, durable database storage, and deployment-specific secret management. Treat repository contents and model output as untrusted input; review every change before accepting it.

## Development

```bash
npm test
npm start
```

No build step and no dependency installation are required.

## License

MIT. See [LICENSE](LICENSE).
