import { createEffect, createSignal, onCleanup, onMount } from "solid-js";
import type { Capability } from "./ComposerTools";
import type {
  AgentModel,
  AgentProvider,
  SessionPromptMode,
  ThinkingLevel,
} from "../../client/agent-contract";
import { useI18n } from "../../i18n/i18n";

export type FolderPicker = {
  pick: () => Promise<string | null>;
};

export type ComposerSubmission = {
  folderPath: string | null;
  prompt: string;
  mode?: SessionPromptMode;
};

export type TaskComposerProps = {
  collapsible?: boolean;
  picker?: FolderPicker;
  initialFolder?: string | null;
  initialFolderSelected?: boolean;
  showFolderPicker?: boolean;
  onSubmit: (submission: ComposerSubmission) => void;
  placeholder?: string;
  submitLabel?: string;
  formLabel?: string;
  disabled?: boolean;
  isRunning?: boolean;
  onAbort?: () => void;
  showPromptModeToggle?: boolean;
  models?: AgentModel[];
  providers?: AgentProvider[];
  selectedModel?: AgentModel;
  thinkingLevel?: ThinkingLevel;
  onModelChange?: (model: AgentModel) => void;
  onThinkingChange?: (level: ThinkingLevel) => void;
  suggestions?: readonly string[];
};

type DirectoryHandle = {
  name: string;
};

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: () => Promise<DirectoryHandle>;
};

const PROMPT_MIN_HEIGHT = 74;
const PROMPT_MAX_VIEWPORT_RATIO = 0.5;

export function folderName(
  path: string | null,
  fallback = "Open project folder",
): string {
  if (!path) return fallback;
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

export function useTaskComposer(props: TaskComposerProps) {
  const { t } = useI18n();
  const [folder, setFolder] = createSignal<string | null>(
    props.initialFolder ?? null,
  );
  const [folderWasPicked, setFolderWasPicked] = createSignal(
    props.initialFolderSelected ?? false,
  );
  const [prompt, setPrompt] = createSignal("");
  const [promptMode, setPromptMode] = createSignal<SessionPromptMode>("queue");
  const [isPicking, setIsPicking] = createSignal(false);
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
  let nativePickerInFlight = false;

  createEffect(() => {
    if (!folderWasPicked()) setFolder(props.initialFolder ?? null);
  });

  const showFolderPicker = () => props.showFolderPicker ?? true;
  const submitLabel = () => props.submitLabel ?? t("composer.sendTask");
  const formLabel = () => props.formLabel ?? t("composer.createNewTask");
  const canSubmit = () =>
    !props.disabled &&
    Boolean(prompt().trim()) &&
    (showFolderPicker() ? Boolean(folder()) : true);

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

  const openFolderInput = () => {
    if (!folderInput) return;
    folderInput.value = "";
    folderInput.click();
  };

  const isAbortError = (error: unknown) =>
    error instanceof DOMException && error.name === "AbortError";

  const handleWindowFocus = () => {
    if (!nativePickerInFlight) return;
    nativePickerInFlight = false;
    setIsPicking(false);
  };

  onMount(() => {
    document.addEventListener("click", handleDocumentClick);
    window.addEventListener("focus", handleWindowFocus);
  });

  onCleanup(() => {
    document.removeEventListener("click", handleDocumentClick);
    window.removeEventListener("focus", handleWindowFocus);
  });

  const openContextPicker = () => {
    if (props.disabled) return;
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
    if (props.disabled) return;
    setSelectedCapabilities((selected) =>
      selected.some(({ id }) => id === capability.id)
        ? selected
        : [...selected, capability],
    );
    closeTools();
  };

  const removeCapability = (capabilityId: string) => {
    if (props.disabled) return;
    setSelectedCapabilities((selected) =>
      selected.filter(({ id }) => id !== capabilityId),
    );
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
    if (props.disabled) return;
    setIsPicking(true);
    try {
      if (props.picker) {
        nativePickerInFlight = true;
        try {
          const selectedFolder = await props.picker.pick();
          if (selectedFolder) {
            setFolder(selectedFolder);
            setFolderWasPicked(true);
          }
        } catch (error) {
          if (isAbortError(error)) return;
          console.error(t("composer.openProjectFolder"), error);
          openFolderInput();
        } finally {
          nativePickerInFlight = false;
        }
        return;
      }

      const directoryPicker = (window as DirectoryPickerWindow)
        .showDirectoryPicker;
      if (directoryPicker) {
        try {
          const directory = await directoryPicker();
          setFolder(directory.name);
          setFolderWasPicked(true);
          return;
        } catch (error) {
          if (isAbortError(error)) return;
          console.error(t("composer.openProjectFolder"), error);
        }
      }

      openFolderInput();
    } catch (error) {
      if (!isAbortError(error)) {
        console.error(t("composer.openProjectFolder"), error);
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
    if (selectedFolder) {
      setFolder(selectedFolder);
      setFolderWasPicked(true);
    }
  };

  const handlePromptInput = (
    event: InputEvent & { currentTarget: HTMLTextAreaElement },
  ) => {
    setPrompt(event.currentTarget.value);
    resizePrompt();
  };

  const applySuggestion = (value: string) => {
    if (props.disabled) return;
    setPrompt(value);
    if (promptInput) {
      promptInput.value = value;
      resizePrompt();
      promptInput.focus();
    }
  };

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (!canSubmit()) return;

    props.onSubmit({
      folderPath: folder(),
      prompt: prompt(),
      ...(props.showPromptModeToggle && props.isRunning
        ? { mode: promptMode() }
        : {}),
    });
    setPromptMode("queue");
    setPrompt("");
    if (promptInput) {
      promptInput.value = "";
      resizePrompt();
    }
  };

  return {
    canSubmit,
    applySuggestion,
    chooseCapability,
    chooseFolder,
    closeTools,
    contextFiles,
    formLabel,
    folder,
    folderWasPicked,
    folderName,
    handleContextInput,
    handleFolderInput,
    handlePromptInput,
    isPicking,
    isToolsOpen,
    openContextPicker,
    prompt,
    promptMode,
    removeCapability,
    selectedCapabilities,
    setContextInput: (element: HTMLInputElement) => {
      contextInput = element;
    },
    setFolderInput: (element: HTMLInputElement) => {
      folderInput = element;
      element.setAttribute("webkitdirectory", "");
    },
    setPromptInput: (element: HTMLTextAreaElement) => {
      promptInput = element;
    },
    setPromptMode,
    setToolMenu: (element: HTMLDivElement) => {
      toolMenu = element;
    },
    setToolQuery: (query: string) => setToolQuery(query),
    showFolderPicker,
    submit,
    submitLabel,
    toggleTools: () => setIsToolsOpen((open) => !open),
    toolQuery,
  };
}
