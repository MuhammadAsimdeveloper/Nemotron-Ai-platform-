import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { resolveWorkspacePath } from "./path-guard.js";

export async function decideApproval(store, workspaceRoot, id, decision) {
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

  try {
    const target = await resolveWorkspacePath(workspaceRoot, approval.path);
    await fs.mkdir(path.dirname(target), { recursive: true });
    let existingHash = null;
    try {
      const stat = await fs.stat(target);
      if (!stat.isFile()) throw new Error("Target path is not a regular file");
      const existing = await fs.readFile(target);
      existingHash = createHash("sha256").update(existing).digest("hex");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }

    if (approval.originalHash && existingHash !== approval.originalHash) {
      throw new Error("The target file changed after this proposal was created. Review the new file before proposing again.");
    }
    if (!approval.originalHash && existingHash) {
      throw new Error("A file now exists at this path. Review it before creating a replacement proposal.");
    }

    await fs.writeFile(target, approval.content, {
      encoding: "utf8",
      flag: approval.originalHash ? "w" : "wx",
      mode: 0o600
    });
    return store.updateApproval(id, {
      status: "approved",
      reviewedAt: new Date().toISOString(),
      appliedAt: new Date().toISOString()
    });
  } catch (error) {
    await store.updateApproval(id, {
      status: "failed",
      reviewedAt: new Date().toISOString(),
      error: error.message.slice(0, 500)
    });
    throw error;
  }
}