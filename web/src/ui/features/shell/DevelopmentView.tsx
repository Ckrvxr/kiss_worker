import { Icon } from "../../components/Icon";
import { useI18n } from "../../../i18n/i18n";

export type DevelopmentPage = "scheduled" | "capabilities" | "statistics";

export function DevelopmentView(props: { page: DevelopmentPage }) {
  const { t } = useI18n();
  const pageTitle = () => {
    if (props.page === "scheduled") return t("sidebar.scheduled");
    if (props.page === "capabilities") return t("sidebar.capabilities");
    return t("sidebar.statistics");
  };
  const pageIcon = () => {
    if (props.page === "scheduled") return "calendar";
    if (props.page === "capabilities") return "sparkle-highlight";
    return "brand-google-analytics";
  };

  return (
    <main aria-labelledby="development-page-title" class="development-view">
      <div class="development-view__content">
        <div aria-hidden="true" class="development-view__icon">
          <Icon name={pageIcon()} size={32} />
        </div>
        <p class="eyebrow">{t("development.eyebrow")}</p>
        <h1 id="development-page-title">{pageTitle()}</h1>
        <section
          aria-labelledby="development-status-title"
          class="development-view__status"
        >
          <div aria-hidden="true" class="development-view__status-mark">
            <Icon name="clock" size={23} />
          </div>
          <div>
            <h2 id="development-status-title">{t("development.title")}</h2>
            <p>{t("development.description")}</p>
          </div>
        </section>
      </div>
    </main>
  );
}
