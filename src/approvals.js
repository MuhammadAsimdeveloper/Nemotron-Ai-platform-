import fs from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { resolveWorkspacePath } from "./path-guard.js";

async function hashHandle(handle) {
  return createHash("sha256").update(await handle.readFile()).digest("hex");
}

async function decideApprovalLocked(store, workspaceRoot, id, decision) {
  const approval = await store.getApproval(id);
  if (!approval) throw Object.assign(new Error("Approval not found"), { statusCode: 404 });
  if (approval.status !== "pending") {
    throw Object.assign(new Error("This proposal has already been reviewed"), { statusCode: 409 });
  }

  if (decision === "reject") {
    return store.updateApproval(id, {
      status: "rejected",
      reviewedAt: new Date().toISOString()
    });
  }
  if (decision !== "approve") {
    throw Object.assign(new Error("Decision must be approve or reject"), { statusCode: 400 });
  }
  if (typeof approval.content !== "string" || approval.content.includes("\0")) {
    throw new Error("Approval content must be valid text without null bytes");
  }

  let handle;
  let temporaryPath = null;
  try {
    const target = await resolveWorkspacePath(workspaceRoot, approval.path);
    const parent = path.dirname(target);
    await fs.mkdir(parent, { recursive: true });

    // Re-resolve after creating missing parents so a newly-created symlink is rejected.
    if (path.dirname(approval.path) !== ".") {
      await resolveWorkspacePath(workspaceRoot, path.dirname(approval.path));
    }

    const noFollow = constants.O_NOFOLLOW || 0;
    if (approval.originalHash) {
      let originalMode = 0o600;
      handle = await fs.open(target, constants.O_RDONLY | noFollow);
      try {
        const stat = await handle.stat();
        if (!stat.isFile()) throw new Error("Target path is not a regular file");
        if (await hashHandle(handle) !== approval.originalHash) {
          throw new Error("The target file changed after this proposal was created. Review the new file before proposing again.");
        }
        originalMode = stat.mode & 0o777;
      } finally {
        await handle.close();
        handle = null;
      }

      // Write a complete sibling file and atomically rename it over the destination.
      // This avoids leaving an existing source file truncated if the process crashes mid-write.
      temporaryPath = path.join(parent, ".nemotron-" + randomUUID() + ".tmp");
      handle = await fs.open(
        temporaryPath,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | noFollow,
        originalMode
      );
      await handle.writeFile(approval.content, "utf8");
      await handle.sync();
      await handle.close();
      handle = null;

      // Re-check the original immediately before replacement to catch concurrent edits.
      handle = await fs.open(target, constants.O_RDONLY | noFollow);
      const latestStat = await handle.stat();
      if (!latestStat.isFile() || await hashHandle(handle) !== approval.originalHash) {
        throw new Error("The target file changed while this proposal was being applied. Review the new file before proposing again.");
      }
      await handle.close();
      handle = null;

      if (path.dirname(approval.path) !== ".") {
        await resolveWorkspacePath(workspaceRoot, path.dirname(approval.path));
      }
      await fs.rename(temporaryPath, target);
      temporaryPath = null;
    } else {
      // Exclusive creation prevents overwriting a file or symlink created since review.
      handle = await fs.open(
        target,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | noFollow,
        0o600
      );
      await handle.writeFile(approval.content, "utf8");
      await handle.sync();
      await handle.close();
      handle = null;
    }

    return store.updateApproval(id, {
      status: "approved",
      reviewedAt: new Date().toISOString(),
      appliedAt: new Date().toISOString()
    });
  } catch (error) {
    if (handle) await handle.close().catch(() => undefined);
    await store.updateApproval(id, {
      status: "failed",
      reviewedAt: new Date().toISOString(),
      error: error.message.slice(0, 500)
    });
    throw error;
  } finally {
    if (temporaryPath) await fs.rm(temporaryPath, { force: true }).catch(() => undefined);
  }
}

// Serialize review decisions so simultaneous approve/reject requests cannot disagree
// about whether a file was applied.
let approvalQueue = Promise.resolve();

export function decideApproval(store, workspaceRoot, id, decision) {
  const result = approvalQueue.then(() => decideApprovalLocked(store, workspaceRoot, id, decision));
  approvalQueue = result.catch(() => undefined);
  return result;
}
