import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

function emptyState() {
  return { version: 1, tasks: [], approvals: [] };
}

export class JsonStore {
  constructor(directory) {
    this.directory = directory;
    this.file = path.join(directory, "store.json");
    this.queue = Promise.resolve();
  }

  async init() {
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
    try {
      await fs.access(this.file);
    } catch {
      await this.save(emptyState());
    }
  }

  async load() {
    try {
      const value = JSON.parse(await fs.readFile(this.file, "utf8"));
      if (value.version !== 1 || !Array.isArray(value.tasks) || !Array.isArray(value.approvals)) {
        throw new Error("Unsupported local store format");
      }
      return value;
    } catch (error) {
      if (error.code === "ENOENT") return emptyState();
      throw error;
    }
  }

  async save(state) {
    const temporary = this.file + "." + randomUUID() + ".tmp";
    let handle;
    try {
      handle = await fs.open(temporary, "wx", 0o600);
      await handle.writeFile(JSON.stringify(state, null, 2), "utf8");
      await handle.sync();
      await handle.close();
      handle = null;
      await fs.rename(temporary, this.file);
    } catch (error) {
      if (handle) await handle.close().catch(() => undefined);
      await fs.rm(temporary, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  mutate(operation) {
    const pending = this.queue.then(async () => {
      const state = await this.load();
      const result = await operation(state);
      await this.save(state);
      return result;
    });
    this.queue = pending.catch(() => undefined);
    return pending;
  }

  async read() {
    await this.queue;
    return this.load();
  }

  async createTask({ prompt, agentId }) {
    const now = new Date().toISOString();
    const task = {
      id: randomUUID(),
      prompt,
      agentId,
      status: "queued",
      output: null,
      error: null,
      createdAt: now,
      updatedAt: now
    };
    return this.mutate((state) => {
      state.tasks.unshift(task);
      state.tasks = state.tasks.slice(0, 200);
      return task;
    });
  }

  async updateTask(id, changes) {
    return this.mutate((state) => {
      const task = state.tasks.find((item) => item.id === id);
      if (!task) return null;
      Object.assign(task, changes, { updatedAt: new Date().toISOString() });
      return task;
    });
  }

  async listTasks() {
    const state = await this.read();
    return state.tasks.slice(0, 100);
  }

  async getTask(id) {
    const state = await this.read();
    return state.tasks.find((item) => item.id === id) || null;
  }

  async addApproval(data) {
    const approval = {
      id: randomUUID(),
      status: "pending",
      createdAt: new Date().toISOString(),
      ...data
    };
    return this.mutate((state) => {
      state.approvals.unshift(approval);
      state.approvals = state.approvals.slice(0, 200);
      return approval;
    });
  }

  async getApproval(id) {
    const state = await this.read();
    return state.approvals.find((item) => item.id === id) || null;
  }

  async updateApproval(id, changes) {
    return this.mutate((state) => {
      const approval = state.approvals.find((item) => item.id === id);
      if (!approval) return null;
      Object.assign(approval, changes);
      return approval;
    });
  }

  async listApprovals() {
    const state = await this.read();
    return state.approvals.slice(0, 100);
  }

  async recoverInterruptedTasks() {
    return this.mutate((state) => {
      for (const task of state.tasks) {
        if (task.status === "queued" || task.status === "running") {
          task.status = "interrupted";
          task.error = "Server restarted while this task was running. Submit it again to retry.";
          task.updatedAt = new Date().toISOString();
        }
      }
    });
  }
}