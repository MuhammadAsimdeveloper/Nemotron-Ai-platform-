# Contributing

Thanks for helping improve Nemotron AI Platform.

## Local development

- Node.js 20.11+ is required; Node.js 22 LTS is recommended.
- The project has no npm runtime dependencies.
- Copy .env.example to .env and configure an OpenAI-compatible endpoint only when testing live inference.

Run the checks with npm run check and npm test.

## Pull request expectations

- Keep changes focused and explain the user-facing behavior.
- Add tests for new behavior and regressions.
- Do not add arbitrary shell execution, credential access, or automatic file writes.
- Keep provider credentials server-side and never include secrets in tests or fixtures.
- Document configuration changes in .env.example and README.md.
- Review generated code and model output as untrusted input.

## Code style

Use modern JavaScript modules, Node.js built-ins where practical, descriptive names, and explicit error handling. Avoid adding dependencies without a clear need.