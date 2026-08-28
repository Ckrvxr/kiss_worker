import { Icon } from "../../components/Icon";
import type { SessionRecord } from "../home/task-state";
import { useI18n } from "../../../i18n/i18n";

export function WorkspacePreview(props: {
  session: SessionRecord;
  onBack: () => void;
}) {
  const { t } = useI18n();
  return (
    <main class="workspace-preview">
      <div aria-hidden="true" class="workspace-preview__mark">
        <Icon name="spark" size={26} />
      </div>
      <p class="eyebrow">{t("workspace.eyebrow")}</p>
      <h1>{t("workspace.title")}</h1>
      <p class="workspace-preview__copy">{t("workspace.copy")}</p>
      <div class="workspace-preview__context">
        <div>
          <span>{t("workspace.task")}</span>
          <strong>{props.session.title}</strong>
        </div>
        <div>
          <span>{t("workspace.project")}</span>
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
        {t("workspace.back")}
      </button>
    </main>
  );
}
