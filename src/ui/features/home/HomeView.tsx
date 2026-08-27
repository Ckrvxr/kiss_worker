import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import { Icon, type IconName } from "../../components/Icon";
import { canSubmitTask, createTaskRecord, type TaskRecord } from "./task-state";

export type FolderPicker = {
  pick: () => Promise<string | null>;
};

export type HomeViewProps = {
  picker?: FolderPicker;
  onTaskCreated: (task: TaskRecord) => void;
};

type DirectoryHandle = {
  name: string;
};

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: () => Promise<DirectoryHandle>;
};

const PROMPT_MIN_HEIGHT = 74;
const PROMPT_MAX_VIEWPORT_RATIO = 0.5;

function folderName(path: string | null): string {
  if (!path) return "Open project folder";
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

type Capability = {
  id: string;
  label: string;
  description: string;
  icon: IconName;
};

const capabilities: Capability[] = [
  {
    id: "build",
    label: "代码协作",
    description: "编写和修改本地项目",
    icon: "code",
  },
  {
    id: "research",
    label: "研究整理",
    description: "梳理资料并形成结论",
    icon: "spark",
  },
  {
    id: "study",
    label: "学习拆解",
    description: "把难题拆成可执行步骤",
    icon: "study",
  },
];

export function HomeView(props: HomeViewProps) {
  const [folder, setFolder] = createSignal<string | null>(null);
  const [prompt, setPrompt] = createSignal("");
  const [isPicking, setIsPicking] = createSignal(false);
  const [createdTask, setCreatedTask] = createSignal<TaskRecord | null>(null);
  const [isToolsOpen, setIsToolsOpen] = createSignal(false);
  const [toolQuery, setToolQuery] = createSignal("");
  const [selectedCapabilities, setSelectedCapabilities] = createSignal<
    Capability[]
  >([]);
  const [contextFiles, setContextFiles] = createSignal<string[]>([]);
  let folderInput: HTMLInputElement | undefined;
  let contextInput: HTMLInputElement | undefined;
  let promptInput: HTMLTextAreaElement | undefined;
  let promptDefaultHeight = 0;
  let toolMenu: HTMLDivElement | undefined;

  const filteredCapabilities = () => {
    const query = toolQuery().trim().toLowerCase();
    if (!query) return capabilities;

    return capabilities.filter((capability) =>
      `${capability.label} ${capability.description}`
        .toLowerCase()
        .includes(query),
    );
  };

  const closeTools = () => {
    setIsToolsOpen(false);
    setToolQuery("");
  };

  const handleDocumentClick = (event: MouseEvent) => {
    if (!isToolsOpen()) return;

    const target = event.target;
    if (target instanceof Node && toolMenu?.contains(target)) return;

    closeTools();
  };

  onMount(() => {
    document.addEventListener("click", handleDocumentClick);
  });

  onCleanup(() => {
    document.removeEventListener("click", handleDocumentClick);
  });

  const openContextPicker = () => {
    if (contextInput) {
      contextInput.value = "";
      contextInput.click();
    }
  };

  const handleContextInput = (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    setContextFiles(Array.from(input.files ?? []).map((file) => file.name));
    closeTools();
  };

  const chooseCapability = (capability: Capability) => {
    setSelectedCapabilities((selected) =>
      selected.some(({ id }) => id === capability.id)
        ? selected
        : [...selected, capability],
    );
    closeTools();
  };

  const removeCapability = (capabilityId: string) => {
    setSelectedCapabilities((selected) =>
      selected.filter(({ id }) => id !== capabilityId),
    );
  };

  const isCapabilitySelected = (capability: Capability) =>
    selectedCapabilities().some(({ id }) => id === capability.id);

  const handleToolKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") closeTools();
    if (event.key === "Enter") event.preventDefault();
  };

  const resizePrompt = () => {
    if (!promptInput) return;

    if (!promptDefaultHeight) {
      promptDefaultHeight =
        promptInput.getBoundingClientRect().height || PROMPT_MIN_HEIGHT;
    }

    promptInput.style.height = "auto";
    const maxHeight = window.innerHeight * PROMPT_MAX_VIEWPORT_RATIO;
    const contentHeight = promptInput.scrollHeight;
    const nextHeight = Math.min(
      maxHeight,
      Math.max(promptDefaultHeight, contentHeight),
    );

    promptInput.style.height = `${nextHeight}px`;
    promptInput.style.overflowY = contentHeight > maxHeight ? "auto" : "hidden";
  };

  onMount(() => {
    window.addEventListener("resize", resizePrompt);
  });

  onCleanup(() => {
    window.removeEventListener("resize", resizePrompt);
  });

  const chooseFolder = async () => {
    setIsPicking(true);
    try {
      if (props.picker) {
        setFolder(await props.picker.pick());
        return;
      }

      const directoryPicker = (window as DirectoryPickerWindow)
        .showDirectoryPicker;
      if (directoryPicker) {
        const directory = await directoryPicker();
        setFolder(directory.name);
        return;
      }

      if (folderInput) {
        folderInput.value = "";
        folderInput.click();
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        console.error("Unable to open project folder", error);
      }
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
    if (promptInput) {
      promptInput.value = "";
      resizePrompt();
    }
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
              Open project folder
            </label>
            <input
              id="folder-input"
              ref={(element) => {
                folderInput = element;
                element.setAttribute("webkitdirectory", "");
              }}
              aria-label="Open project folder"
              aria-hidden="true"
              class="sr-only"
              multiple
              tabindex="-1"
              type="file"
              onChange={handleFolderInput}
            />
          </Show>
          <input
            ref={(element) => {
              contextInput = element;
            }}
            aria-hidden="true"
            class="sr-only"
            id="context-input"
            multiple
            tabindex="-1"
            type="file"
            onChange={handleContextInput}
          />
          <div class="task-composer__topline">
            <div class="task-composer__topline-left">
              <button
                aria-label={
                  folder()
                    ? `Selected project folder: ${folderName(folder())}`
                    : "Open project folder"
                }
                class="folder-picker"
                disabled={isPicking()}
                title={folder() ?? "Open project folder"}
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
              <For each={selectedCapabilities()}>
                {(capability) => (
                  <span class="selected-capability">
                    <Icon
                      class="selected-capability__icon"
                      name={capability.icon}
                      size={15}
                    />
                    <span class="selected-capability__label">
                      {capability.label}
                    </span>
                    <button
                      aria-label={`Remove capability: ${capability.label}`}
                      class="selected-capability__remove"
                      title={`Remove ${capability.label}`}
                      type="button"
                      onClick={() => removeCapability(capability.id)}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </span>
                )}
              </For>
              <div
                class="tool-menu"
                ref={(element) => {
                  toolMenu = element;
                }}
              >
                <button
                  aria-controls="composer-tools-menu"
                  aria-expanded={isToolsOpen()}
                  aria-haspopup="dialog"
                  aria-label={
                    isToolsOpen()
                      ? "Close composer tools"
                      : "Open composer tools"
                  }
                  class="tool-trigger"
                  title="Add context or choose capability"
                  type="button"
                  onClick={() => setIsToolsOpen((open) => !open)}
                >
                  <Icon name="plus" size={19} />
                  <Show when={contextFiles().length > 0}>
                    <span class="tool-trigger__dot" />
                  </Show>
                </button>

                <Show when={isToolsOpen()}>
                  <div
                    aria-label="Composer tools"
                    class="tool-popover"
                    id="composer-tools-menu"
                    role="dialog"
                  >
                    <div class="tool-popover__search">
                      <Icon name="search" size={17} />
                      <input
                        aria-label="Search capabilities"
                        placeholder="搜索能力"
                        type="search"
                        value={toolQuery()}
                        onInput={(event) =>
                          setToolQuery(event.currentTarget.value)
                        }
                        onKeyDown={handleToolKeyDown}
                      />
                    </div>

                    <button
                      aria-label="Add context"
                      class="tool-action"
                      type="button"
                      onClick={openContextPicker}
                    >
                      <span class="tool-action__icon tool-action__icon--context">
                        <Icon name="message" size={17} />
                      </span>
                      <span class="tool-action__copy">
                        <strong>添加上下文</strong>
                        <small>把本地文件带进这次任务</small>
                      </span>
                      <Show when={contextFiles().length > 0}>
                        <span class="tool-action__count">
                          {contextFiles().length}
                        </span>
                      </Show>
                    </button>

                    <div class="tool-popover__label">能力</div>
                    <div class="capability-list">
                      <For each={filteredCapabilities()}>
                        {(capability) => (
                          <button
                            aria-label={`Choose capability: ${capability.label}`}
                            class={`capability-option ${
                              isCapabilitySelected(capability)
                                ? "capability-option--selected"
                                : ""
                            }`}
                            type="button"
                            onClick={() => chooseCapability(capability)}
                          >
                            <span class="capability-option__icon">
                              <Icon name={capability.icon} size={17} />
                            </span>
                            <span class="capability-option__copy">
                              <strong>{capability.label}</strong>
                              <small>{capability.description}</small>
                            </span>
                            <Show when={isCapabilitySelected(capability)}>
                              <span class="capability-option__check">✓</span>
                            </Show>
                          </button>
                        )}
                      </For>
                      <Show when={filteredCapabilities().length === 0}>
                        <p class="tool-popover__empty" role="status">
                          没有匹配的能力
                        </p>
                      </Show>
                    </div>
                  </div>
                </Show>
              </div>
              <Show when={folder()}>
                <span class="folder-picker__path">{folder()}</span>
              </Show>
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

          <label class="sr-only" for="task-prompt">
            Task prompt
          </label>
          <textarea
            id="task-prompt"
            aria-label="Task prompt"
            class="task-composer__input"
            placeholder="告诉我你想完成什么，我会和你一起开始"
            ref={(element) => {
              promptInput = element;
            }}
            rows="3"
            value={prompt()}
            onInput={(event) => {
              setPrompt(event.currentTarget.value);
              resizePrompt();
            }}
          />

          <div class="task-composer__footer">
            <div aria-live="polite" class="composer-hints">
              <span class="composer-hint">
                <strong class="composer-hint__label">提示</strong>
                <kbd>@</kbd> 添加上下文
                <span class="composer-hint__separator">·</span>
                <kbd>/</kbd> 选择能力
              </span>
              <Show when={contextFiles().length > 0}>
                <span class="composer-selection">
                  已添加上下文：{contextFiles().length} 个文件
                </span>
              </Show>
            </div>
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
