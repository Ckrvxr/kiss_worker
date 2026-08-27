import { createSignal, onCleanup, Show } from "solid-js";
import { HomeView, type FolderPicker } from "../features/home/HomeView";
import type { TaskRecord } from "../features/home/task-state";
import { ConversationView } from "../features/conversation/ConversationView";
import { Sidebar } from "../features/shell/Sidebar";
import { createAppRouter } from "./app-router";
import type { AgentBridge } from "../../bridge/agent-contract";

type AppProps = {
  folderPicker?: FolderPicker;
  agentBridge?: AgentBridge;
};

const DEMO_FOLDER_PATH = "/Users/ckrvxr/MyWorkSpace/kiss_worker";

function demoTaskId(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `demo-${slug || "conversation"}`;
}

function createSidebarTask(title: string): TaskRecord {
  return {
    id: demoTaskId(title),
    title,
    prompt: title,
    folderPath: DEMO_FOLDER_PATH,
    status: "recent",
  };
}

function createRouteFallbackTask(taskId: string): TaskRecord {
  const readableTitle = taskId
    .replace(/^demo-/, "")
    .split("-")
    .filter(Boolean)
    .join(" ");
  const title = readableTitle
    ? `${readableTitle[0].toUpperCase()}${readableTitle.slice(1)}`
    : "Conversation";

  return {
    id: taskId,
    title: title || "Conversation",
    prompt: title || "Conversation",
    folderPath: DEMO_FOLDER_PATH,
    status: "recent",
  };
}

export function App(props: AppProps = {}) {
  const router = createAppRouter();
  const [tasksById, setTasksById] = createSignal<Record<string, TaskRecord>>(
    {},
  );
  const [recentTasks, setRecentTasks] = createSignal<string[]>([]);

  onCleanup(router.dispose);

  const openTask = (task: TaskRecord) => {
    setTasksById((tasks) => ({ ...tasks, [task.id]: task }));
    setRecentTasks((tasks) => [
      task.title,
      ...tasks.filter((title) => title !== task.title),
    ]);
    router.navigate({ name: "conversation", taskId: task.id });
  };

  const openSidebarConversation = (title: string) => {
    openTask(createSidebarTask(title));
  };

  const goHome = () => router.navigate({ name: "home" }, "replace");

  const activeTask = () => {
    const route = router.route();
    if (route.name !== "conversation") return null;
    return tasksById()[route.taskId] ?? createRouteFallbackTask(route.taskId);
  };

  return (
    <div class="app-shell">
      <Sidebar
        onConversationSelect={openSidebarConversation}
        onNewChat={goHome}
        recentTasks={recentTasks()}
      />
      <div class="app-shell__main">
        <Show when={router.route().name === "home"}>
          <HomeView picker={props.folderPicker} onTaskCreated={openTask} />
        </Show>
        <Show when={router.route().name === "conversation" && activeTask()}>
          {(task) => (
            <ConversationView task={task()} agentBridge={props.agentBridge} />
          )}
        </Show>
      </div>
    </div>
  );
}
