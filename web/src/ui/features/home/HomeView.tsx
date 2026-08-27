import { Show, createSignal } from "solid-js";
import {
  TaskComposer,
  type ComposerSubmission,
  type FolderPicker,
} from "../../components/TaskComposer";
import { canSubmitTask, createTaskRecord, type TaskRecord } from "./task-state";

export type { FolderPicker } from "../../components/TaskComposer";

export type HomeViewProps = {
  picker?: FolderPicker;
  onTaskCreated: (task: TaskRecord) => void;
};

export function HomeView(props: HomeViewProps) {
  const [createdTask, setCreatedTask] = createSignal<TaskRecord | null>(null);

  const submitTask = ({ folderPath, prompt }: ComposerSubmission) => {
    if (!folderPath || !canSubmitTask(folderPath, prompt)) return;

    const task = createTaskRecord(folderPath, prompt);
    setCreatedTask(task);
    props.onTaskCreated(task);
  };

  return (
    <main class="home-view">
      <div aria-hidden="true" class="home-orbit home-orbit--left">
        <span class="orbit-dot orbit-dot--green" />
        <span class="orbit-dot orbit-dot--yellow" />
      </div>
      <div aria-hidden="true" class="home-orbit home-orbit--right">
        <span class="orbit-dot orbit-dot--coral" />
        <span class="orbit-dot orbit-dot--blue" />
      </div>

      <div class="home-view__content">
        <div class="welcome-mark" aria-hidden="true">
          <span class="welcome-mark__sun" />
          <span class="welcome-mark__leaf welcome-mark__leaf--one" />
          <span class="welcome-mark__leaf welcome-mark__leaf--two" />
        </div>
        <p class="eyebrow">YOUR LOCAL AI WORKSPACE</p>
        <h1>下午好，准备开始吗？</h1>
        <p class="home-view__subtitle">
          挑一个项目，让我们一起把下一件事做好。
        </p>

        <TaskComposer picker={props.picker} onSubmit={submitTask} />

        <Show when={createdTask()}>
          {(task) => (
            <div aria-live="polite" class="task-created" role="status">
              <span class="task-created__check">✓</span>
              <span>任务已准备好：{task().title}</span>
            </div>
          )}
        </Show>
      </div>
    </main>
  );
}
