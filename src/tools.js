import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { resolveWorkspacePath, isBlockedWorkspaceSegment } from "./path-guard.js";

const IGNORED = new Set([".git", "node_modules", ".next", ".cache", "dist", "coverage"]);
const MAX_READ_BYTES = 128 * 1024;
const MAX_PROPOSAL_BYTES = 64 * 1024;

async function collectFiles(root, startDirectory = "", limit = 160) {
  const start = startDirectory
    ? await resolveWorkspacePath(root, startDirectory)
    : await fs.realpath(root);
  const files = [];

  async function walk(directory, relative, depth) {
    if (files.length >= limit || depth > 5) return;
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (files.length >= limit) break;
      if (isBlockedWorkspaceSegment(entry.name) || IGNORED.has(entry.name.toLowerCase())) continue;
      if (entry.isSymbolicLink()) continue;
      const childRelative = relative ? relative + "/" + entry.name : entry.name;
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await walk(absolute, childRelative, depth + 1);
      } else if (entry.isFile()) {
        files.push(childRelative);
      }
    }
  }

  await walk(start, startDirectory, 0);
  return files;
}

async function listFiles(root, args) {
  const directory = typeof args.directory === "string" ? args.directory : "";
  if (directory) await resolveWorkspacePath(root, directory);
  const files = await collectFiles(root, directory, 160);
  return { directory: directory || ".", files, truncated: files.length >= 160 };
}

async function readFile(root, args) {
  const filePath = await resolveWorkspacePath(root, args.path);
  const handle = await fs.open(filePath, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new Error("The requested path is not a regular file");
    if (info.size > MAX_READ_BYTES) throw new Error("File exceeds the 128 KB inspection limit");
    const content = await handle.readFile("utf8");
    if (content.includes("\0")) throw new Error("Binary files are not supported");
    return { path: args.path, content: content.slice(0, 18000), truncated: content.length > 18000 };
  } finally {
    await handle.close();
  }
}

async function searchFiles(root, args) {
  const query = String(args.query || "");
  if (!query.trim() || query.length > 120) throw new Error("Search query must be between 1 and 120 characters");
  const files = await collectFiles(root, typeof args.directory === "string" ? args.directory : "", 160);
  const matches = [];
  for (const relative of files) {
    if (matches.length >= 40) break;
    try {
      const absolute = await resolveWorkspacePath(root, relative);
      const handle = await fs.open(absolute, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      let content;
      try {
        const info = await handle.stat();
        if (!info.isFile() || info.size > MAX_READ_BYTES) continue;
        content = await handle.readFile("utf8");
      } finally {
        await handle.close();
      }
      if (content.includes("\0")) continue;
      const lines = content.split(/\r?\n/);
      lines.forEach((line, index) => {
        if (matches.length < 40 && line.toLowerCase().includes(query.toLowerCase())) {
          matches.push({ path: relative, line: index + 1, text: line.slice(0, 400) });
        }
      });
    } catch {
      // A file that disappears or becomes unreadable during a scan is skipped.
    }
  }
  return { query, matches, truncated: matches.length >= 40 };
}

async function proposeFileChange(root, store, args, taskId) {
  if (typeof args.path !== "string" || typeof args.content !== "string") {
    throw new Error("A relative path and complete replacement content are required");
  }
  if (args.content.includes("\0")) throw new Error("Binary file proposals are not supported");
  if (Buffer.byteLength(args.content, "utf8") > MAX_PROPOSAL_BYTES) {
    throw new Error("Proposed file content exceeds the 64 KB limit");
  }
  const target = await resolveWorkspacePath(root, args.path);
  let originalHash = null;
  try {
    const handle = await fs.open(target, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw new Error("Only regular files can be replaced");
      if (info.size > MAX_READ_BYTES) throw new Error("Existing file exceeds the proposal inspection limit");
      const previous = await handle.readFile();
      originalHash = createHash("sha256").update(previous).digest("hex");
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  const approval = await store.addApproval({
    taskId,
    path: args.path,
    summary: String(args.summary || "Proposed file change").slice(0, 240),
    content: args.content,
    originalHash,
    contentHash: createHash("sha256").update(args.content).digest("hex")
  });
  return {
    approvalId: approval.id,
    status: approval.status,
    path: approval.path,
    message: "Change saved for human review. It has not been applied."
  };
}

export function toolDefinitions() {
  return [
    {
      type: "function",
      function: {
        name: "workspace_list_files",
        description: "List a bounded set of files in the configured workspace. Do not infer files that are not returned.",
        parameters: {
          type: "object",
          properties: { directory: { type: "string", description: "Optional relative directory, such as src" } },
          additionalProperties: false
        }
      }
    },
    {
      type: "function",
      function: {
        name: "workspace_read_file",
        description: "Read one bounded UTF-8 text file in the workspace. Sensitive files and symlinks are blocked.",
        parameters: {
          type: "object",
          properties: { path: { type: "string", description: "Relative file path" } },
          required: ["path"],
          additionalProperties: false
        }
      }
    },
    {
      type: "function",
      function: {
        name: "workspace_search_files",
        description: "Search text content in a bounded set of workspace files.",
        parameters: {
          type: "object",
          properties: {
            query: { type: "string" },
            directory: { type: "string" }
          },
          required: ["query"],
          additionalProperties: false
        }
      }
    },
    {
      type: "function",
      function: {
        name: "propose_file_change",
        description: "Create a complete file replacement proposal for human approval. This never writes the file immediately.",
        parameters: {
          type: "object",
          properties: {
            path: { type: "string" },
            summary: { type: "string" },
            content: { type: "string", description: "Complete new file contents, not a diff" }
          },
          required: ["path", "summary", "content"],
          additionalProperties: false
        }
      }
    }
  ];
}

export function createToolExecutor({ workspaceRoot, store, taskId }) {
  return async function executeTool(name, args) {
    switch (name) {
      case "workspace_list_files":
        return listFiles(workspaceRoot, args);
      case "workspace_read_file":
        return readFile(workspaceRoot, args);
      case "workspace_search_files":
        return searchFiles(workspaceRoot, args);
      case "propose_file_change":
        return proposeFileChange(workspaceRoot, store, args, taskId);
      default:
        throw new Error("Tool is not available");
    }
  };
}