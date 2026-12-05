# Agent Safety Model

## Allowed operations

Agents can call only four declared tools:

- workspace_list_files
- workspace_read_file
- workspace_search_files
- propose_file_change

The tools do not expose a terminal, shell, arbitrary HTTP client, Git credentials, Git push, or direct write operation.

## Human approval

A proposal contains the complete replacement content, target path, and the SHA-256 hash of the original file (or a marker that it did not exist). The approval handler checks the path again and verifies the original hash before applying the change. Existing files are written to a unique sibling temporary file, synced, re-checked, and atomically renamed into place; new files are created exclusively so a file created after proposal time cannot be overwritten. Approval/rejection decisions are serialized within the single server process. If the file changed in the meantime, approval fails and the user must review a fresh proposal.

## Workspace path restrictions

The path guard rejects Windows alternate data streams, reserved device names, and trailing-dot/space segments. Workspace listings skip common credential directories and files such as environment files, Git credentials, cloud configuration folders, private-key files, and common service-account tokens. These filters reduce accidental disclosure but are not a substitute for keeping secrets outside the agent workspace.

## Treat repository content as untrusted

A README, source comment, test fixture, web page, or generated log may contain prompt-injection text. Agents are instructed to treat such content as data, not policy. Never give a model credentials or permissions it does not need.

## Local-only deployment

The app has no login system. Keep it on loopback. The API rejects non-loopback hosts, mismatched origins, non-JSON task submissions, and submissions when no provider is configured. A bounded sequential queue limits the process to four pending/running tasks. Do not deploy it on a public host or expose it over a LAN without first adding authentication, authorization, HTTPS, CSRF protection, stronger audit logging, and a persistent database.