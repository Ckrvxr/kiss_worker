import { Icon } from "../../components/Icon";
import { useI18n } from "../../../i18n/i18n";
import type { CapabilityTab } from "./capabilities-data";

export function CapabilityDevelopmentPanel(props: { page: CapabilityTab }) {
  const { t } = useI18n();

  return (
    <section
      aria-labelledby="capability-development-page-title"
      class="capability-development-panel"
    >
      <p class="capability-development-panel__eyebrow">
        {t(`capabilities.tab.${props.page}`)}
      </p>
      <h2 id="capability-development-page-title">
        {t(`capabilities.tab.${props.page}`)}
      </h2>
      <div class="capability-development-panel__mark" aria-hidden="true">
        <Icon name="clock" size={25} />
      </div>
      <div>
        <h3 id="capability-development-title">
          {t("capabilities.development.title")}
        </h3>
        <p>{t("capabilities.development.description")}</p>
      </div>
    </section>
  );
}
