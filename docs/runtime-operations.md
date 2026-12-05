# Runtime operations

## Free-first inference

The platform has no paid npm runtime dependencies. The NVIDIA Nemotron hosted prototype endpoint is available from NVIDIA's model catalog when access is enabled for the account, but quotas, model access, and free-tier availability are controlled by NVIDIA and can change. The application itself does not guarantee unlimited free inference.

For local inference, configure an OpenAI-compatible loopback endpoint such as Ollama. The configured machine must have enough RAM/VRAM for the selected local model. Nemotron 3 Ultra is not intended for ordinary laptop hardware.

The client sends `stream: false` because it parses complete JSON responses rather than server-sent events. NVIDIA may return HTTP 202 when an invocation is still pending. This local client currently reports that condition as an explicit error rather than silently treating an empty pending response as a completed chat result. Retry with a smaller task or use an endpoint that completes synchronously.

## Request guardrails

- Tasks are processed sequentially in the local process to avoid bursts against provider quotas.
- AI_MAX_TOOL_ROUNDS limits model/tool orchestration turns.
- AI_MAX_TOOL_CALLS limits actual tool executions per task.
- AI_MAX_TOKENS caps each model response.
- AI_REASONING_EFFORT accepts none, medium, or high. Medium is the default for a balanced coding workflow.
- Remote provider endpoints must use HTTPS. Plain HTTP is accepted only for loopback inference servers.
- AI_ALLOW_NO_KEY=true is rejected for remote endpoints; unauthenticated inference is restricted to loopback URLs.
- Provider configuration indicates that a key is present, not that the key or model has been successfully tested.

These settings are local configuration, not a billing cap enforced by NVIDIA. Check provider usage and quotas in the provider console.

## Restart behavior

The local JSON store persists recent tasks and approval proposals. Tasks still queued or running when the server stops are marked interrupted on the next start. They are not silently re-run.
