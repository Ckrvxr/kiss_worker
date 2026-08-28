import { Icon } from "../../components/Icon";
import type { SessionRecord } from "../home/task-state";

export function WorkspacePreview(props: {
  session: SessionRecord;
  onBack: () => void;
}) {
  return (
    <main class="workspace-preview">
      <div aria-hidden="true" class="workspace-preview__mark">
        <Icon name="spark" size={26} />
      </div>
      <p class="eyebrow">WORKSPACE READY</p>
      <h1>Workspace preview</h1>
      <p class="workspace-preview__copy">
        任务已经准备好了。真正的 Agent 工作区会在下一阶段接入。
      </p>
      <div class="workspace-preview__context">
        <div>
          <span>Task</span>
          <strong>{props.session.title}</strong>
        </div>
        <div>
          <span>Project</span>
          <strong>
            {props.session.folderPath.split(/[\\/]/).filter(Boolean).at(-1)}
          </strong>
        </div>
      </div>
      <button class="secondary-button" type="button" onClick={props.onBack}>
        <Icon
          name="chevron-right"
          size={17}
          class="secondary-button__back-icon"
        />
        Back to Home
      </button>
    </main>
  );
}
