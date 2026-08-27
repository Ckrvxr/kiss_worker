import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { HomeView, type FolderPicker } from "../features/home/HomeView";
import type { TaskRecord } from "../features/home/task-state";
import { ConversationView } from "../features/conversation/ConversationView";
import { Sidebar } from "../features/shell/Sidebar";
import { createAppRouter } from "./app-router";
import type { AgentBridge } from "../../bridge/agent-contract";

type AppProps = {
  folderPicker?: FolderPicker;
  agentBridge: AgentBridge;
};

export function App(props: AppProps) {
  const router = createAppRouter();
  const [tasks, setTasks] = createSignal<TaskRecord[]>([]);
  const [tasksLoaded, setTasksLoaded] = createSignal(false);
  const [storageError, setStorageError] = createSignal<string>();

  onCleanup(router.dispose);

  const rememberTask = (task: TaskRecord) => {
    setTasks((currentTasks) => [
      task,
      ...currentTasks.filter((currentTask) => currentTask.id !== task.id),
    ]);
  };

  const openTask = async (task: TaskRecord) => {
    try {
      await props.agentBridge.saveTask(task);
      setStorageError(undefined);
      rememberTask(task);
      router.navigate({ name: "conversation", taskId: task.id });
    } catch (error: unknown) {
      setStorageError(
        `任务保存失败：${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };

  const openPersistedTask = (task: TaskRecord) => {
    rememberTask(task);
    router.navigate({ name: "conversation", taskId: task.id });
  };

  onMount(() => {
    void props.agentBridge
      .listTasks()
      .then((loadedTasks) => {
        setTasks(loadedTasks);
        setStorageError(undefined);
      })
      .catch((error: unknown) => {
        setStorageError(
          `任务加载失败：${error instanceof Error ? error.message : String(error)}`,
        );
      })
      .finally(() => setTasksLoaded(true));
  });

  const goHome = () => router.navigate({ name: "home" }, "replace");

  const activeTask = () => {
    const route = router.route();
    if (route.name !== "conversation") return null;
    return tasks().find((task) => task.id === route.taskId) ?? null;
  };

  return (
    <div class="app-shell">
      <Sidebar
        tasks={tasks()}
        onConversationSelect={openPersistedTask}
        onNewChat={goHome}
      />
      <div class="app-shell__main">
        <Show when={storageError()}>
          {(message) => (
            <p class="app-shell__storage-error" role="alert">
              {message()}
            </p>
          )}
        </Show>
        <Show when={router.route().name === "home"}>
          <HomeView picker={props.folderPicker} onTaskCreated={openTask} />
        </Show>
        <Show when={router.route().name === "conversation" && activeTask()}>
          {(task) => (
            <ConversationView task={task()} agentBridge={props.agentBridge} />
          )}
        </Show>
        <Show
          when={
            router.route().name === "conversation" &&
            tasksLoaded() &&
            !activeTask()
          }
        >
          <main class="conversation-view conversation-view--unavailable">
            <h1>Conversation unavailable</h1>
            <p>This conversation is not present in the local task index.</p>
            <button type="button" onClick={goHome}>
              Back to Home
            </button>
          </main>
        </Show>
      </div>
    </div>
  );
}
