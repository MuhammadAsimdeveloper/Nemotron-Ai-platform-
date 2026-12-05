# Security Policy

## Scope

Nemotron AI Platform is a local-first developer tool. The default server binds to 127.0.0.1, and its tools are intentionally limited to bounded workspace inspection and human-approved file replacements.

## Reporting a vulnerability

Do not publish exploit details in a public issue. Use GitHub's private vulnerability reporting feature for this repository, if enabled, or contact the repository maintainer privately.

Please include the affected version, impact, reproduction steps, and any relevant logs with secrets removed.

## Security boundaries

- Keep the service bound to localhost unless authentication and HTTPS have been added.
- Never commit .env or provider keys.
- Tool access is restricted to the configured workspace; sensitive files, credential paths, symlinks, Windows alternate data streams, and reserved device names are excluded.
- File writes require human approval and a stale-file hash check. Existing files are replaced atomically after a second hash check; new files are exclusively created.
- The application does not expose arbitrary shell execution or Git push functionality.
- Repository text and model outputs are untrusted. Review every proposed change.

This policy is not a claim that the application is production-hardened or suitable for exposure as a public multi-user service.