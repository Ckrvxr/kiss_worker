import { createSignal, Show } from "solid-js";
import { HomeView, type FolderPicker } from "../features/home/HomeView";
import type { TaskRecord } from "../features/home/task-state";
import { Sidebar } from "../features/shell/Sidebar";
import { WorkspacePreview } from "../features/shell/WorkspacePreview";

type AppScreen = "home" | "workspace";
type AppProps = {
  folderPicker?: FolderPicker;
};

export function App(props: AppProps = {}) {
  const [screen, setScreen] = createSignal<AppScreen>("home");
  const [activeTask, setActiveTask] = createSignal<TaskRecord | null>(null);
  const [recentTasks, setRecentTasks] = createSignal<string[]>([]);

  const openTask = (task: TaskRecord) => {
    setActiveTask(task);
    setRecentTasks((tasks) => [
      task.title,
      ...tasks.filter((title) => title !== task.title),
    ]);
    setScreen("workspace");
  };

  const goHome = () => setScreen("home");

  return (
    <div class="app-shell">
      <Sidebar onNewChat={goHome} recentTasks={recentTasks()} />
      <div class="app-shell__main">
        <Show when={screen() === "home"}>
          <HomeView picker={props.folderPicker} onTaskCreated={openTask} />
        </Show>
        <Show when={screen() === "workspace" && activeTask()}>
          {(task) => <WorkspacePreview task={task()} onBack={goHome} />}
        </Show>
      </div>
    </div>
  );
}
