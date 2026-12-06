const $ = (selector) => document.querySelector(selector);
const state = { tasks: [], approvals: [], agents: [], config: null, currentView: "overview" };

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "content-type": "application/json", ...(options.headers || {}) }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Request failed");
  return body;
}

function notify(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.setTimeout(() => toast.classList.remove("show"), 3200);
}

function setView(view) {
  state.currentView = view;
  document.querySelectorAll(".view").forEach((section) => {
    section.classList.toggle("active", section.id === "view-" + view);
  });
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === view);
  });
  const titles = { overview: "Overview", "new-task": "New task", approvals: "Approvals" };
  $("#page-title").textContent = titles[view] || "Workspace";
  if (view === "approvals") renderApprovals();
}

function statusPill(status) {
  return node("span", "status " + String(status || "queued"), status || "queued");
}

function renderTasks() {
  const container = $("#recent-tasks");
  container.replaceChildren();
  const tasks = state.tasks.slice(0, 7);
  if (!tasks.length) {
    container.append(node("div", "empty-state", "No tasks yet. Create your first task to start the agent team."));
    return;
  }
  for (const task of tasks) {
    const row = node("article", "task-row");
    const main = node("div", "task-main");
    main.append(node("div", "task-name", task.prompt));
    const agent = state.agents.find((item) => item.id === task.agentId);
    main.append(node("div", "task-meta", (agent?.name || task.agentId) + " · " + new Date(task.createdAt).toLocaleString()));
    if (task.output || task.error) {
      const detail = node("pre", "task-detail", task.output || task.error);
      const disclosure = node("details");
      const summary = node("summary", "", task.output ? "View agent response" : "View error");
      disclosure.append(summary, detail);
      main.append(disclosure);
    }
    const right = node("div", "task-right");
    right.append(statusPill(task.status));
    row.append(main, right);
    container.append(row);
  }
}

function renderAgents() {
  const container = $("#agent-cards");
  const select = $("#agent-select");
  const selectedAgent = select.value;
  container.replaceChildren();
  select.replaceChildren();
  for (const agent of state.agents) {
    const card = node("article", "agent-card");
    card.append(node("div", "agent-glyph", agent.name.slice(0, 1)));
    card.append(node("strong", "", agent.name));
    card.append(node("p", "", agent.description));
    container.append(card);

    const option = node("option", "", agent.name);
    option.value = agent.id;
    select.append(option);
  }
  if (state.agents.some((agent) => agent.id === selectedAgent)) {
    select.value = selectedAgent;
  }
  updateAgentDescription();
}

function updateAgentDescription() {
  const agent = state.agents.find((item) => item.id === $("#agent-select").value);
  $("#agent-description").textContent = agent ? agent.description : "Select a specialist to see its focus.";
}

function renderApprovals() {
  const container = $("#approval-list");
  container.replaceChildren();
  const visible = state.approvals;
  if (!visible.length) {
    container.append(node("div", "empty-state", "No proposed changes. When an agent drafts a file replacement, it will appear here for review."));
    return;
  }
  for (const approval of visible) {
    const card = node("article", "approval-card");
    const head = node("div", "approval-head");
    const info = node("div");
    info.append(node("div", "approval-path", approval.path));
    info.append(node("div", "approval-summary", approval.summary + " · " + new Date(approval.createdAt).toLocaleString()));
    head.append(info, statusPill(approval.status));
    card.append(head);
    const disclosure = node("details", "approval-content");
    const summary = node("summary", "", "Review complete proposed content");
    const preview = node("pre", "", approval.content || approval.error || "No content available");
    disclosure.append(summary, preview);
    card.append(disclosure);

    if (approval.status === "pending") {
      const actions = node("div", "approval-actions");
      const approve = node("button", "button button-approve", "Approve and apply");
      approve.type = "button";
      approve.addEventListener("click", () => decide(approval.id, "approve", approve));
      const reject = node("button", "button button-reject", "Reject");
      reject.type = "button";
      reject.addEventListener("click", () => decide(approval.id, "reject", reject));
      actions.append(approve, reject);
      card.append(actions);
    } else if (approval.error) {
      card.append(node("div", "task-meta", "Could not apply: " + approval.error));
    }
    container.append(card);
  }
}

async function decide(id, decision, button) {
  button.disabled = true;
  try {
    await api("/api/approvals/" + id + "/decision", {
      method: "POST",
      body: JSON.stringify({ decision })
    });
    notify(decision === "approve" ? "Proposal approved and applied." : "Proposal rejected.");
    await refresh();
  } catch (error) {
    notify(error.message);
    button.disabled = false;
  }
}

function renderStats() {
  $("#stat-total").textContent = state.tasks.length;
  $("#stat-completed").textContent = state.tasks.filter((task) => task.status === "completed").length;
  $("#stat-approvals").textContent = state.approvals.filter((item) => item.status === "pending").length;
  $("#approval-nav-count").textContent = state.approvals.filter((item) => item.status === "pending").length;
  const configured = Boolean(state.config?.providerConfigured);
  $("#stat-provider").textContent = configured ? "Key detected" : "Not configured";
  $("#stat-model").textContent = configured
    ? state.config.model + " · Key presence only"
    : "Add a key in .env to enable inference";
  $("#connection-dot").classList.toggle("green", configured);
  $("#connection-label").textContent = configured ? "API key detected" : "Provider needs setup";
  $("#test-provider").disabled = !configured;
}

async function testProvider() {
  const button = $("#test-provider");
  const result = $("#provider-test-result");
  button.disabled = true;
  button.textContent = "Testing connection…";
  result.className = "provider-test-result";
  result.textContent = "";

  try {
    const response = await api("/api/provider/test", {
      method: "POST",
      body: JSON.stringify({})
    });
    result.classList.add("success");
    result.textContent = "Connected · tool calling verified · " + response.latencyMs + " ms";
    notify("Provider connection and tool calling verified.");
  } catch (error) {
    result.classList.add("error");
    result.textContent = error.message;
    notify("Provider connection test failed.");
  } finally {
    button.disabled = !state.config?.providerConfigured;
    button.textContent = "Test API connection →";
  }
}

async function refresh() {
  const [tasks, approvals, config] = await Promise.all([
    api("/api/tasks"),
    api("/api/approvals"),
    api("/api/config")
  ]);
  state.tasks = tasks.tasks || [];
  state.approvals = approvals.approvals || [];
  state.config = config;
  state.agents = config.agents || [];
  renderAgents();
  renderTasks();
  renderApprovals();
  renderStats();
}

document.querySelectorAll("[data-view]").forEach((button) => {
  button.addEventListener("click", () => setView(button.dataset.view));
});
$("#header-new-task").addEventListener("click", () => setView("new-task"));
$("#welcome-new-task").addEventListener("click", () => setView("new-task"));
$("#agent-select").addEventListener("change", updateAgentDescription);
$("#test-provider").addEventListener("click", testProvider);

$("#task-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const prompt = $("#task-prompt").value.trim();
  const agentId = $("#agent-select").value;
  const message = $("#task-form-message");
  const submit = $("#submit-task");
  if (prompt.length < 3 || prompt.length > 6000) {
    message.textContent = "Write a task brief between 3 and 6,000 characters.";
    return;
  }
  submit.disabled = true;
  message.textContent = "Submitting task…";
  try {
    await api("/api/tasks", {
      method: "POST",
      body: JSON.stringify({ prompt, agentId })
    });
    message.textContent = "Task created. It is now in your activity feed.";
    $("#task-prompt").value = "";
    await refresh();
    setView("overview");
    notify("Agent task submitted.");
  } catch (error) {
    message.textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});

refresh().catch((error) => notify(error.message));
window.setInterval(() => refresh().catch(() => undefined), 5000);
