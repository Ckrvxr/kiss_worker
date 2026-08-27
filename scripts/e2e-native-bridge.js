(() => {
  const tasks = [];
  const listeners = {
    sessionReady: new Set(),
    agentEvent: new Set(),
    agentError: new Set(),
    sessionClosed: new Set(),
  };

  const signal = (name) => ({
    connect(listener) {
      listeners[name].add(listener);
    },
    emit(...args) {
      for (const listener of listeners[name]) listener(...args);
    },
  });

  const native = {
    sessionReady: signal("sessionReady"),
    agentEvent: signal("agentEvent"),
    agentError: signal("agentError"),
    sessionClosed: signal("sessionClosed"),
    listTasks(callback) {
      callback({ ok: true, tasks: [...tasks] });
    },
    saveTask(id, title, prompt, folderPath, callback) {
      const task = { id, title, prompt, folderPath, status: "recent" };
      const existingIndex = tasks.findIndex((item) => item.id === id);
      if (existingIndex >= 0) tasks.splice(existingIndex, 1);
      tasks.unshift(task);
      callback(true);
    },
    openProjectSession(projectPath) {
      window.setTimeout(() => {
        native.sessionReady.emit("e2e-session", projectPath, { messages: [] });
      }, 20);
    },
    prompt(sessionId, message, callback) {
      callback(true);
      window.setTimeout(() => {
        native.agentEvent.emit({ type: "agent_start", sessionId });
        native.agentEvent.emit({
          type: "thinking_delta",
          sessionId,
          delta: "先确认当前项目状态",
        });
        const toolCallId = `e2e-tool-${Date.now()}`;
        native.agentEvent.emit({
          type: "tool_start",
          sessionId,
          toolCallId,
          toolName: "inspect",
        });
        native.agentEvent.emit({
          type: "tool_end",
          sessionId,
          toolCallId,
          toolName: "inspect",
          output: "项目状态已读取",
          isError: false,
        });
        window.setTimeout(() => {
          native.agentEvent.emit({
            type: "text_delta",
            sessionId,
            delta: `Pi 已处理：${message}`,
          });
          native.agentEvent.emit({
            type: "agent_end",
            sessionId,
          });
        }, 80);
      }, 30);
    },
    abort(sessionId, callback) {
      callback(true);
      native.agentEvent.emit({ type: "agent_end", sessionId });
    },
    close() {},
    pickProjectDirectory(callback) {
      callback("/tmp/kiss-worker-e2e-project");
    },
  };

  window.qt = { webChannelTransport: {} };
  window.QWebChannel = class {
    constructor(_transport, callback) {
      callback({ objects: { agentBridge: native } });
    }
  };
})();
