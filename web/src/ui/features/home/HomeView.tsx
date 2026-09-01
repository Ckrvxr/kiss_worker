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
} from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";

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
  showTips?: boolean;
  showWelcomeMessage?: boolean;
  showSmartSuggestions?: boolean;
};

export function HomeView(props: HomeViewProps) {
  const { t } = useI18n();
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
        <Show when={props.showWelcomeMessage !== false}>
          <p class="eyebrow">{t("home.eyebrow")}</p>
          <h1>{t("home.greeting")}</h1>
          <p class="home-view__subtitle">{t("home.subtitle")}</p>
        </Show>

        <TaskComposer
          initialFolder={props.initialFolder}
          picker={props.picker}
          models={props.modelCatalog?.availableModels}
          providers={props.modelCatalog?.providers}
          onModelChange={props.onModelChange}
          onThinkingChange={props.onThinkingChange}
          selectedModel={props.selectedModel}
          suggestions={
            props.showSmartSuggestions === false
              ? []
              : [
                  t("home.suggestion.research"),
                  t("home.suggestion.development"),
                  t("home.suggestion.system"),
                ]
          }
          thinkingLevel={props.thinkingLevel}
          onSubmit={submitSession}
        />

        <Show when={props.showTips !== false}>
          <p class="home-view__tip" role="note">
            {t("home.tip")}
          </p>
        </Show>

        <Show when={createdSession()}>
          {(task) => (
            <div aria-live="polite" class="task-created" role="status">
              <span class="task-created__check">✓</span>
              <span>{t("home.sessionReady", { title: task().title })}</span>
            </div>
          )}
        </Show>
      </div>
    </main>
  );
}
