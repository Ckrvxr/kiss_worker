import { Show, createSignal } from "solid-js";
import { Icon } from "../../components/Icon";
import { canSubmitTask, createTaskRecord, type TaskRecord } from "./task-state";

export type FolderPicker = {
  pick: () => Promise<string | null>;
};

export type HomeViewProps = {
  picker?: FolderPicker;
  onTaskCreated: (task: TaskRecord) => void;
};

function folderName(path: string | null): string {
  if (!path) return "Choose project folder";
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

export function HomeView(props: HomeViewProps) {
  const [folder, setFolder] = createSignal<string | null>(null);
  const [prompt, setPrompt] = createSignal("");
  const [isPicking, setIsPicking] = createSignal(false);
  const [createdTask, setCreatedTask] = createSignal<TaskRecord | null>(null);
  let folderInput: HTMLInputElement | undefined;

  const chooseFolder = async () => {
    if (!props.picker) {
      if (folderInput) {
        folderInput.value = "";
        folderInput.click();
      }
      return;
    }

    setIsPicking(true);
    try {
      setFolder(await props.picker.pick());
    } finally {
      setIsPicking(false);
    }
  };

  const handleFolderInput = (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const firstFile = input.files?.[0];
    const relativePath = firstFile?.webkitRelativePath;
    const selectedFolder =
      relativePath?.split(/[\\/]/).filter(Boolean)[0] ?? firstFile?.name;
    setFolder(selectedFolder ?? null);
  };

  const submitTask = (event: SubmitEvent) => {
    event.preventDefault();
    if (!canSubmitTask(folder(), prompt())) return;

    const task = createTaskRecord(folder()!, prompt());
    setCreatedTask(task);
    props.onTaskCreated(task);
    setPrompt("");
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

        <form
          aria-label="Create new task"
          class="task-composer"
          onSubmit={submitTask}
        >
          <Show when={!props.picker}>
            <label class="sr-only" for="folder-input">
              Choose project folder
            </label>
            <input
              id="folder-input"
              ref={(element) => {
                folderInput = element;
                element.setAttribute("webkitdirectory", "");
              }}
              aria-label="Choose project folder"
              aria-hidden="true"
              class="sr-only"
              multiple
              tabindex="-1"
              type="file"
              onChange={handleFolderInput}
            />
          </Show>
          <div class="task-composer__topline">
            <button
              aria-label={
                folder()
                  ? `Selected project folder: ${folderName(folder())}`
                  : "Choose project folder"
              }
              class="folder-picker"
              disabled={isPicking()}
              title={folder() ?? "Choose project folder"}
              type="button"
              onClick={chooseFolder}
            >
              <span class="folder-picker__icon">
                <Icon name="folder" size={19} />
              </span>
              <span class="folder-picker__name">{folderName(folder())}</span>
              <Icon
                class="folder-picker__chevron"
                name="chevron-down"
                size={16}
              />
            </button>
            <Show when={folder()}>
              <span class="folder-picker__path">{folder()}</span>
            </Show>
          </div>

          <label class="sr-only" for="task-prompt">
            Task prompt
          </label>
          <textarea
            id="task-prompt"
            aria-label="Task prompt"
            class="task-composer__input"
            placeholder="告诉我你想完成什么，我会和你一起开始"
            rows="3"
            value={prompt()}
            onInput={(event) => setPrompt(event.currentTarget.value)}
          />

          <div class="task-composer__footer">
            <div class="composer-hints" aria-hidden="true">
              <span>
                <kbd>@</kbd> 添加上下文
              </span>
              <span>
                <kbd>/</kbd> 选择能力
              </span>
            </div>
            <button
              aria-label="Send task"
              class="send-button"
              disabled={!canSubmitTask(folder(), prompt())}
              title="Send task"
              type="submit"
            >
              <Icon name="arrow-up" size={21} />
            </button>
          </div>
        </form>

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
