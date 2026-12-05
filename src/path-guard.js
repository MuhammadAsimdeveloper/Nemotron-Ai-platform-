import fs from "node:fs/promises";
import path from "node:path";

const BLOCKED_SEGMENTS = new Set([
  ".git", "node_modules", ".ssh", ".aws", ".azure", ".config",
  ".next", ".cache", ".npm", ".vscode-server", ".docker", ".kube", ".terraform", ".gnupg", "secrets", "credentials"
]);
const WINDOWS_RESERVED_NAMES = new Set([
  "CON", "PRN", "AUX", "NUL",
  ...Array.from({ length: 9 }, (_, index) => "COM" + (index + 1)),
  ...Array.from({ length: 9 }, (_, index) => "LPT" + (index + 1))
]);

function isSensitiveName(name) {
  const value = name.toLowerCase();
  return value === ".env" ||
    value.startsWith(".env.") ||
    value === ".npmrc" ||
    value === ".pypirc" ||
    value === ".git-credentials" ||
    value === ".gitconfig" ||
    value === ".envrc" ||
    value === ".netrc" ||
    value === ".pgpass" ||
    value === "authorized_keys" ||
    value === "known_hosts" ||
    value === "credentials" ||
    value.startsWith("credential-") ||
    value.startsWith("credentials-") ||
    /^.*(?:^|[._-])secret(?:[._-]|$).*$/.test(value) ||
    value === "id_rsa" ||
    value === "id_ecdsa" ||
    value === "id_ed25519" ||
    value === "id_ed25519_sk" ||
    value === "id_ed25519_sk_rk" ||
    value === "credentials.json" ||
    value === "secrets.json" ||
    value === "token.json" ||
    /^service-account.*\.json$/.test(value) ||
    /^firebase-adminsdk.*\.json$/.test(value) ||
    [".pem", ".key", ".p8", ".p12", ".pfx", ".jks", ".keystore"].some((suffix) => value.endsWith(suffix));
}

export function isBlockedWorkspaceSegment(name) {
  const value = String(name || "").toLowerCase();
  return BLOCKED_SEGMENTS.has(value) || isSensitiveName(value);
}

function validateSegment(segment) {
  if (/[<>:"|?*\u0000-\u001f]/.test(segment)) {
    throw new Error("Path contains characters that are unsafe or reserved on Windows");
  }
  if (/[. ]$/.test(segment)) {
    throw new Error("Path segments cannot end with a dot or space");
  }
  const basename = segment.split(".")[0].toUpperCase();
  if (WINDOWS_RESERVED_NAMES.has(basename)) {
    throw new Error("Windows reserved device names are not allowed in workspace paths");
  }
}

export function isInsidePath(root, target) {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith(".." + path.sep) && relative !== ".." && !path.isAbsolute(relative));
}

export async function resolveWorkspacePath(root, input) {
  if (typeof input !== "string" || input.length < 1 || input.length > 240) {
    throw new Error("A relative workspace path between 1 and 240 characters is required");
  }
  if (input.includes("\0")) throw new Error("Invalid path");
  const normalized = input.replace(/\\/g, "/");
  if (normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
    throw new Error("Absolute paths are not allowed");
  }

  const segments = normalized.split("/");
  if (segments.some((part) => !part || part === "." || part === "..")) {
    throw new Error("Path traversal or empty path segments are not allowed");
  }
  for (const segment of segments) {
    validateSegment(segment);
    if (isBlockedWorkspaceSegment(segment)) {
      throw new Error("Sensitive or excluded paths are not available to agent tools");
    }
  }

  const absoluteRoot = await fs.realpath(root);
  const target = path.resolve(absoluteRoot, ...segments);
  if (!isInsidePath(absoluteRoot, target) || target === absoluteRoot) {
    throw new Error("Path must stay inside the configured workspace");
  }

  let current = absoluteRoot;
  for (const segment of segments) {
    current = path.join(current, segment);
    try {
      const info = await fs.lstat(current);
      if (info.isSymbolicLink()) {
        throw new Error("Symbolic links are not allowed in workspace paths");
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return target;
}
