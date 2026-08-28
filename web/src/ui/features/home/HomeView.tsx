import { Show, createSignal } from "solid-js";
import {
  TaskComposer,
  type ComposerSubmission,
  type FolderPicker,
} from "../../components/TaskComposer";
import {
  canSubmitSession,
  createSessionRecord,
  type SessionRecord,
} from "./task-state";
import type {
  AgentModel,
  AgentModelCatalog,
  ThinkingLevel,
} from "../../../bridge/agent-contract";

export type { FolderPicker } from "../../components/TaskComposer";

export type HomeViewProps = {
  picker?: FolderPicker;
  initialFolder?: string | null;
  onSessionCreated: (session: SessionRecord) => void;
  modelCatalog?: AgentModelCatalog;
  selectedModel?: AgentModel;
  thinkingLevel?: ThinkingLevel;
  onModelChange?: (model: AgentModel) => void;
  onThinkingChange?: (level: ThinkingLevel) => void;
};

export function HomeView(props: HomeViewProps) {
  const [createdSession, setCreatedSession] =
    createSignal<SessionRecord | null>(null);

  const submitSession = ({ folderPath, prompt }: ComposerSubmission) => {
    if (!folderPath || !canSubmitSession(folderPath, prompt)) return;

    const session = createSessionRecord(folderPath, prompt);
    setCreatedSession(session);
    props.onSessionCreated(session);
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
        <p class="home-view__subtitle">挑一个项目，让我们一起开始新的会话。</p>

        <TaskComposer
          initialFolder={props.initialFolder}
          picker={props.picker}
          models={props.modelCatalog?.availableModels}
          onModelChange={props.onModelChange}
          onThinkingChange={props.onThinkingChange}
          selectedModel={props.selectedModel}
          thinkingLevel={props.thinkingLevel}
          onSubmit={submitSession}
        />

        <Show when={createdSession()}>
          {(task) => (
            <div aria-live="polite" class="task-created" role="status">
              <span class="task-created__check">✓</span>
              <span>会话已准备好：{task().title}</span>
            </div>
          )}
        </Show>
      </div>
    </main>
  );
}
