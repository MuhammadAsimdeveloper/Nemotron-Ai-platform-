import fs from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { resolveWorkspacePath } from "./path-guard.js";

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

  let handle;
  try {
    const target = await resolveWorkspacePath(workspaceRoot, approval.path);
    await fs.mkdir(path.dirname(target), { recursive: true });

    // Re-resolve after creating missing parents so a new symlink is not trusted.
    if (path.dirname(approval.path) !== ".") {
      await resolveWorkspacePath(workspaceRoot, path.dirname(approval.path));
    }

    const noFollow = constants.O_NOFOLLOW || 0;
    if (approval.originalHash) {
      handle = await fs.open(target, constants.O_RDWR | noFollow);
      const stat = await handle.stat();
      if (!stat.isFile()) throw new Error("Target path is not a regular file");
      const existingHash = createHash("sha256").update(await handle.readFile()).digest("hex");
      if (existingHash !== approval.originalHash) {
        throw new Error("The target file changed after this proposal was created. Review the new file before proposing again.");
      }
      const content = Buffer.from(approval.content, "utf8");
      await handle.truncate(0);
      await handle.write(content, 0, content.length, 0);
      await handle.truncate(content.length);
      await handle.sync();
    } else {
      // Exclusive creation prevents overwriting a file or symlink created since review.
      handle = await fs.open(target, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | noFollow, 0o600);
      await handle.writeFile(approval.content, "utf8");
      await handle.sync();
    }

    await handle.close();
    handle = null;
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
