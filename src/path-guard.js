import fs from "node:fs/promises";
import path from "node:path";

const BLOCKED_SEGMENTS = new Set([
  ".git", "node_modules", ".ssh", ".aws", ".azure", ".config",
  ".next", ".cache"
]);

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
  if (segments.some((part) => BLOCKED_SEGMENTS.has(part.toLowerCase()))) {
    throw new Error("This path is excluded from agent access");
  }

  const basename = segments.at(-1).toLowerCase();
  if (basename === ".env" || basename.startsWith(".env.") ||
      basename.endsWith(".pem") || basename.endsWith(".key")) {
    throw new Error("Sensitive files are excluded from agent access");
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
      if (info.isSymbolicLink()) throw new Error("Symbolic links are not allowed in workspace paths");
    } catch (error) {
      if (error.code === "ENOENT") break;
      throw error;
    }
  }
  return target;
}