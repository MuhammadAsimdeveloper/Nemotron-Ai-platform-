# Nemotron AI Platform

A local-first AI engineering workbench powered by NVIDIA Nemotron through OpenRouter, NVIDIA NIM, or another OpenAI-compatible inference endpoint.

> **Free-first:** the application has no paid runtime dependencies and does not require a database, Docker, or a hosted backend. The default OpenRouter model is the free Nemotron 3 Ultra variant. Free model access is rate limited and provider availability can change; it is not unlimited inference.

## What is included

- Five specialist agents: Engineering Lead, Architect, Code Reviewer, QA Engineer, and Security Reviewer.
- OpenAI-compatible provider adapter for OpenRouter, NVIDIA NIM, and local inference endpoints.
- Bounded workspace file listing, safe reads, and source-text search.
- Full file replacement proposals with explicit human approval and stale-file checks.
- Local task history, a sequential queue capped at four pending/running tasks, approval queue, and responsive dashboard.
- Configurable output-token limits per request, per-task tool-call limits, and a 4 MB provider-response limit.
- No runtime npm dependencies, shell access, automatic commits, or browser-visible provider secrets.
- Node.js test suite and GitHub Actions CI workflow.

## Requirements

- Node.js 20.11 or newer (Node.js 22 LTS recommended).
- A provider key for hosted inference, or a compatible local inference server.
- No npm install step is required.

## Start on Windows

Open PowerShell in the cloned repository:

    npm.cmd run setup:windows
    notepad .env
    npm.cmd start

The setup script creates .env from openrouter.env.example (the dedicated OpenRouter template), plus workspace and data folders; it checks the Node version, runs syntax checks, and executes tests. Replace PASTE_YOUR_OPENROUTER_API_KEY_HERE in .env with your key before submitting agent tasks. The generated .env is ignored by Git and must never be committed. Then open:

    http://127.0.0.1:8787

After adding the key and restarting the server, open the dashboard and select **Test API connection** on the AI Provider card. The check makes a small live request and verifies that the model can return a function call—the capability used by the agent tools. A detected key alone does not prove that the key, model access, quota, or tool calling is valid.

The dashboard can load without a provider key, but AI tasks will not run until a provider is configured.

## Enable Nemotron through OpenRouter (recommended)

1. Create an account at https://openrouter.ai/.
2. Create an API key at https://openrouter.ai/settings/keys.
3. Run npm.cmd run setup:windows, which creates your local .env from openrouter.env.example.
4. Paste your key into OPENROUTER_API_KEY in .env. Keep the default endpoint and model already filled in.
5. Restart the server, then select **Test API connection** in the dashboard.

Default endpoint: https://openrouter.ai/api/v1/chat/completions

Default model: nvidia/nemotron-3-ultra-550b-a55b:free

The free model variant supports function calling. OpenRouter's current free-tier limits are 20 requests per minute and 50 requests per day; these limits can change. A single agent task can use several model requests, so use the task queue thoughtfully.

### Use direct NVIDIA NIM or another provider

Direct NVIDIA NIM remains supported where your account has access. Set NVIDIA_API_KEY, change AI_BASE_URL to https://integrate.api.nvidia.com/v1, and set AI_MODEL to nvidia/nemotron-3-ultra-550b-a55b. For other OpenAI-compatible providers, set AI_BASE_URL, AI_MODEL, and AI_API_KEY as required.

OpenRouter uses the standard OpenAI-compatible chat-completions API. Medium-effort reasoning is enabled by default. Set AI_REASONING_EFFORT to none or high to change it.

## Use a local model

For example, to connect an Ollama OpenAI-compatible endpoint, configure .env:

    AI_BASE_URL=http://127.0.0.1:11434/v1
    AI_API_KEY=ollama
    AI_MODEL=qwen2.5-coder:7b

Use a model already available in your local Ollama installation. Local inference has no API usage fee, but requires sufficient memory and compute. Nemotron 3 Ultra is a very large model and is not suitable for ordinary laptop hardware.

## Connect a repository as the agent workspace

The agents inspect the folder set by WORKSPACE_DIR (default: ./workspace). Clone or copy the project you want inspected into that folder:

    git clone https://github.com/your-user/your-project.git workspace

Keep the platform's source repository separate from the project being inspected. The agents can list files, read bounded UTF-8 text files, search source text, and propose complete file replacements. Sensitive paths, environment files, symlinks, and paths outside the workspace are blocked.

Every write requires approval in the dashboard. Approval decisions are serialized; existing files are replaced through a temporary sibling file and an atomic rename after re-checking the original hash. New files use exclusive creation. The platform does not run terminal commands, execute tests on your behalf, push commits, or auto-commit changes. After approving a file replacement, review and test it in your own development environment.

## Configuration

See .env.example for every available setting.

| Variable | Default | Purpose |
|---|---|---|
| HOST | 127.0.0.1 | Local bind address; keep loopback without authentication |
| PORT | 8787 | HTTP port |
| WORKSPACE_DIR | ./workspace | Project folder available to agent tools |
| DATA_DIR | ./data | Local task and approval store |
| AI_BASE_URL | OpenRouter | OpenAI-compatible API base URL |
| OPENROUTER_API_KEY | empty | Recommended hosted provider key |
| NVIDIA_API_KEY | empty | Direct NVIDIA NIM key, where available |
| AI_API_KEY | empty | Generic provider key; takes precedence |
| AI_MODEL | Nemotron 3 Ultra | Model identifier |
| AI_TIMEOUT_MS | 120000 | Provider request timeout |
| AI_REASONING_EFFORT | medium | none, medium, or high |
| AI_MAX_TOKENS | 8192 | Maximum generated tokens per model request; not a guaranteed monetary spend cap |
| AI_MAX_TOOL_ROUNDS | 4 | Maximum model/tool turns per task |
| AI_MAX_TOOL_CALLS | 12 | Maximum tool executions per task |
| AI_ALLOW_NO_KEY | false | Enable only for local endpoints that do not require a key |

Remote provider URLs must use HTTPS. Plain HTTP is permitted only for loopback endpoints such as local Ollama. When OPENROUTER_API_KEY is present, the app automatically switches legacy NVIDIA default endpoint/model settings to OpenRouter, so existing .env files only need the new key added.

## API

- GET /api/health — health and provider configuration status.
- GET /api/config — safe client configuration; secrets are never returned.
- POST /api/provider/test — verifies a live response and function calling without exposing the provider key.
- GET /api/tasks — recent task history.
- POST /api/tasks — create a task with prompt and agentId.
- GET /api/tasks/:id — task detail.
- GET /api/approvals — pending and historical approvals.
- POST /api/approvals/:id/decision — approve or reject a proposal.

## Safety and deployment limits

This is a local developer tool for one trusted user, not a multi-user SaaS deployment. It binds to loopback by default, constrains workspace file access, limits request size and task rate, keeps provider credentials server-side, and requires explicit approval before writing files.

Do not expose it to the public internet or a LAN without authentication, authorization, HTTPS, CSRF protection, durable database storage, and deployment-specific secret management. Treat repository content and model output as untrusted input. Review every proposed change before applying it.

Tasks are processed sequentially in the local process. The JSON store keeps recent tasks and approvals; tasks still queued or running when the server stops are marked interrupted on next startup and are not automatically repeated.

## Development

    npm run check
    npm test
    npm start

On Windows PowerShell, use `npm.cmd` in place of `npm` if the local execution policy blocks `npm.ps1`.

No build step or dependency installation is required.

## License

MIT. See LICENSE.
