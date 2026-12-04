# Nemotron AI Platform

A local-first AI engineering workbench powered by NVIDIA Nemotron or any OpenAI-compatible inference endpoint.

> **Free-first:** the app has no paid runtime dependencies. NVIDIA provides a hosted prototype endpoint where free access is available, but provider quotas, access, and limits can change. This is not an unlimited or guaranteed-free inference service.

## Included

- Five specialist agents: Engineering Lead, Architect, Code Reviewer, QA Engineer, and Security Reviewer.
- OpenAI-compatible inference adapter configured for NVIDIA NIM and Nemotron 3 Ultra by default.
- Workspace tools for bounded file listing, safe reads, and source-text search.
- Complete file replacement proposals with a human approval gate and stale-file hash check.
- Local task history, approval queue, responsive browser dashboard, and JSON persistence.
- No runtime npm dependencies, shell access, automatic commits, or secret exposure to the browser.
- Built-in Node.js tests and GitHub Actions CI.

## Requirements

- Node.js 20.11+ (Node.js 22 LTS recommended).
- An NVIDIA API key for hosted Nemotron inference, or any OpenAI-compatible local/server endpoint.
- No npm install step is needed.

## Start on Windows

Clone this repository, open PowerShell in its folder, then run:

\`\`\`powershell
npm run setup:windows
npm start
\`\`\`

Or run the setup script directly:

\`\`\`powershell
Copy-Item .env.example .env
notepad .env
npm test
npm start
\`\`\`

Open http://127.0.0.1:8787.

The dashboard works without a provider key, but agent inference will remain unavailable until a provider is configured.

## Enable hosted Nemotron

1. Create an API key at https://build.nvidia.com/.
2. Copy .env.example to .env.
3. Set NVIDIA_API_KEY in .env.
4. Restart the server.

The default model is nvidia/nemotron-3-ultra-550b-a55b and the default base URL is https://integrate.api.nvidia.com/v1. NVIDIA's hosted API uses the OpenAI-compatible POST /v1/chat/completions endpoint. The app enables Nemotron thinking mode by default.

## Use a local model endpoint

For example, to connect an Ollama OpenAI-compatible endpoint, put these values in .env:

\`\`\`dotenv
AI_BASE_URL=http://127.0.0.1:11434/v1
AI_API_KEY=ollama
AI_MODEL=qwen2.5-coder:7b
\`\`\`

Use a model that your machine can run. Nemotron 3 Ultra is a 550-billion-parameter-class model and is not suitable for self-hosting on an ordinary 16 GB laptop.

## Connect a code repository as the agent workspace

The agent works in the folder configured by WORKSPACE_DIR (default: ./workspace). Clone or copy the repository you want it to inspect into that folder. For example, from the platform root:

\`\`\`powershell
git clone https://github.com/your-user/your-project.git workspace
\`\`\`

If you prefer another path, set WORKSPACE_DIR in .env to that absolute or relative path, then restart the app. Keep the platform's own source repository separate from the code workspace you want the agents to modify.

The agents can list files, read bounded UTF-8 text files, search source text, and propose complete file replacements. Sensitive files, environment files, symlinks, and paths outside the workspace are blocked. Every write requires approval in the dashboard.

## Configuration

See .env.example for settings.

| Variable | Default | Purpose |
|---|---|---|
| HOST | 127.0.0.1 | Bind address; keep loopback for the unauthenticated local UI |
| PORT | 8787 | HTTP port |
| WORKSPACE_DIR | ./workspace | Repository folder visible to agent tools |
| DATA_DIR | ./data | Local task and approval store |
| AI_BASE_URL | NVIDIA NIM | OpenAI-compatible API base URL |
| AI_API_KEY | NVIDIA_API_KEY | Provider key override |
| NVIDIA_API_KEY | empty | NVIDIA hosted API key |
| AI_MODEL | Nemotron 3 Ultra | Model identifier |
| AI_TIMEOUT_MS | 120000 | Provider request timeout |
| AI_MAX_TOOL_ROUNDS | 4 | Maximum sequential tool-call rounds |

## API

- GET /api/health — health and provider configuration status.
- GET /api/config — safe client configuration; secrets are never returned.
- GET /api/tasks — recent task history.
- POST /api/tasks — create a task: { "prompt": "...", "agentId": "engineering-lead" }.
- GET /api/tasks/:id — task detail.
- GET /api/approvals — pending and historical approvals.
- POST /api/approvals/:id/decision — approve or reject a proposal.

## Safety model

This is a local developer tool for one trusted user, not a hardened multi-user SaaS deployment. It binds to localhost by default, limits request size and rate, keeps provider credentials server-side, constrains file access to the configured workspace, and requires explicit approval before writing files. It deliberately does not expose a general shell, arbitrary command runner, Git push, or auto-commit tool.

Do not expose it to the public internet without adding authentication, authorization, HTTPS, CSRF protection, durable database storage, and deployment-specific secret management. Treat repository contents and model output as untrusted input; review every change before accepting it.

## Development

\`\`\`bash
npm run check
npm test
npm start
\`\`\`

No build step or dependency installation is required.

## License

MIT. See LICENSE.