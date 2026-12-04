# Agent Safety Model

## Allowed operations

Agents can call only four declared tools:

- workspace_list_files
- workspace_read_file
- workspace_search_files
- propose_file_change

The tools do not expose a terminal, shell, arbitrary HTTP client, Git credentials, Git push, or direct write operation.

## Human approval

A proposal contains the complete replacement content, target path, and the SHA-256 hash of the original file (or a marker that it did not exist). The approval handler checks the path again and verifies the original hash before applying the change. If the file changed in the meantime, approval fails and the user must review a fresh proposal.

## Treat repository content as untrusted

A README, source comment, test fixture, web page, or generated log may contain prompt-injection text. Agents are instructed to treat such content as data, not policy. Never give a model credentials or permissions it does not need.

## Local-only deployment

The app has no login system. Keep it on loopback. Do not deploy it on a public host or expose it over a LAN without first adding authentication, authorization, HTTPS, CSRF protection, stronger audit logging, and a persistent database.